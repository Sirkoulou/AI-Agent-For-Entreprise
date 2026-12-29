"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useParams } from "next/navigation";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { Toast } from "@/components/ui";
import ExportModal from "@/components/ExportModal";
import {
  downloadReport,
  downloadRoleDocument,
  getReport,
  reviseReport,
} from "@/services/api";
import {
  reportText,
  toReportView,
  type ReportSourceItem,
  type ReportView,
} from "@/services/report-view";

function FullScreenReportContent() {
  useLocale();
  const router = useRouter();
  const params = useParams();
  const reportId = (params?.id as string) || "rep-1";

  const [report, setReport] = useState<ReportView | null>(null);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [modInput, setModInput] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastVariant, setToastVariant] = useState<"success" | "error">("success");
  const [savingModification, setSavingModification] = useState(false);
  const modInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    getReport(Number(reportId))
      .then((response) => {
        if (active) setReport(toReportView(response));
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadingError(
            error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
          );
        }
      });
    return () => {
      active = false;
    };
  }, [reportId]);

  const handleCopy = () => {
    if (navigator.clipboard && report) {
      void navigator.clipboard.writeText(reportText(report)).catch((error: unknown) => {
        setToastVariant("error");
        setToastMessage(error instanceof Error ? error.message : TEXTS.toasts.operationFailed);
      });
    }
    setToastVariant("success");
    setToastMessage(TEXTS.toasts.reportCopiedClipboard);
  };

  const handleZoomIn = () => {
    setZoom((prev) => Math.min(prev + 10, 150));
  };

  const handleZoomOut = () => {
    setZoom((prev) => Math.max(prev - 10, 70));
  };

  const handleSendModification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modInput.trim()) return;

    setSavingModification(true);
    try {
      const updated = await reviseReport(Number(reportId), modInput);
      const nextReport = toReportView(updated);
      setReport(nextReport);
      setModInput("");
      setToastMessage(null);
      router.replace(`/rapport/${nextReport.id}`);
    } catch (error) {
      setToastVariant("error");
      setToastMessage(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    } finally {
      setSavingModification(false);
    }
  };

  const handleExport = async (format: "PDF" | "Excel") => {
    await downloadReport(Number(reportId), format);
    setToastVariant("success");
    setToastMessage(
      format === "PDF" ? TEXTS.toasts.reportExportedPdf : TEXTS.toasts.reportExportedExcel,
    );
  };

  const handleDownloadSource = async (docId?: number, title?: string) => {
    if (!docId) return;
    try {
      await downloadRoleDocument(docId, title);
    } catch (error) {
      setToastVariant("error");
      setToastMessage(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    }
  };

  if (!report) {
    return (
      <div role={loadingError ? "alert" : undefined} className="flex-1 flex items-center justify-center text-[#566079] text-[15px]">
        {loadingError ?? TEXTS.common.loading}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#F3F5F9] font-sans text-[#0B1536] overflow-hidden">
      {/* Toast flottant */}
      {toastMessage && (
        <Toast
          variant={toastVariant}
          message={toastMessage}
          onClose={() => setToastMessage(null)}
        />
      )}

      {/* En-tête sur une seule ligne sans débordement (Mobile-Rapport.html & Rapport-Plein-Ecran.html) */}
      <header className="h-[56px] md:h-[58px] flex-none box-border border-b border-[#E3E8F1] flex items-center justify-between gap-[6px] md:gap-[12px] px-[8px] md:px-[20px] bg-white z-20">
        <div className="flex items-center gap-[6px] md:gap-[12px] min-w-0 flex-1">
          {/* Bouton fermer */}
          <button
            type="button"
            onClick={() => router.push("/chat")}
            aria-label={TEXTS.report.closePreviewAriaLabel}
            className="w-[40px] h-[40px] md:w-[44px] md:h-[44px] flex-none border-0 bg-transparent text-[#0B1536] flex items-center justify-center cursor-pointer rounded-full hover:bg-[#F3F5F9] transition-colors"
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
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>

          {/* Titre (visible sur desktop) */}
          <span className="text-[16px] font-semibold text-[#0B1536] truncate hidden md:inline">
            {report.title}
          </span>

          {/* Bouton copier (desktop) */}
          <button
            type="button"
            onClick={handleCopy}
            aria-label={TEXTS.report.copyReportAriaLabel}
            className="w-[32px] h-[32px] border-0 bg-transparent text-[#566079] hover:text-[#1565E0] hidden md:flex items-center justify-center cursor-pointer rounded-full hover:bg-[#F3F5F9] transition-colors flex-none"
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

          {/* Badge « Brouillon, 2 pages » */}
          <span className="h-[26px] md:h-[28px] px-[8px] md:px-[12px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[11.5px] md:text-[12.5px] font-medium flex items-center whitespace-nowrap flex-none">
            {report.subtitle}
          </span>
        </div>

        {/* Côté droit de l'en-tête : Modifier et Exporter adaptés */}
        <div className="flex items-center gap-[6px] md:gap-[10px] flex-none">
          <span className="text-[14px] text-[#566079] mr-[4px] hidden md:inline">
            {report.subtitle}
          </span>

          {/* Bouton Modifier compact */}
          <button
            type="button"
            onClick={() => modInputRef.current?.focus()}
            className="h-[34px] md:h-[38px] px-[10px] md:px-[16px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[13px] md:text-[14.5px] font-medium hover:bg-[#F3F7FE] cursor-pointer flex items-center gap-[4px] md:gap-[6px] transition-colors flex-none"
          >
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
            <span>{TEXTS.report.modify}</span>
          </button>

          {/* Bouton Exporter compact */}
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="h-[34px] md:h-[38px] px-[10px] md:px-[17px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[13px] md:text-[14.5px] font-medium flex items-center gap-[4px] md:gap-[8px] cursor-pointer hover:bg-[#0F4FB8] transition-colors flex-none"
          >
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
            </svg>
            <span>{TEXTS.report.export}</span>
          </button>
        </div>
      </header>

      {/* Zone de défilement unique pour l'ensemble du document (aucun conteneur qui coupe) */}
      <main className="flex-1 min-h-0 overflow-y-auto px-[12px] md:px-[24px] pt-[16px] md:pt-[34px] pb-[120px] md:pb-[110px] flex justify-center">
        <article
          style={{
            transform: typeof window !== "undefined" && window.innerWidth >= 768 ? `scale(${zoom / 100})` : undefined,
            transformOrigin: "top center",
          }}
          className="w-full max-w-[790px] box-border bg-white border border-[#E1E6F0] rounded-[16px] p-[20px_18px] md:p-[58px_58px_80px] shadow-sm transition-transform duration-150 h-fit"
        >
          <h1 className="m-0 mb-[12px] md:mb-[22px] text-[18px] md:text-[26px] font-bold tracking-[-0.01em] text-[#0B1536]">
            {report.title}
          </h1>
          <p className="m-0 mb-[16px] md:mb-[24px] text-[13.5px] md:text-[15px] text-[#566079]">
            {report.generatedFrom || TEXTS.report.generatedFrom}
          </p>

          {/* Sections du rapport */}
          {report.sections.map((sec, idx) => (
            <div key={idx} className="mb-[20px] md:mb-[24px]">
              <h2 className="m-0 mb-[10px] md:mb-[16px] text-[15px] md:text-[20px] font-semibold text-[#0B1536]">
                {sec.title}
              </h2>
              {sec.content && (
                <p className="m-0 text-[14px] md:text-[15px] leading-[1.55] text-[#0B1536]">
                  {sec.content}
                </p>
              )}
              {sec.rows.length > 0 && (
                <div className="mt-3 w-full overflow-x-auto border border-[#DDE3EE] rounded-[12px]">
                  <table className="w-full border-collapse text-[13.5px] md:text-[14.5px]">
                    <thead>
                      <tr className="bg-[#FAFBFD]">
                        {Object.keys(sec.rows[0]).map((header) => (
                          <th key={header} className="text-left font-normal text-[#566079] p-[11px_14px] md:p-[13px_20px]">
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sec.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {Object.keys(sec.rows[0]).map((header) => (
                            <td key={header} className="p-[12px_14px] md:p-[14px_20px] border-t border-[#E3E8F1] text-[#0B1536]">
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

          {report.sources.length > 0 && (
            <>
              <h2 className="m-0 mb-[10px] md:mb-[16px] text-[15px] md:text-[20px] font-semibold text-[#0B1536]">
                {TEXTS.report.sourcesTitle}
              </h2>
              <div className="flex gap-[9px] flex-wrap">
                {(
                  report.sourceItems ??
                  report.sources.map((label): ReportSourceItem => ({ label }))
                ).map(
                  (src, sIdx) =>
                    src.docId ? (
                      <button
                        key={sIdx}
                        type="button"
                        onClick={() => void handleDownloadSource(src.docId, src.title)}
                        title={TEXTS.common.downloadSourceTitle(src.title || src.label)}
                        className="h-[28px] px-[11px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12.5px] font-medium inline-flex items-center cursor-pointer hover:bg-[#E4EEFD] transition-colors"
                      >
                        {src.label}
                      </button>
                    ) : (
                      <span
                        key={sIdx}
                        className="h-[28px] px-[11px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12.5px] font-medium inline-flex items-center"
                      >
                        {src.label}
                      </span>
                    ),
                )}
              </div>
            </>
          )}
        </article>
      </main>

      {/* Barre « Demander une modification » fixée en bas */}
      <div className="fixed bottom-0 left-0 right-0 z-30 p-[12px] bg-white border-t border-[#E3E8F1] md:border-0 md:bg-transparent md:bottom-[20px] md:left-1/2 md:-translate-x-1/2 md:right-auto md:w-full md:max-w-[646px] md:p-0">
        <form
          onSubmit={handleSendModification}
          className="w-full box-border h-[54px] md:h-[64px] border border-[#C5CDDD] rounded-[999px] flex items-center pl-[18px] md:pl-[28px] pr-[5px] md:pr-[9px] bg-white shadow-[0_4px_16px_rgba(11,21,54,.08)] md:shadow-[0_6px_20px_rgba(11,21,54,.10)]"
        >
          <input
            ref={modInputRef}
            type="text"
            aria-label={TEXTS.report.requestModificationAriaLabel}
            placeholder={TEXTS.report.requestModificationPlaceholder}
            value={modInput}
            onChange={(e) => setModInput(e.target.value)}
            disabled={savingModification}
            className="flex-1 min-w-0 border-0 outline-none text-[14px] md:text-[15px] bg-transparent text-[#0B1536] h-[40px] placeholder-[#6B7388]"
          />
          <button
            type="submit"
            aria-label={TEXTS.chat.sendAriaLabel}
            disabled={!modInput.trim() || savingModification}
            className="w-[44px] h-[44px] md:w-[46px] md:h-[46px] rounded-full border-0 bg-[#1565E0] text-white flex items-center justify-center cursor-pointer hover:bg-[#0F4FB8] transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex-none"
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
        </form>
      </div>

      {/* Contrôles de zoom en bas à droite — masqués en mobile (<768px) */}
      <div className="hidden md:flex fixed right-[26px] bottom-[24px] z-30 h-[54px] box-border bg-white border border-[#DDE3EE] rounded-[14px] items-center gap-[4px] px-[8px] shadow-sm">
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label={TEXTS.report.zoomOutAriaLabel}
          className="w-[36px] h-[36px] border-0 bg-transparent text-[#1565E0] flex items-center justify-center cursor-pointer rounded-full hover:bg-[#E4EEFD] transition-colors"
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
          >
            <path d="M5 12h14" />
          </svg>
        </button>
        <span className="text-[14px] min-w-[50px] text-center whitespace-nowrap text-[#0B1536] font-medium">
          {zoom} %
        </span>
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label={TEXTS.report.zoomInAriaLabel}
          className="w-[36px] h-[36px] border-0 bg-transparent text-[#1565E0] flex items-center justify-center cursor-pointer rounded-full hover:bg-[#E4EEFD] transition-colors"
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
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>

      {/* Modale d'export PDF / Excel */}
      <ExportModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={handleExport}
      />
    </div>
  );
}

export default function FullScreenReportPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center text-[#566079] text-[15px]">
          {TEXTS.common.loading}
        </div>
      }
    >
      <FullScreenReportContent />
    </Suspense>
  );
}
