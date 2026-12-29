"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { TEXTS } from "@/lib/texts";
import { useSession } from "@/lib/session";
import { useLocale } from "@/lib/locale";
import { isBaseLevel } from "@/lib/permissions";
import { Toast } from "@/components/ui";
import ExportModal from "@/components/ExportModal";
import AssistantRichContent from "@/components/AssistantRichContent";
import {
  CONVERSATIONS_UPDATED_EVENT,
  CONVERSATION_DELETED_EVENT,
  analyzePrivateFile,
  askQuestionStream,
  deletePrivateFile,
  downloadReport,
  downloadRoleDocument,
  getChatFaq,
  openConversation,
  reviseReport,
  triggerPrivateFileDownload,
  uploadPrivateFile,
} from "@/services/api";
import {
  reportText,
  toReportView,
  type ReportSourceItem,
  type ReportView,
} from "@/services/report-view";

interface AttachedFile {
  fileId: number;
  filename: string;
  sizeBytes: number;
}

interface CitationSource {
  label: string;
  docId?: number;
  fileId?: number;
  title?: string;
}

interface Message {
  id: string;
  sender: "user" | "assistant";
  text: string;
  attachedFileName?: string;
  sources?: CitationSource[];
  isStreaming?: boolean;
  isStructured?: boolean;
  report?: ReportView;
}

