"use client";

import React, { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import {
  AdminRoleRecord,
  ApiError,
  createKnowledgeFolder,
  deleteKnowledgeFolder,
  KnowledgeDocument,
  listAdminRoles,
  listKnowledgeDocuments,
  listKnowledgeFolders,
  removeKnowledgeDocument,
  saveAdminFolderAccess,
  uploadKnowledgeDocument,
} from "@/services/api";
import { Modal, Toast } from "@/components/ui";
import { TEXTS, translateRoleName } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

type DocumentItem = {
  id: string;
  title: string;
  type: "PDF" | "DOCX" | "TXT";
  status: string;
  statusType: "indexed" | "indexing" | "failed";
};

type FolderItem = {
  id: string;
  title: string;
  roles: string[];
  documentsCount: number;
  documents: DocumentItem[];
};

const documentTypes = { pdf: "PDF", docx: "DOCX", txt: "TXT" } as const;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 Mo

function mapDocument(document: KnowledgeDocument): DocumentItem {
  const status =
    document.indexing_status === "indexed"
      ? TEXTS.admin.indexed
      : document.indexing_status === "indexing"
        ? TEXTS.admin.indexingInProgress
        : TEXTS.admin.indexingFailed;

  return {
    id: String(document.id),
    title: document.title,
    type: documentTypes[document.source_type],
    status,
    statusType: document.indexing_status,
  };
}

function FolderIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1565E0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.6 6.6A16.5 16.5 0 0 0 2 12s4 7 10 7a9.7 9.7 0 0 0 4-.9" />
    </svg>
  );
}