const ALLOWED_CHAT_FILE_REGEX = /\.(pdf|docx|txt|xls|xlsx|csv)$/i;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const REPORT_REQUEST_REGEX = /\b(rapport|compte rendu|synthèse)\b/i;
const STRUCTURED_REQUEST_REGEX = /\b(tableau|graphique|diagramme|schéma|schema|camembert|circulaire|courbe|histogramme|barres|diagramme de classe|graphe)\b/i;
const STRUCTURED_OUTPUT_REGEX = /```(?:mermaid|chart|graph-json)\b|(?:^|\n)\s*\|[^|\n]+\|[^\n]*\n\s*\|?\s*:?-{3,}/i;

function isStructuredRequest(question: string): boolean {
  return STRUCTURED_REQUEST_REGEX.test(question);
}

function hasStructuredOutput(content: string): boolean {
  return STRUCTURED_OUTPUT_REGEX.test(content);
}

function parseStoredUserFileMessage(content: string): {
  text: string;
  attachedFileName?: string;
} {
  const marker = "\n\nFichier : ";
  const index = content.lastIndexOf(marker);
  if (index === -1) return { text: content };
  const fileName = content.slice(index + marker.length).trim();
  if (!fileName) return { text: content };
  return {
    text: content.slice(0, index),
    attachedFileName: fileName,
  };
}

function uniqueCitationSources(
  sources: Array<{
    title?: string;
    page?: number;
    page_end?: number;
    doc_id?: number | null;
    file_id?: number | null;
  }>,
): CitationSource[] {
  const seen = new Set<string>();
  const items: CitationSource[] = [];
  for (const source of sources) {
    const title = source.title?.trim();
    if (!title) continue;
    const pages =
      source.page && source.page_end && source.page_end !== source.page
        ? `${source.page}-${source.page_end}`
        : source.page;
    const label = pages ? `${title}, p. ${pages}` : title;
    if (seen.has(label)) continue;
    seen.add(label);
    items.push({
      label,
      title,
      docId: typeof source.doc_id === "number" ? source.doc_id : undefined,
      fileId: typeof source.file_id === "number" ? source.file_id : undefined,
    });
  }
  return items;
}

function deduplicateCitationText(content: string, citationLabels: string[]): string {
  let deduplicated = content;
  for (const label of citationLabels) {
    let firstOccurrence = true;
    const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    deduplicated = deduplicated.replace(
      new RegExp(`${escapedLabel}(?![\\d-])`, "g"),
      (citation) => {
        if (firstOccurrence) {
          firstOccurrence = false;
          return citation;
        }
        return "";
      },
    );
  }
  return deduplicated
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ *\n(?:[ \t]*\n)+/g, "\n\n")
    .trim();
}

function ChatContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useSession();
  const { locale } = useLocale();
  const [messages, setMessages] = useState<Message[]>([]);
  const [faqQuestions, setFaqQuestions] = useState<string[]>([]);
  const [loadingFaq, setLoadingFaq] = useState(true);

  useEffect(() => {
    let active = true;
    getChatFaq()
      .then((questions) => {
        if (active) setFaqQuestions(questions);
      })
      .catch(() => {
        if (active) {
          setFaqQuestions((currentQuestions) =>
            currentQuestions.length > 0 ? currentQuestions : [...TEXTS.chat.faq],
          );
        }
      })
      .finally(() => {
        if (active) setLoadingFaq(false);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  // FAQ questions are managed by administrators and are not UI copy.
  // Keep the persisted values in every interface language.
  const visibleFaqQuestions = faqQuestions;
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [inputQuestion, setInputQuestion] = useState("");
  const [showExpirationBanner, setShowExpirationBanner] = useState(true);
  const [nowTimestamp, setNowTimestamp] = useState<number | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isLoadingConversation, setIsLoadingConversation] = useState(false);
  const [isAnswerPending, setIsAnswerPending] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);
  const [contextLimitReached, setContextLimitReached] = useState(false);
  const [previewReport, setPreviewReport] = useState<ReportView | null>(null);
  const [exportReportId, setExportReportId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastVariant, setToastVariant] = useState<"success" | "error">("success");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const userMessageSequence = useRef(0);
  const assistantMessageSequence = useRef(0);
  const conversationLoadSequence = useRef(0);
  const requestControllerRef = useRef<AbortController | null>(null);
  const structuredResponsePending = messages.some(
    (message) => message.sender === "assistant" && message.isStreaming && message.isStructured,
  );

  const persistConversationRoute = (id: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("new");
    params.delete("mode");
    params.set("conversation", String(id));
    router.replace(`/chat?${params.toString()}`, { scroll: false });
  };

  useEffect(() => {
    // The warning must use the browser's current system time, not a fixed copy-deck state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNowTimestamp(Date.now());
  }, []);

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Réinitialiser la vue si la conversation ouverte vient d'être supprimée depuis la barre latérale.
  useEffect(() => {
    const handleConversationDeleted = (event: Event) => {
      const deletedId = (event as CustomEvent<{ id?: number }>).detail?.id;
      if (!deletedId || deletedId !== conversationId) return;

      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      conversationLoadSequence.current += 1;
      setMessages([]);
      setConversationId(null);
      setInputQuestion("");
      setAttachedFile(null);
      setContextLimitReached(false);
      setIsStreaming(false);
      setIsLoadingConversation(false);
      setIsAnswerPending(false);
      setPreviewReport(null);
      if (searchParams.has("conversation")) {
        router.replace("/chat");
      }
    };

    window.addEventListener(CONVERSATION_DELETED_EVENT, handleConversationDeleted);
    return () => {
      window.removeEventListener(
        CONVERSATION_DELETED_EVENT,
        handleConversationDeleted,
      );
    };
  }, [conversationId, router, searchParams]);

  // Charger une conversation existante ou démarrer une conversation vierge.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    const loadSequence = ++conversationLoadSequence.current;
    const isNew = searchParams.get("new");
    const mode = searchParams.get("mode");

    if (isNew) {
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      setMessages([]);
      setConversationId(null);
      setInputQuestion("");
      setAttachedFile(null);
      setContextLimitReached(false);
      setIsStreaming(false);
      setIsLoadingConversation(false);
      setIsAnswerPending(false);
      setPreviewReport(null);
    } else if (searchParams.has("conversation")) {
      const requestedId = Number(searchParams.get("conversation"));
      if (!Number.isSafeInteger(requestedId) || requestedId <= 0) {
        setToastVariant("error");
        setToastMessage(TEXTS.chat.conversationUnavailable);
        return;
      }

      setIsAnswerPending(false);
      setIsLoadingConversation(true);
      openConversation(requestedId)
        .then((conversation) => {
          if (conversationLoadSequence.current !== loadSequence) return;
          setConversationId(conversation.id);
          setAttachedFile(null);
          setContextLimitReached(conversation.is_read_only || conversation.is_archived);
          setMessages(
            conversation.messages.map((message) => {
              const sources = uniqueCitationSources(message.cited_sources);
              const parsedFileMsg =
                message.author === "user" && message.kind === "file"
                  ? parseStoredUserFileMessage(message.content)
                  : null;
              return {
                id: String(message.id),
                sender: message.author,
                text: parsedFileMsg
                  ? parsedFileMsg.text
                  : deduplicateCitationText(
                      message.content,
                      sources.map((item) => item.label),
                    ),
                attachedFileName: parsedFileMsg?.attachedFileName,
                sources,
                report: message.report ? toReportView(message.report) : undefined,
              };
            }),
          );
        })
        .catch((error: unknown) => {
          if (conversationLoadSequence.current !== loadSequence) return;
          setToastVariant("error");
          setToastMessage(
            error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
          );
        })
        .finally(() => {
          if (conversationLoadSequence.current === loadSequence) {
            setIsLoadingConversation(false);
          }
        });
    } else if (mode === "file") {
      fileInputRef.current?.click();
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [searchParams, user]);

  const analyzeAttachedFile = async (
    fileToAnalyze: AttachedFile,
    action: "summarize" | "key_points" | "question" | "report",
    instruction: string,
  ) => {
    if (isStreaming || isLoadingConversation || isUploadingFile || contextLimitReached) {
      return;
    }

    const displayQuestion =
      instruction.trim() ||
      (action === "key_points"
        ? TEXTS.chat.extractKeyPointsPrompt
        : action === "report"
          ? TEXTS.chat.analyzeDocumentReportPrompt
          : TEXTS.chat.summarizeDocumentPrompt);

    if (action === "question") {
      setInputQuestion("");
    }

    userMessageSequence.current += 1;
    const userMsgId = `u-${userMessageSequence.current}`;
    const userMsg: Message = {
      id: userMsgId,
      sender: "user",
      text: displayQuestion,
      attachedFileName: fileToAnalyze.filename,
    };
    assistantMessageSequence.current += 1;
    const assistantMsgId = `assistant-${assistantMessageSequence.current}`;

    setMessages((current) => [
      ...current,
      userMsg,
      { id: assistantMsgId, sender: "assistant", text: "", isStreaming: true },
    ]);
    setIsStreaming(true);
    setIsAnswerPending(true);

    try {
      const result = await analyzePrivateFile(fileToAnalyze.fileId, {
        action,
        instruction: instruction.trim(),
        conversation_id: conversationId ?? undefined,
      });
      setConversationId(result.conversation_id);
      persistConversationRoute(result.conversation_id);
      setAttachedFile(null);
      window.dispatchEvent(new Event(CONVERSATIONS_UPDATED_EVENT));
      const sources = uniqueCitationSources(result.sources);
      const labels = sources.map((item) => item.label);
      const reportView = result.report ? toReportView(result.report) : undefined;
      if (reportView) {
        setPreviewReport(reportView);
      }
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantMsgId
            ? {
                ...message,
                id: String(result.message_id),
                text: deduplicateCitationText(result.answer, labels),
                isStreaming: false,
                sources,
                report: reportView,
              }
            : message,
        ),
      );
    } catch (error) {
      setMessages((current) =>
        current.filter(
          (message) => message.id !== assistantMsgId && message.id !== userMsgId,
        ),
      );
      if (action === "question" && instruction.trim()) {
        setInputQuestion(instruction.trim());
      }
      setToastVariant("error");
      setToastMessage(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    } finally {
      setIsStreaming(false);
      setIsAnswerPending(false);
    }
  };

  // Envoi d'une question
  const handleSend = async (textToSend?: string) => {
    if (isStreaming || isLoadingConversation || isUploadingFile || contextLimitReached) {
      return;
    }

    const question = (textToSend ?? inputQuestion).trim();
    if (!textToSend && attachedFile) {
      const action = !question
        ? "summarize"
        : REPORT_REQUEST_REGEX.test(question)
          ? "report"
          : "question";
      await analyzeAttachedFile(attachedFile, action, question);
      return;
    }

    if (!question) return;

    setInputQuestion("");
    const structuredRequest = isStructuredRequest(question);

    const userMsgId = `u-${messages.length + 1}`;
    const userMsg: Message = {
      id: userMsgId,
      sender: "user",
      text: question,
    };
    assistantMessageSequence.current += 1;
    const assistantMsgId = `assistant-${assistantMessageSequence.current}`;
    const requestController = new AbortController();
    requestControllerRef.current = requestController;

    setMessages((current) => [
      ...current,
      userMsg,
      {
        id: assistantMsgId,
        sender: "assistant",
        text: "",
        isStreaming: true,
        isStructured: structuredRequest,
      },
    ]);
    setIsStreaming(true);
    setIsAnswerPending(true);
    try {
      let streamedContent = "";
      const response = await askQuestionStream(
        question,
        conversationId,
        (token) => {
          streamedContent += token;
          const structured = structuredRequest || hasStructuredOutput(streamedContent);
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMsgId
                ? {
                    ...message,
                    text: structured ? "" : streamedContent,
                    isStructured: structured,
                  }
                : message,
            ),
          );
          if (structured) setIsAnswerPending(true);
          else if (streamedContent) setIsAnswerPending(false);
        },
        requestController.signal,
        locale,
      );
      setConversationId(response.conversation_id);
      persistConversationRoute(response.conversation_id);
      setContextLimitReached(response.is_read_only);
      window.dispatchEvent(new Event(CONVERSATIONS_UPDATED_EVENT));
      const sources = uniqueCitationSources(response.sources);
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantMsgId
            ? {
                ...message,
                id: String(response.message_id),
                text: deduplicateCitationText(
                  response.content,
                  sources.map((item) => item.label),
                ),
                isStreaming: false,
                isStructured: false,
                sources,
                report: response.report ? toReportView(response.report) : undefined,
              }
            : message,
        ),
      );
    } catch (error) {
      if (requestController.signal.aborted) {
        setMessages((current) =>
          current.flatMap((message) => {
            if (message.id !== assistantMsgId) return [message];
            return message.text
              ? [{ ...message, isStreaming: false }]
              : [];
          }),
        );
      } else {
        setMessages((current) =>
          current.filter((message) => message.id !== assistantMsgId),
        );
        setToastVariant("error");
        setToastMessage(
          error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        );
      }
    } finally {
      if (requestControllerRef.current === requestController) {
        requestControllerRef.current = null;
        setIsStreaming(false);
        setIsAnswerPending(false);
      }
    }
  };

  const stopGeneration = () => {
    requestControllerRef.current?.abort();
  };

  // Nouvelle discussion
  const handleNewDiscussion = () => {
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    conversationLoadSequence.current += 1;
    if (attachedFile) {
      void deletePrivateFile(attachedFile.fileId).catch(() => {});
    }
    setMessages([]);
    setConversationId(null);
    setInputQuestion("");
    setAttachedFile(null);
    setContextLimitReached(false);
    setIsStreaming(false);
    setIsLoadingConversation(false);
    setIsAnswerPending(false);
    setPreviewReport(null);
    router.replace(`/chat?new=${Date.now()}`, { scroll: false });
  };

  const handleRemoveAttachedFile = () => {
    if (!attachedFile || isStreaming || isUploadingFile) return;
    const fileToDelete = attachedFile;
    setAttachedFile(null);
    void deletePrivateFile(fileToDelete.fileId).catch(() => {});
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file || isStreaming || isLoadingConversation || isUploadingFile || contextLimitReached) {
      return;
    }

    if (!ALLOWED_CHAT_FILE_REGEX.test(file.name)) {
      setToastVariant("error");
      setToastMessage(TEXTS.chat.unsupportedFileType);
      return;
    }

    if (file.size === 0) {
      setToastVariant("error");
      setToastMessage(TEXTS.chat.emptyFile);
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setToastVariant("error");
      setToastMessage(TEXTS.chat.fileTooLarge(MAX_UPLOAD_BYTES / (1024 * 1024)));
      return;
    }

    const previousFile = attachedFile;
    setIsUploadingFile(true);
    try {
      const uploaded = await uploadPrivateFile(file, conversationId ?? undefined);
      if (previousFile) {
        void deletePrivateFile(previousFile.fileId).catch(() => {});
      }
      setAttachedFile({
        fileId: uploaded.file_id,
        filename: uploaded.filename,
        sizeBytes: uploaded.size_bytes,
      });
    } catch (error) {
      setToastVariant("error");
      setToastMessage(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    } finally {
      setIsUploadingFile(false);
    }
  };

  // Actions sur les rapports
  const handleCopyReport = (report: ReportView) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(reportText(report)).catch((error: unknown) => {
        setToastVariant("error");
        setToastMessage(error instanceof Error ? error.message : TEXTS.toasts.operationFailed);
      });
    }
    setToastMessage(TEXTS.toasts.reportCopiedClipboard);
  };

  const handleOpenExportModal = (report: ReportView) => {
    setExportReportId(report.id);
    setExportModalOpen(true);
  };

  const handleConfirmExport = async (format: "PDF" | "Excel") => {
    if (!exportReportId) throw new Error(TEXTS.toasts.operationFailed);
    await downloadReport(Number(exportReportId), format);
    setToastMessage(
      format === "PDF"
        ? TEXTS.toasts.reportExportedPdf
        : TEXTS.toasts.reportExportedExcel
    );
  };

  const handleDownloadSource = async (src: CitationSource) => {
    if (!src.docId && !src.fileId) return;
    try {
      if (src.docId) {
        await downloadRoleDocument(src.docId, src.title);
      } else if (src.fileId) {
        await triggerPrivateFileDownload(src.fileId, src.title);
      }
    } catch (error) {
      setToastVariant("error");
      setToastMessage(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    }
  };

  const handleRequestModificationClick = () => {
    if (!previewReport) return;
    void reviseReport(Number(previewReport.id), "Ajoute une section sur les outils.")
      .then((response) => {
        const updated = toReportView(response);
        setPreviewReport(updated);
        setMessages((current) => [
          ...current,
          {
            id: `report-${updated.id}`,
            sender: "assistant",
            text: updated.generatedFrom,
            report: updated,
            sources: updated.sourceItems,
          },
        ]);
      })
      .catch((error: unknown) => {
        setToastVariant("error");
        setToastMessage(
          error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        );
      });
  };

  const isBase = isBaseLevel(user);
  const expirationTimestamp = user?.expiresAt ? Date.parse(user.expiresAt) : Number.NaN;
  const expirationIsNear =
    nowTimestamp !== null &&
    Number.isFinite(expirationTimestamp) &&
    expirationTimestamp > nowTimestamp &&
    expirationTimestamp - nowTimestamp <= 7 * 24 * 60 * 60 * 1000;

  return (
    <div className="flex-1 min-w-0 flex flex-row h-full bg-white font-sans text-[#0B1536] overflow-hidden relative">
      {/* Toast de notification en haut */}
      {toastMessage && (
        <Toast
          variant={toastVariant}
          message={toastMessage}
          onClose={() => setToastMessage(null)}
        />
      )}

      {/* Modale d'export PDF / Excel */}
      <ExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onExport={handleConfirmExport}
      />

      {/* Input de fichier caché pour le bouton trombone */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.xls,.xlsx,.csv"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Colonne principale du chat */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Bandeau d'alerte d'expiration (Chat-Alerte.html) */}
        {showExpirationBanner && isBase && expirationIsNear && (
          <div
            role="alert"
            className="flex-none mx-[16px] md:mx-[42px] mt-[16px] box-border min-h-[52px] flex items-center justify-between gap-[12px] px-[20px] py-[12px] rounded-[12px] bg-[#FFF8E6] border border-[#F3D68A] text-[#9A4B00] text-[15px]"
          >
            <div className="flex items-center gap-[12px]">
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="flex-none"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v5M12 16.5h.01" />
              </svg>
              <span>{TEXTS.chat.expirationWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowExpirationBanner(false)}
              aria-label={TEXTS.common.close}
              className="border-0 bg-transparent text-[#9A4B00] opacity-70 hover:opacity-100 cursor-pointer p-1"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Zone centrale du chat */}
        <main className="flex-1 overflow-y-auto px-[16px] md:px-[24px] flex flex-col items-center">
          {messages.length === 0 ? (
            // Écran d'accueil de l'assistant (Chat-Accueil.html)
            <div className="my-auto flex flex-col items-center justify-center w-full max-w-[750px] py-[20px]">
              <h1 className="m-0 mb-[20px] text-[26px] font-bold tracking-[-0.01em] text-center text-[#0B1536]">
                {TEXTS.chat.welcomeTitle}
              </h1>
              <p className="m-0 mb-[20px] text-[15px] text-[#566079] text-center">
                {TEXTS.chat.faqTitle}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-[12px] w-full">
                {(loadingFaq ? [] : visibleFaqQuestions).map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="text-left min-h-[66px] box-border p-[14px_17px] border border-[#DDE3EE] rounded-[14px] bg-white text-[15px] leading-[1.45] text-[#0B1536] hover:border-[#1565E0] hover:shadow-sm cursor-pointer transition-all"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            // Fil de conversation et sources (Chat-Conversation.html & Rapport-Cartes.html)
            <div className="w-full max-w-[710px] flex flex-col gap-[18px] pt-[30px] pb-[20px]">
              {messages.map((msg) =>
                msg.sender === "user" ? (
                  <div key={msg.id} className="self-end flex flex-col items-end gap-[8px] max-w-[85%]">
                    <div className="bg-[#E9F1FD] rounded-[22px] p-[10px_17px] text-[15px] text-[#0B1536] leading-[1.45] whitespace-pre-line">
                      {msg.text}
                    </div>
                    {msg.attachedFileName && (
                      <div className="flex items-center gap-[10px] border border-[#DDE3EE] rounded-[12px] bg-white px-[14px] py-[10px] text-[14px] text-[#0B1536]">
                        <svg
                          aria-hidden="true"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="flex-none text-[#566079]"
                        >
                          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                          <path d="M14 3v5h5" />
                        </svg>
                        <b className="font-semibold">{msg.attachedFileName}</b>
                        <span className="h-[24px] px-[10px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12px] font-medium inline-flex items-center">
                          {TEXTS.common.private}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div key={msg.id} className="flex flex-col gap-[12px]">
                    <div className="text-[15px] leading-[1.45] text-[#0B1536] whitespace-pre-line">
                      {!(msg.isStreaming && msg.isStructured) && (
                        <AssistantRichContent content={msg.text} streaming={msg.isStreaming} />
                      )}
                      {msg.isStreaming && !msg.isStructured && (
                        <span className="inline-block w-[6px] h-[15px] ml-1 bg-[#1565E0] animate-pulse" />
                      )}
                    </div>

                    {/* Carte Rapport d'après Rapport-Cartes.html */}
                    {msg.report && !msg.isStreaming && (
                      <div className="border border-[#DDE3EE] rounded-[14px] p-[16px_18px] flex flex-col gap-[12px] bg-white shadow-sm">
                        <div className="flex items-start gap-[14px]">
                          <div className="text-[#1565E0] mt-[2px] flex">
                            <svg
                              aria-hidden="true"
                              width="22"
                              height="22"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                              <path d="M14 3v5h5" />
                            </svg>
                          </div>
                          <div className="flex-1 leading-[1.4]">
                            <div className="text-[15px] font-bold text-[#0B1536]">
                              {msg.report.title}
                            </div>
                            <div className="text-[14px] text-[#566079]">
                              {msg.report.subtitle}
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={TEXTS.report.copyReportAriaLabel}
                            onClick={() => handleCopyReport(msg.report!)}
                            className="border-0 bg-transparent text-[#566079] hover:text-[#0B1536] w-[32px] h-[32px] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <svg
                              aria-hidden="true"
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <rect x="9" y="9" width="11" height="11" rx="2" />
                              <path d="M5 15V6a2 2 0 0 1 2-2h8" />
                            </svg>
                          </button>
                        </div>
                        <div className="flex gap-[10px] pl-[36px]">
                          <button
                            type="button"
                            onClick={() => setPreviewReport(msg.report!)}
                            className="h-[38px] px-[17px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[14.5px] font-medium flex items-center gap-[8px] hover:bg-[#0F4FB8] cursor-pointer transition-colors"
                          >
                            <svg
                              aria-hidden="true"
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                            {TEXTS.report.preview}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenExportModal(msg.report!)}
                            className="h-[38px] px-[16px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium hover:bg-[#F3F7FE] cursor-pointer transition-colors"
                          >
                            {TEXTS.report.export}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Sources */}
                    {msg.sources && msg.sources.length > 0 && !msg.isStreaming && (
                      <div className="flex gap-[9px] flex-wrap mt-[2px]">
                        {msg.sources.map((src, sIdx) => {
                          const downloadable = Boolean(src.docId || src.fileId);
                          return (
                            <button
                              key={sIdx}
                              type="button"
                              onClick={() => void handleDownloadSource(src)}
                              disabled={!downloadable}
                              title={
                                downloadable
                                  ? TEXTS.common.downloadSourceTitle(src.title || src.label)
                                  : undefined
                              }
                              className={`h-[28px] px-[11px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12.5px] font-medium transition-colors ${
                                downloadable
                                  ? "cursor-pointer hover:bg-[#E4EEFD]"
                                  : "cursor-default opacity-80"
                              }`}
                            >
                              {src.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )
              )}
              {isAnswerPending && (
                <div
                  role="status"
                  aria-label={structuredResponsePending ? TEXTS.chat.structuredGeneration : TEXTS.common.loading}
                  aria-live="polite"
                  className="self-start flex items-center gap-[5px] py-[4px]"
                >
                  {structuredResponsePending ? (
                    <>
                      <span className="assistant-structured-pending-label">{TEXTS.chat.structuredGeneration}</span>
                      <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-[#566079] animate-pulse" />
                      <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-[#566079] animate-pulse [animation-delay:150ms]" />
                      <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-[#566079] animate-pulse [animation-delay:300ms]" />
                    </>
                  ) : (
                    <>
                      <span className="sr-only">{TEXTS.common.loading}</span>
                      <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-[#566079] animate-pulse" />
                      <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-[#566079] animate-pulse [animation-delay:150ms]" />
                      <span aria-hidden="true" className="h-[8px] w-[8px] rounded-full bg-[#566079] animate-pulse [animation-delay:300ms]" />
                    </>
                  )}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Zone inférieure : saisie ou état limite de contexte */}
        <footer className="flex-none flex flex-col items-center px-[16px] pb-[16px] md:pb-[20px]">
          {contextLimitReached ? (
            // État limite de contexte atteinte (Chat-Limite.html)
            <div className="w-full max-w-[792px] flex flex-col items-center gap-[10px]">
              <div
                role="alert"
                className="w-full box-border min-h-[52px] flex items-center gap-[12px] px-[20px] py-[12px] rounded-[12px] bg-[#FFF8E6] border border-[#F3D68A] text-[#9A4B00] text-[15px]"
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="flex-none"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v5M12 16.5h.01" />
                </svg>
                <span>{TEXTS.chat.contextLimitBanner}</span>
              </div>

              <button
                type="button"
                onClick={handleNewDiscussion}
                className="w-full h-[46px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium cursor-pointer hover:bg-[#0F4FB8] transition-colors"
              >
                {TEXTS.chat.newDiscussion}
              </button>

              <div className="w-full box-border h-[64px] border border-[#DDE3EE] rounded-[999px] bg-[#F1F3F8] flex items-center px-[30px]">
                <input
                  type="text"
                  disabled
                  aria-label={TEXTS.chat.inputDisabled}
                  placeholder={TEXTS.chat.inputDisabled}
                  className="flex-1 border-0 outline-none text-[15px] bg-transparent h-[40px] text-[#5F6880] cursor-not-allowed"
                />
              </div>
            </div>
          ) : (
            // Champ de saisie actif (Chat-Accueil.html & Chat-Conversation.html)
            <div className="w-full max-w-[792px] flex flex-col items-center">
              {(isUploadingFile || attachedFile) && (
                <div className="w-full mb-[10px] box-border flex flex-wrap items-center justify-between gap-[10px] border border-[#DDE3EE] rounded-[14px] bg-[#F6F8FC] px-[16px] py-[10px]">
                  <div className="flex items-center gap-[10px] min-w-0">
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="flex-none text-[#1565E0]"
                    >
                      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                      <path d="M14 3v5h5" />
                    </svg>
                    <span className="text-[14px] font-semibold text-[#0B1536] truncate">
                      {isUploadingFile ? TEXTS.common.loading : attachedFile?.filename}
                    </span>
                    {!isUploadingFile && attachedFile && (
                      <span className="h-[24px] px-[10px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12px] font-medium inline-flex items-center flex-none">
                        {TEXTS.common.private}
                      </span>
                    )}
                  </div>
                  {!isUploadingFile && attachedFile && (
                    <div className="flex items-center gap-[8px] flex-wrap">
                      <button
                        type="button"
                        disabled={isStreaming || isLoadingConversation}
                        onClick={() => void analyzeAttachedFile(attachedFile, "summarize", "")}
                        className="h-[32px] px-[12px] border border-[#C9DBFA] rounded-[999px] bg-white text-[#0F4FB8] text-[13px] font-medium hover:bg-[#F3F7FE] cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {TEXTS.chat.summarizeAction}
                      </button>
                      <button
                        type="button"
                        disabled={isStreaming || isLoadingConversation}
                        onClick={() => void analyzeAttachedFile(attachedFile, "key_points", "")}
                        className="h-[32px] px-[12px] border border-[#C9DBFA] rounded-[999px] bg-white text-[#0F4FB8] text-[13px] font-medium hover:bg-[#F3F7FE] cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {TEXTS.chat.keyPointsAction}
                      </button>
                      <button
                        type="button"
                        disabled={isStreaming}
                        onClick={handleRemoveAttachedFile}
                        aria-label={TEXTS.common.remove}
                        className="w-[32px] h-[32px] border-0 bg-transparent text-[#566079] hover:text-[#0B1536] flex items-center justify-center cursor-pointer transition-colors disabled:opacity-40"
                      >
                        <svg
                          aria-hidden="true"
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        >
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </div>
                  )}
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                className="chat-composer w-full box-border h-[64px] border border-[#C5CDDD] rounded-[999px] flex items-center pl-[22px] pr-[9px] gap-[14px] bg-white shadow-sm transition-colors focus-within:border-[#1565E0]!"
              >
                <button
                  type="button"
                  disabled={isUploadingFile || isStreaming || isLoadingConversation}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={TEXTS.chat.addFileAriaLabel}
                  className="border-0 bg-transparent text-[#0B1536] w-[32px] h-[32px] flex items-center justify-center cursor-pointer hover:text-[#1565E0] transition-colors flex-none disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <svg
                    aria-hidden="true"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </button>

                <input
                  type="text"
                  aria-label={TEXTS.chat.inputAriaLabel}
                  placeholder={TEXTS.chat.inputPlaceholder}
                  value={inputQuestion}
                  onChange={(e) => setInputQuestion(e.target.value)}
                  disabled={isLoadingConversation}
                  className="flex-1 min-w-0 border-0 outline-none ring-0 shadow-none text-[15px] bg-transparent text-[#0B1536] h-[40px] placeholder-[#6B7388] focus:outline-none! focus-visible:outline-none! focus:ring-0! focus:shadow-none!"
                />

                {isStreaming ? (
                  <button
                    type="button"
                    aria-label={TEXTS.chat.stopGeneration}
                    onClick={stopGeneration}
                    className="w-[44px] h-[44px] rounded-full border-0 bg-[#1565E0] text-white flex items-center justify-center cursor-pointer hover:bg-[#0F4FB8] transition-colors flex-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1565E0]"
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="submit"
                    aria-label={TEXTS.chat.sendAriaLabel}
                    disabled={
                      (!inputQuestion.trim() && !attachedFile) ||
                      isStreaming ||
                      isLoadingConversation ||
                      isUploadingFile
                    }
                    className="w-[46px] h-[46px] rounded-full border-0 bg-[#1565E0] text-white flex items-center justify-center cursor-pointer hover:bg-[#0F4FB8] transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex-none"
                  >
                    <svg
                      aria-hidden="true"
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 19V5M6 11l6-6 6 6" />
                    </svg>
                  </button>
                )}
              </form>

              {messages.length > 0 && (
                <p className="m-0 mt-[9px] text-[12.5px] text-[#566079] text-center">
                  {TEXTS.chat.disclaimer}
                </p>
              )}
            </div>
          )}
        </footer>
      </div>

      {/* Aperçu en panneau latéral (Rapport-Panneau.html & Rapport-Apercu.html) */}
      {previewReport && (
        <section
          aria-label={TEXTS.report.previewReportAriaLabel}
          className="w-full md:w-[417px] flex-none border-l border-[#E3E8F1] flex flex-col box-border bg-white h-full z-10"
        >
          {/* Header du panneau */}
          <header className="h-[58px] flex-none box-border border-b border-[#E3E8F1] flex items-center gap-[8px] px-[16px] md:px-[24px]">
            <span className="text-[16px] font-semibold leading-[1.25] text-[#0B1536]">
              {TEXTS.report.previewTitle}
            </span>
            <button
              type="button"
              aria-label={TEXTS.report.copyReportAriaLabel}
              onClick={() => handleCopyReport(previewReport)}
              className="border-0 bg-transparent text-[#566079] hover:text-[#0B1536] w-[32px] h-[32px] flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="9" y="9" width="11" height="11" rx="2" />
                <path d="M5 15V6a2 2 0 0 1 2-2h8" />
              </svg>
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => router.push(`/rapport/${previewReport.id}`)}
              className="h-[38px] px-[16px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium hover:bg-[#F3F7FE] cursor-pointer transition-colors"
            >
              {TEXTS.report.enlarge}
            </button>
            <button
              type="button"
              onClick={() => handleOpenExportModal(previewReport)}
              className="h-[38px] px-[16px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[14.5px] font-medium flex items-center gap-[8px] hover:bg-[#0F4FB8] cursor-pointer transition-colors"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
              </svg>
              {TEXTS.report.export}
            </button>
            <button
              type="button"
              aria-label={TEXTS.report.closePanelAriaLabel}
              onClick={() => setPreviewReport(null)}
              className="w-[32px] h-[32px] border-0 bg-transparent text-[#566079] hover:text-[#0B1536] flex items-center justify-center cursor-pointer ml-1"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </header>

          {/* Corps du rapport dans le panneau */}
          <div className="flex-1 bg-[#F3F5F9] p-[26px_20px] md:p-[26px_34px] box-border overflow-y-auto">
            <article className="bg-white border border-[#E1E6F0] rounded-[16px] p-[22px_22px_24px] shadow-sm">
              <h1 className="m-0 mb-[14px] text-[16px] font-bold text-[#0B1536]">
                {previewReport.title}
              </h1>
              <p className="m-0 mb-[14px] text-[13px] text-[#566079]">
                {previewReport.generatedFrom}
              </p>

              {previewReport.sections.map((section, sIdx) => (
                <div key={sIdx} className="mb-[14px]">
                  <h3 className="m-0 mb-[6px] text-[14px] font-bold text-[#0B1536]">
                    {section.title}
                  </h3>
                  {section.content && (
                    <p className="m-0 text-[13.5px] leading-[1.5] text-[#0B1536]">
                      {section.content}
                    </p>
                  )}
                  {section.rows.length > 0 && (
                    <div className="mt-2 overflow-x-auto rounded-[12px] border border-[#DDE3EE]">
                      <table className="w-full border-collapse text-[13.5px]">
                        <thead>
                          <tr className="bg-[#FAFBFD]">
                            {Object.keys(section.rows[0]).map((header) => (
                              <th key={header} className="p-[10px_14px] text-left font-normal text-[#566079]">
                                {header}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {section.rows.map((row, rowIndex) => (
                            <tr key={rowIndex} className="border-t border-[#E3E8F1]">
                              {Object.keys(section.rows[0]).map((header) => (
                                <td key={header} className="p-[10px_14px] text-[#0B1536]">
                                  {row[header]}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}

              {previewReport.sources.length > 0 && (
                <>
                  <h2 className="m-0 mb-[10px] text-[14px] font-bold text-[#0B1536]">
                    {TEXTS.report.sourcesTitle}
                  </h2>
                  <div className="flex flex-wrap gap-[8px]">
                    {(
                      previewReport.sourceItems ??
                      previewReport.sources.map(
                        (label): ReportSourceItem => ({ label }),
                      )
                    ).map(
                      (src, sIdx) => {
                        const downloadable = Boolean(src.docId);
                        return downloadable ? (
                          <button
                            key={sIdx}
                            type="button"
                            onClick={() => void handleDownloadSource(src)}
                            title={TEXTS.common.downloadSourceTitle(src.title || src.label)}
                            className="h-[28px] px-[11px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12px] font-medium inline-flex items-center cursor-pointer hover:bg-[#E4EEFD] transition-colors"
                          >
                            {src.label}
                          </button>
                        ) : (
                          <span
                            key={sIdx}
                            className="h-[28px] px-[11px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12px] font-medium inline-flex items-center"
                          >
                            {src.label}
                          </span>
                        );
                      },
                    )}
                  </div>
                </>
              )}
            </article>
          </div>

          {/* Pied du panneau : Demander une modification */}
          <div className="flex-none p-[16px] border-t border-[#E3E8F1] bg-white">
            <button
              type="button"
              onClick={handleRequestModificationClick}
              className="w-full h-[42px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14.5px] font-medium hover:bg-[#F3F7FE] cursor-pointer transition-colors"
            >
              {TEXTS.report.requestModification}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center text-[#566079] text-[15px]">
          {TEXTS.common.loading}
        </div>
      }
    >
      <ChatContent />
    </Suspense>
  );
}