function BaseConnaissanceContent() {
  const { user: currentUser, isLoading } = useSession();
  const { locale } = useLocale();
  const router = useRouter();

  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [roles, setRoles] = useState<AdminRoleRecord[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [loadingData, setLoadingData] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [toastVariant, setToastVariant] = useState<"success" | "error">("success");
  const fileInputRef = useRef<HTMLInputElement>(null);

  /* Modales */
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [deleteFolderTarget, setDeleteFolderTarget] = useState<FolderItem | null>(null);
  const [deletingFolder, setDeletingFolder] = useState(false);

  const [removeDocTarget, setRemoveDocTarget] = useState<{ folderId: string; doc: DocumentItem } | null>(null);
  const [removingDoc, setRemovingDoc] = useState(false);

  const [accessFolderTarget, setAccessFolderTarget] = useState<FolderItem | null>(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState<number[]>([]);
  const [savingAccess, setSavingAccess] = useState(false);

  const [uploadFolderId, setUploadFolderId] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState<{
    folderId: string;
    fileName: string;
  } | null>(null);
  const trackedIndexingIdsRef = useRef<Set<string>>(new Set());
  const uploadingFolderId = uploadingFile?.folderId ?? null;

  useEffect(() => {
    if (!isLoading && !canAccessAdmin(currentUser)) {
      router.replace("/chat");
    }
  }, [currentUser, isLoading, router]);

  const loadData = useCallback(async () => {
    try {
      const [knowledgeFolders, adminRoles] = await Promise.all([
        listKnowledgeFolders(),
        listAdminRoles(),
      ]);
      const data = await Promise.all(
        knowledgeFolders.map(async (folder) => {
          const documents = await listKnowledgeDocuments(folder.id);
          return {
            id: String(folder.id),
            title: folder.name,
            roles: folder.roles,
            documentsCount: documents.length,
            documents: documents.map(mapDocument),
          };
        }),
      );
      setRoles(adminRoles);
      setFolders(data);
    } catch (error) {
      setToastVariant("error");
      setToast(error instanceof ApiError ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setLoadingData(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);

  useEffect(() => {
    if (!isLoading && canAccessAdmin(currentUser)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Fetch after the authenticated session is available.
      void loadData();
    }
  }, [currentUser, isLoading, loadData]);

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      await createKnowledgeFolder(newFolderName.trim());
      setToast(TEXTS.toasts.folderCreated);
      setToastVariant("success");
      setCreateFolderOpen(false);
      setNewFolderName("");
      await loadData();
    } catch (error) {
      setToastVariant("error");
      setToast(error instanceof ApiError ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleDeleteFolder = async () => {
    if (!deleteFolderTarget) return;
    setDeletingFolder(true);
    try {
      await deleteKnowledgeFolder(Number(deleteFolderTarget.id));
      setToast(TEXTS.toasts.folderDeleted);
      setToastVariant("success");
      setDeleteFolderTarget(null);
      await loadData();
    } catch (error) {
      setToastVariant("error");
      setToast(error instanceof ApiError ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setDeletingFolder(false);
    }
  };

  const handleRemoveDoc = async () => {
    if (!removeDocTarget) return;
    setRemovingDoc(true);
    try {
      await removeKnowledgeDocument(Number(removeDocTarget.doc.id));
      setToast(TEXTS.toasts.documentRemoved);
      setToastVariant("success");
      setRemoveDocTarget(null);
      await loadData();
    } catch (error) {
      setToastVariant("error");
      setToast(error instanceof ApiError ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setRemovingDoc(false);
    }
  };

  const openFilePicker = (folderId: string) => {
    if (uploadingFile) return;
    setUploadFolderId(folderId);
    fileInputRef.current?.click();
  };

  const handleFileSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    const folderId = uploadFolderId;
    event.currentTarget.value = "";
    setUploadFolderId(null);
    if (!file || !folderId) {
      return;
    }

    setUploadingFile({ folderId, fileName: file.name });
    setExpandedFolders((current) => ({ ...current, [folderId]: true }));
    if (file.size > MAX_UPLOAD_BYTES) {
      setToastVariant("error");
      setToast(TEXTS.admin.documentTooLarge(10));
      return;
    }
    try {
      const created = await uploadKnowledgeDocument(Number(folderId), file, {
        background: true,
      });
      const mapped = mapDocument(created);
      setFolders((current) =>
        current.map((folder) => {
          if (folder.id !== folderId) return folder;
          const exists = folder.documents.some((doc) => doc.id === mapped.id);
          const nextDocs = exists
            ? folder.documents.map((doc) => (doc.id === mapped.id ? mapped : doc))
            : [...folder.documents, mapped];
          return {
            ...folder,
            documents: nextDocs,
            documentsCount: nextDocs.length,
          };
        }),
      );
      if (created.indexing_status === "indexing") {
        trackedIndexingIdsRef.current.add(String(created.id));
      } else if (created.indexing_status === "indexed") {
        setToast(TEXTS.toasts.documentAdded);
        setToastVariant("success");
      } else {
        setToastVariant("error");
        setToast(TEXTS.admin.indexingFailed);
      }
      await loadData();
    } catch (error) {
      setToastVariant("error");
      setToast(error instanceof ApiError ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setUploadingFile(null);
    }
  };

  const hasIndexingDocuments = folders.some((folder) =>
    folder.documents.some((doc) => doc.statusType === "indexing"),
  );

  useEffect(() => {
    if (!hasIndexingDocuments) return;
    let active = true;
    const poll = async () => {
      try {
        const knowledgeFolders = await listKnowledgeFolders();
        const refreshed = await Promise.all(
          knowledgeFolders.map(async (folder) => {
            const documents = await listKnowledgeDocuments(folder.id);
            return {
              id: String(folder.id),
              title: folder.name,
              roles: folder.roles,
              documentsCount: documents.length,
              documents: documents.map(mapDocument),
            };
          }),
        );
        if (!active) return;
        setFolders(refreshed);
        const tracked = trackedIndexingIdsRef.current;
        if (tracked.size > 0) {
          for (const folder of refreshed) {
            for (const doc of folder.documents) {
              if (!tracked.has(doc.id)) continue;
              if (doc.statusType === "indexed") {
                tracked.delete(doc.id);
                setToast(TEXTS.toasts.documentAdded);
                setToastVariant("success");
              } else if (doc.statusType === "failed") {
                tracked.delete(doc.id);
                setToastVariant("error");
                setToast(TEXTS.admin.indexingFailed);
              }
            }
          }
        }
      } catch {
        // Retry on the next polling tick without disrupting active indexing UI.
      }
    };
    const intervalId = window.setInterval(() => {
      void poll();
    }, 1500);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [hasIndexingDocuments]);

  const toggleFolderContent = (folderId: string) => {
    setExpandedFolders((current) => ({
      ...current,
      [folderId]: !current[folderId],
    }));
  };

  const nonEmptyFolders = folders.filter((folder) => folder.documents.length > 0);
  const allNonEmptyExpanded =
    nonEmptyFolders.length > 0 &&
    nonEmptyFolders.every((folder) => Boolean(expandedFolders[folder.id]));

  const handleToggleAllFolders = () => {
    if (allNonEmptyExpanded) {
      setExpandedFolders({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const folder of nonEmptyFolders) {
      next[folder.id] = true;
    }
    setExpandedFolders(next);
  };

  const openAccessModal = (folder: FolderItem) => {
    const initialIds = roles
      .filter((role) => !role.is_admin && folder.roles.includes(role.name))
      .map((role) => role.id);
    setSelectedRoleIds(initialIds);
    setAccessFolderTarget(folder);
  };

  const toggleRoleAccess = (roleId: number) => {
    setSelectedRoleIds((current) =>
      current.includes(roleId)
        ? current.filter((id) => id !== roleId)
        : [...current, roleId],
    );
  };

  const handleSaveAccess = async () => {
    if (!accessFolderTarget) return;
    setSavingAccess(true);
    try {
      await saveAdminFolderAccess(Number(accessFolderTarget.id), selectedRoleIds);
      setToast(TEXTS.admin.accessUpdated);
      setToastVariant("success");
      setAccessFolderTarget(null);
      await loadData();
    } catch (error) {
      setToastVariant("error");
      setToast(error instanceof ApiError ? error.message : TEXTS.toasts.operationFailed);
    } finally {
      setSavingAccess(false);
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-col overflow-x-hidden">
      <div className="flex flex-none flex-wrap items-center justify-end gap-[10px] p-[12px_16px] md:px-[42px] md:pt-[16px]">
        {nonEmptyFolders.length > 1 && (
          <button
            type="button"
            onClick={handleToggleAllFolders}
            className="hidden md:inline-flex items-center gap-[8px] h-[38px] px-[16px] border border-[#DDE3EE] rounded-[999px] bg-white text-[#0B1536] text-[14px] font-medium hover:bg-[#F3F7FE] hover:border-[#1565E0] hover:text-[#1565E0] cursor-pointer transition-colors"
          >
            {allNonEmptyExpanded ? <EyeOffIcon /> : <EyeIcon />}
            {allNonEmptyExpanded ? TEXTS.admin.hideAllFolders : TEXTS.admin.showAllFolders}
          </button>
        )}
        <button
          type="button"
          onClick={() => setCreateFolderOpen(true)}
          className="h-[46px] w-full border-0 rounded-[999px] bg-[#1565E0] text-white text-[15px] font-medium hover:bg-[#0F4FB8] cursor-pointer transition-colors md:h-[38px] md:w-auto md:px-[18px] md:text-[14.5px]"
        >
          {TEXTS.admin.createFolder}
        </button>
      </div>

      <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
          {/* Desktop */}
          <div className="hidden md:flex flex-col gap-[14px] p-[24px_42px]">
            {loadingData ? (
              <div className="text-[#566079]">{TEXTS.common.loading}</div>
            ) : folders.length === 0 ? (
              <div className="border border-[#DDE3EE] rounded-[16px] p-[24px] text-[#566079] text-[15px]">
                {TEXTS.admin.emptyFolder}
              </div>
            ) : (
              folders.map((folder) => {
                const isExpanded = Boolean(expandedFolders[folder.id]);
                const hasDocuments = folder.documents.length > 0;
                return (
                  <section key={folder.id} className="border border-[#DDE3EE] rounded-[16px] p-[12px_16px] bg-white">
                    <div className="flex items-center gap-[12px] min-h-[42px]">
                      <span className="ml-[2px] flex-none"><FolderIcon /></span>
                      <button
                        type="button"
                        disabled={!hasDocuments}
                        aria-expanded={hasDocuments ? isExpanded : undefined}
                        onClick={() => hasDocuments && toggleFolderContent(folder.id)}
                        className={`min-w-0 flex-1 border-0 bg-transparent p-0 text-left text-[15.5px] font-bold text-[#0B1536] truncate ${
                          hasDocuments ? "cursor-pointer hover:text-[#1565E0] transition-colors" : "cursor-default"
                        }`}
                      >
                        {folder.title}
                      </button>
                      <span className="h-[26px] px-[11px] border border-[#DDE3EE] bg-[#F3F5F9] text-[#566079] rounded-[999px] text-[12.5px] flex items-center flex-none">
                        {folder.documentsCount === 0
                          ? TEXTS.admin.empty
                          : TEXTS.admin.documentCount(folder.documentsCount)}
                      </span>
                      {hasDocuments && (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleFolderContent(folder.id)}
                          className="h-[36px] px-[14px] border border-[#DDE3EE] rounded-[999px] bg-white text-[#0B1536] text-[13.5px] font-medium inline-flex items-center gap-[8px] hover:bg-[#F3F7FE] hover:border-[#1565E0] hover:text-[#1565E0] cursor-pointer transition-colors whitespace-nowrap"
                        >
                          {isExpanded ? <EyeOffIcon /> : <EyeIcon />}
                          {isExpanded ? TEXTS.admin.hideFolderContents : TEXTS.admin.showFolderContents}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-[8px] flex-wrap pt-[10px] pb-[4px]">
                      <span className="text-[13.5px] text-[#566079]">{TEXTS.admin.accessPrefix}</span>
                      {folder.roles.length > 0 ? (
                        folder.roles.map((roleName) => (
                          <span
                            key={roleName}
                            className="h-[26px] px-[10px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12.5px] font-medium inline-flex items-center"
                          >
                            {translateRoleName(roleName)}
                          </span>
                        ))
                      ) : (
                        <span className="h-[26px] px-[10px] border border-[#DDE3EE] bg-[#F3F5F9] text-[#566079] rounded-[999px] text-[12.5px] inline-flex items-center">
                          {TEXTS.admin.noFolderRoles}
                        </span>
                      )}
                      <span className="flex-1" />
                      <button
                        type="button"
                        onClick={() => openAccessModal(folder)}
                        className="h-[36px] px-[14px] border border-[#DDE3EE] rounded-[999px] bg-white text-[#0B1536] text-[13.5px] font-medium hover:bg-[#F3F7FE] hover:border-[#1565E0] hover:text-[#1565E0] cursor-pointer transition-colors whitespace-nowrap"
                      >
                        {TEXTS.admin.manageAccess}
                      </button>
                      <button
                        type="button"
                        aria-busy={uploadingFolderId === folder.id}
                        disabled={Boolean(uploadingFolderId)}
                        onClick={() => openFilePicker(folder.id)}
                        className="h-[36px] px-[16px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[13.5px] font-medium hover:bg-[#0F4FB8] cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        {uploadingFolderId === folder.id ? TEXTS.admin.indexingInProgress : TEXTS.admin.addDocuments}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteFolderTarget(folder)}
                        className="h-[36px] px-[14px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[13.5px] font-medium hover:bg-[#F3F7FE] cursor-pointer transition-colors whitespace-nowrap"
                      >
                        {TEXTS.admin.deleteFolder}
                      </button>
                    </div>

                    {uploadingFile?.folderId === folder.id && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="mt-[8px] flex items-center gap-[10px] px-[14px] py-[10px] rounded-[12px] bg-[#F3F7FE] border border-[#C9DBFA] text-[#0F4FB8] text-[14px]"
                      >
                        <span
                          aria-hidden="true"
                          className="w-[16px] h-[16px] flex-none rounded-full border-2 border-[#1565E0] border-t-transparent animate-spin"
                        />
                        <span className="min-w-0 truncate">
                          {TEXTS.admin.uploadInProgress(uploadingFile.fileName)}
                        </span>
                      </div>
                    )}

                    {!hasDocuments && uploadingFile?.folderId !== folder.id ? (
                      <div
                        role="status"
                        className="mt-[8px] flex items-center gap-[10px] px-[14px] py-[10px] rounded-[12px] bg-[#FFF8E6] border border-[#F3D68A] text-[#9A4B00] text-[14px]"
                      >
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 8v5M12 16.5h.01" />
                        </svg>
                        <span>{TEXTS.admin.emptyFolderGuidance}</span>
                      </div>
                    ) : (
                      isExpanded && (
                        <div className="mt-[8px] border-t border-[#E3E8F1]">
                          <table className="w-full border-collapse text-[14.5px]">
                            <tbody>
                              {folder.documents.map((doc, docIndex) => (
                                <tr key={doc.id} className={docIndex > 0 ? "border-t border-[#E3E8F1]" : ""}>
                                  <td className="p-[12px_10px] w-[42%] text-[#0B1536]">{doc.title}</td>
                                  <td className="p-[12px_10px] w-[14%] text-[#566079]">{doc.type}</td>
                                  <td className="p-[12px_10px]">
                                    <span className="inline-flex items-center gap-[8px]">
                                      <span
                                        className={`w-[8px] h-[8px] rounded-full ${
                                          doc.statusType === "indexed"
                                            ? "bg-[#1E9E5A]"
                                            : doc.statusType === "indexing"
                                              ? "bg-[#D98A00] animate-pulse"
                                              : "bg-[#A11D1D]"
                                        }`}
                                      />
                                      {doc.status}
                                    </span>
                                  </td>
                                  <td className="p-[8px_10px] text-right">
                                    <button
                                      type="button"
                                      onClick={() => setRemoveDocTarget({ folderId: folder.id, doc })}
                                      className="h-[34px] px-[14px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[13.5px] font-medium hover:bg-[#F3F7FE] cursor-pointer transition-colors"
                                    >
                                      {TEXTS.common.remove}
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )
                    )}
                  </section>
                );
              })
            )}
          </div>

          {/* Mobile */}
          <div className="flex flex-col gap-[12px] p-[0_16px_16px] md:hidden">
            {loadingData ? (
              <div className="text-[#566079]">{TEXTS.common.loading}</div>
            ) : folders.length === 0 ? (
              <div className="border border-[#DDE3EE] rounded-[14px] p-[16px] text-[#566079] text-[14.5px]">
                {TEXTS.admin.emptyFolder}
              </div>
            ) : (
              folders.map((folder) => {
                const isExpanded = Boolean(expandedFolders[folder.id]);
                const hasDocuments = folder.documents.length > 0;
                return (
                  <div key={folder.id} className="border border-[#DDE3EE] rounded-[14px] p-[14px_16px] flex flex-col gap-[10px] bg-white">
                    <div className="flex min-w-0 items-center justify-between gap-[8px]">
                      <button
                        type="button"
                        disabled={!hasDocuments}
                        aria-expanded={hasDocuments ? isExpanded : undefined}
                        onClick={() => hasDocuments && toggleFolderContent(folder.id)}
                        className="flex min-w-0 flex-1 items-center gap-[10px] border-0 bg-transparent p-0 text-left text-[15.5px] font-bold text-[#0B1536]"
                      >
                        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#1565E0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="flex-none"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                        <span className="min-w-0 break-words">{folder.title}</span>
                      </button>
                      <span className="h-[24px] px-[10px] border border-[#DDE3EE] bg-[#F3F5F9] text-[#566079] rounded-[999px] text-[12px] flex items-center flex-none">
                        {folder.documentsCount === 0
                          ? TEXTS.admin.empty
                          : TEXTS.admin.documentCount(folder.documentsCount)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-[6px]">
                      <span className="text-[13px] text-[#566079]">{TEXTS.admin.accessPrefix}</span>
                      {folder.roles.length > 0 ? (
                        folder.roles.map((roleName) => (
                          <span
                            key={roleName}
                            className="h-[24px] px-[9px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] rounded-[999px] text-[12px] font-medium inline-flex items-center"
                          >
                            {translateRoleName(roleName)}
                          </span>
                        ))
                      ) : (
                        <span className="h-[24px] px-[9px] border border-[#DDE3EE] bg-[#F3F5F9] text-[#566079] rounded-[999px] text-[12px] inline-flex items-center">
                          {TEXTS.admin.noFolderRoles}
                        </span>
                      )}
                    </div>

                    {uploadingFile?.folderId === folder.id && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="flex items-center gap-[8px] px-[12px] py-[10px] rounded-[12px] bg-[#F3F7FE] border border-[#C9DBFA] text-[#0F4FB8] text-[13.5px]"
                      >
                        <span
                          aria-hidden="true"
                          className="w-[15px] h-[15px] flex-none rounded-full border-2 border-[#1565E0] border-t-transparent animate-spin"
                        />
                        <span className="min-w-0 break-words">
                          {TEXTS.admin.uploadInProgress(uploadingFile.fileName)}
                        </span>
                      </div>
                    )}

                    {!hasDocuments && uploadingFile?.folderId !== folder.id ? (
                      <div
                        role="status"
                        className="flex items-center gap-[8px] px-[12px] py-[10px] rounded-[12px] bg-[#FFF8E6] border border-[#F3D68A] text-[#9A4B00] text-[13.5px]"
                      >
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 8v5M12 16.5h.01" />
                        </svg>
                        <span>{TEXTS.admin.emptyFolderShort}</span>
                      </div>
                    ) : (
                      isExpanded &&
                      folder.documents.map((doc) => (
                        <div key={doc.id} className="flex min-w-0 flex-col gap-[8px] border-t border-[#E3E8F1] py-[10px]">
                          <div className="w-full min-w-0 break-words text-[14.5px]">{doc.title}</div>
                          <div className="flex min-w-0 flex-wrap items-center gap-[6px] text-[13px] text-[#566079]">
                            <span>{doc.type}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`w-[7px] h-[7px] flex-none rounded-full ${doc.statusType === "indexed" ? "bg-[#1E9E5A]" : doc.statusType === "indexing" ? "bg-[#D98A00]" : "bg-[#A11D1D]"}`} />
                            <span className="min-w-0 break-words">{doc.status}</span>
                          </div>
                          <button type="button" onClick={() => setRemoveDocTarget({ folderId: folder.id, doc })} className="h-[36px] w-full border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[14px] font-medium">{TEXTS.common.remove}</button>
                        </div>
                      ))
                    )}

                    <div className="flex flex-col gap-[8px]">
                      {hasDocuments && (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleFolderContent(folder.id)}
                          className="h-[40px] w-full border border-[#DDE3EE] rounded-[999px] bg-white text-[#0B1536] text-[13.5px] font-medium inline-flex items-center justify-center gap-[8px]"
                        >
                          {isExpanded ? <EyeOffIcon /> : <EyeIcon />}
                          {isExpanded ? TEXTS.admin.hideFolderContents : TEXTS.admin.showFolderContents}
                        </button>
                      )}
                      <div className="flex gap-[8px]">
                        <button
                          type="button"
                          onClick={() => openAccessModal(folder)}
                          className="flex-1 h-[40px] border border-[#DDE3EE] rounded-[999px] bg-white text-[#0B1536] text-[13.5px] font-medium"
                        >
                          {TEXTS.admin.manageAccess}
                        </button>
                        <button
                          type="button"
                          aria-busy={uploadingFolderId === folder.id}
                          disabled={Boolean(uploadingFolderId)}
                          onClick={() => openFilePicker(folder.id)}
                          className="flex-1 h-[40px] border-0 rounded-[999px] bg-[#1565E0] text-white text-[13.5px] font-medium"
                        >
                          {uploadingFolderId === folder.id ? TEXTS.admin.indexingInProgress : TEXTS.admin.uploadDocument}
                        </button>
                      </div>
                      <button type="button" onClick={() => setDeleteFolderTarget(folder)} className="h-[40px] w-full border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[13.5px] font-medium">{TEXTS.admin.deleteFolder}</button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
      </main>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt"
        className="hidden"
        onChange={handleFileSelection}
      />

      {/* Modale : créer dossier */}
      <Modal
        isOpen={createFolderOpen}
        title={TEXTS.modals.createFolder.title}
        description={TEXTS.modals.createFolder.description}
        confirmLabel={TEXTS.modals.createFolder.confirm}
        onClose={() => { setCreateFolderOpen(false); setNewFolderName(""); }}
        onConfirm={handleCreateFolder}
        isLoading={creatingFolder}
      >
        <label className="flex flex-col gap-[7px] text-[14px] font-medium">
          {TEXTS.modals.createFolder.label}
          <input
            type="text"
            autoFocus
            placeholder={TEXTS.modals.createFolder.placeholder}
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            className="w-full h-[46px] box-border border border-[#C5CDDD] rounded-[10px] px-[14px] text-[15px] text-[#0B1536] bg-white outline-none focus:border-[#1565E0]"
          />
        </label>
      </Modal>

      {/* Modale : supprimer dossier */}
      <Modal
        isOpen={Boolean(deleteFolderTarget)}
        title={TEXTS.modals.deleteFolder.title}
        description={TEXTS.modals.deleteFolder.description}
        confirmLabel={TEXTS.modals.deleteFolder.confirm}
        onClose={() => setDeleteFolderTarget(null)}
        onConfirm={handleDeleteFolder}
        isLoading={deletingFolder}
      />

      {/* Modale : retirer document */}
      <Modal
        isOpen={Boolean(removeDocTarget)}
        title={TEXTS.modals.removeDocument.title}
        description={TEXTS.modals.removeDocument.description}
        confirmLabel={TEXTS.modals.removeDocument.confirm}
        onClose={() => setRemoveDocTarget(null)}
        onConfirm={handleRemoveDoc}
        isLoading={removingDoc}
      />

      {/* Modale : gérer l'accès au dossier */}
      <Modal
        isOpen={Boolean(accessFolderTarget)}
        title={accessFolderTarget ? `${TEXTS.admin.manageAccess}: ${accessFolderTarget.title}` : TEXTS.admin.manageAccess}
        description={TEXTS.admin.folderAccessDescription}
        confirmLabel={TEXTS.common.save}
        onClose={() => {
          if (!savingAccess) setAccessFolderTarget(null);
        }}
        onConfirm={handleSaveAccess}
        isLoading={savingAccess}
      >
        <div className="flex flex-col gap-[6px]">
          {roles.map((role) => (
            <label
              key={role.id}
              className="flex items-center gap-[10px] min-h-[36px] text-[14.5px] text-[#0B1536] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={role.is_admin || selectedRoleIds.includes(role.id)}
                disabled={role.is_admin}
                onChange={() => !role.is_admin && toggleRoleAccess(role.id)}
                className="w-[18px] h-[18px] accent-[#1565E0]"
              />
              <span>
                {role.is_admin ? TEXTS.admin.alwaysAllowedRole(translateRoleName(role.name)) : translateRoleName(role.name)}
              </span>
            </label>
          ))}
        </div>
      </Modal>

      {toast && <Toast message={toast} variant={toastVariant} onClose={() => setToast(null)} />}
    </div>
  );
}

export default function BaseConnaissancePage() {
  return (
    <Suspense fallback={null}>
      <BaseConnaissanceContent />
    </Suspense>
  );
}
