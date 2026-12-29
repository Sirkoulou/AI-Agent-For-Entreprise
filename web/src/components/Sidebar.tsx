"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { TEXTS, translateRoleName } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { useSession } from "@/lib/session";
import { canAccessAdmin } from "@/lib/permissions";
import { Modal, Toast } from "@/components/ui";
import {
  CONVERSATIONS_UPDATED_EVENT,
  CONVERSATION_DELETED_EVENT,
  deleteConversation,
  listConversations,
} from "@/services/api";

let newConversationSequence = 0;

export interface SidebarProps {
  active?: string;
  role?: "user" | "admin";
  isOpen?: boolean;
  closable?: boolean;
  onClose?: () => void;
  onNavigate?: (key: string) => void;
  onSelectRecent?: (title: string) => void;
  recentConversations?: Array<{ id: string | number; title: string }>;
  user?: {
    name: string;
    role: string;
    initials: string;
  };
  className?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  active: propActive = "new",
  role: propRole,
  isOpen = false,
  closable = false,
  onClose,
  onNavigate,
  onSelectRecent,
  recentConversations: suppliedRecentConversations,
  user: propUser,
  className = "",
}) => {
  const router = useRouter();
  const { locale, setLocale } = useLocale();
  const { user: sessionUser, logout } = useSession();

  const [activeItem, setActiveItem] = useState<string>(propActive);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string | number;
    title: string;
  } | null>(null);
  const [isDeletingConversation, setIsDeletingConversation] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    variant: "success" | "error";
  } | null>(null);
  const [fetchedRecentConversations, setFetchedRecentConversations] = useState<{
    userId: string;
    items: Array<{ id: number; title: string }>;
  } | null>(null);
  const [recentError, setRecentError] = useState<{
    userId: string;
    message: string;
  } | null>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const sessionUserId = sessionUser?.id;

  useEffect(() => {
    if (!profileMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (suppliedRecentConversations || !sessionUserId) return;

    let isMounted = true;
    const loadRecentConversations = () => {
      listConversations()
        .then((conversations) => {
          if (isMounted) {
            setFetchedRecentConversations({
              userId: sessionUserId,
              items: conversations.map(({ id, title }) => ({ id, title })),
            });
            setRecentError(null);
          }
        })
        .catch((error: unknown) => {
          console.error("Impossible de charger les conversations récentes.", error);
          if (isMounted) {
            setRecentError({
              userId: sessionUserId,
              message:
                error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
            });
          }
        });
    };
    loadRecentConversations();
    window.addEventListener(CONVERSATIONS_UPDATED_EVENT, loadRecentConversations);

    return () => {
      isMounted = false;
      window.removeEventListener(
        CONVERSATIONS_UPDATED_EVENT,
        loadRecentConversations,
      );
    };
  }, [sessionUserId, suppliedRecentConversations]);

  // Rôle actif
  const role = propRole || (canAccessAdmin(sessionUser) ? "admin" : "user");

  // Utilisateur connecté
  const currentUser = {
    name: propUser?.name || sessionUser?.name || "",
    role: propUser?.role || sessionUser?.role || "",
    initials: propUser?.initials || sessionUser?.initials || "",
  };

  const handleItemClick = (key: string) => {
    setActiveItem(key);

    if (key === "new") {
      newConversationSequence += 1;
      router.push(`/chat?new=${Date.now()}-${newConversationSequence}`);
    } else if (key === "agenda") {
      router.push("/agenda");
    } else if (key === "admin-users") {
      router.push("/admin/utilisateurs");
    } else if (key === "admin-kb") {
      router.push("/admin/base-connaissance");
    } else if (key === "admin-roles") {
      router.push("/admin/roles");
    } else if (key === "admin-params") {
      router.push("/admin/parametres-ia");
    } else if (key.startsWith("admin-")) {
      router.push(`/admin/${key.replace("admin-", "")}`);
    }

    if (onNavigate) {
      onNavigate(key);
    }

    // Fermeture du tiroir en version mobile
    if (onClose) {
      onClose();
    }
  };

  const currentFetchedRecents =
    fetchedRecentConversations &&
    fetchedRecentConversations.userId === sessionUserId
      ? fetchedRecentConversations.items
      : [];
  const allRecentConversations = sessionUser
    ? suppliedRecentConversations ?? currentFetchedRecents
    : [];
  const displayedRecents = showAllRecent ? allRecentConversations : allRecentConversations.slice(0, 4);
  const recentConversations = displayedRecents;
  const currentRecentError =
    recentError && recentError.userId === sessionUserId
      ? recentError.message
      : null;
  const recentLoading =
    Boolean(sessionUser) &&
    !suppliedRecentConversations &&
    fetchedRecentConversations?.userId !== sessionUserId &&
    !currentRecentError;

  const handleRecentClick = (title: string, id: string | number) => {
    const key = `recent-${id}`;
    setActiveItem(key);

    if (onSelectRecent) {
      onSelectRecent(title);
    } else {
      router.push(`/chat?conversation=${encodeURIComponent(String(id))}`);
    }

    // Fermeture du tiroir en version mobile
    if (onClose) {
      onClose();
    }
  };

  const handleProfileNavigation = () => {
    setProfileMenuOpen(false);
    router.push("/profil");
    onClose?.();
  };

  const handleProfileLogout = async () => {
    setProfileMenuOpen(false);
    onClose?.();
    await logout();
  };

  const handleConfirmDeleteConversation = async () => {
    if (!deleteTarget || isDeletingConversation) return;
    const numericId = Number(deleteTarget.id);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) return;

    setIsDeletingConversation(true);
    try {
      await deleteConversation(numericId);
      setFetchedRecentConversations((previous) =>
        previous
          ? {
              ...previous,
              items: previous.items.filter((item) => item.id !== numericId),
            }
          : previous,
      );
      window.dispatchEvent(new Event(CONVERSATIONS_UPDATED_EVENT));
      window.dispatchEvent(
        new CustomEvent(CONVERSATION_DELETED_EVENT, {
          detail: { id: numericId },
        }),
      );
      setDeleteTarget(null);
      setToast({
        message: TEXTS.toasts.conversationDeleted,
        variant: "success",
      });
    } catch (error) {
      setToast({
        message:
          error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        variant: "error",
      });
    } finally {
      setIsDeletingConversation(false);
    }
  };

  const navButtonClass = (key: string) => {
    const isCurrentActive =
      activeItem === key ||
      propActive === key;

    return `flex items-center gap-[12px] h-[40px] px-[10px] border-0 rounded-[9px] w-full text-left text-[15px] cursor-pointer transition-colors ${
      isCurrentActive
        ? "bg-[#E4EEFD] text-[#0F4FB8] font-semibold"
        : "bg-transparent text-[#0B1536] font-normal hover:bg-[#E4EEFD] hover:text-[#0F4FB8]"
    }`;
  };

  const sidebarContent = (
    <nav
      aria-label={TEXTS.sidebar.ariaLabel}
      className={`w-[270px] h-full box-border flex-none bg-[#F6F8FC] border-r border-[#E3E8F1] flex flex-col font-sans text-[#0B1536] ${className}`.trim()}
      style={{ fontFamily: "'Inter',system-ui,sans-serif" }}
    >
      {/* En-tête : logo + titre + éventuel bouton fermer pour mobile - FIXE EN HAUT */}
      <div className="flex items-center justify-between p-[16px_12px_12px_22px] flex-shrink-0">
        <div className="flex items-center gap-[10px]">
          <Image
            src="/logo.png"
            alt="AI-Entreprise"
            width={32}
            height={32}
            className="h-[32px] w-auto"
            style={{ width: "auto" }}
            priority
          />
          <span className="text-[16px] font-bold tracking-[-0.01em] leading-[1.15]">
            {TEXTS.app.name}
          </span>
        </div>
        {(closable || onClose) && (
          <button
            type="button"
            onClick={onClose}
            aria-label={TEXTS.common.close}
            className="md:hidden w-[36px] h-[36px] border-0 bg-transparent text-[#0B1536] flex items-center justify-center rounded-[8px] hover:bg-[#E4EEFD] cursor-pointer"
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
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>

      {/* Zone scrollable : Navigation principale + Administration + Conversations récentes */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-[12px]">

        {/* Navigation principale */}
        <div className="flex flex-col gap-[3px]">
        <button
          type="button"
          onClick={() => handleItemClick("new")}
          className={navButtonClass("new")}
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
            <path d="M12 5v14M5 12h14" />
          </svg>
          {TEXTS.sidebar.newChat}
        </button>

        <button
          type="button"
          onClick={() => handleItemClick("agenda")}
          className={navButtonClass("agenda")}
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
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M3 10h18M8 3v4M16 3v4" />
          </svg>
          {TEXTS.sidebar.agenda}
        </button>
      </div>

      {/* Liens Administration si rôle admin */}
      {role === "admin" && (
        <>
          <div className="p-[18px_22px_6px] text-[13px] text-[#566079] font-medium">
            Administration
          </div>
          <div className="flex flex-col gap-[3px] px-[12px]">
            <button
              type="button"
              onClick={() => handleItemClick("admin-inscriptions")}
              className={navButtonClass("admin-inscriptions")}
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
                <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="8.5" cy="7" r="4" />
                <line x1="20" y1="8" x2="20" y2="14" />
                <line x1="23" y1="11" x2="17" y2="11" />
              </svg>
              {TEXTS.sidebar.admin.inscriptions}
            </button>
            <button
              type="button"
              onClick={() => handleItemClick("admin-users")}
              className={navButtonClass("admin-users")}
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
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              {TEXTS.sidebar.admin.users}
            </button>
            <button
              type="button"
              onClick={() => handleItemClick("admin-roles")}
              className={navButtonClass("admin-roles")}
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
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              {TEXTS.sidebar.admin.roles}
            </button>
            <button
              type="button"
              onClick={() => handleItemClick("admin-kb")}
              className={navButtonClass("admin-kb")}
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
                <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              </svg>
              {TEXTS.sidebar.admin.kb}
            </button>
            <button
              type="button"
              onClick={() => handleItemClick("admin-reactivations")}
              className={navButtonClass("admin-reactivations")}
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
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
              {TEXTS.sidebar.admin.reactivations}
            </button>
            <button
              type="button"
              onClick={() => handleItemClick("admin-validite")}
              className={navButtonClass("admin-validite")}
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
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              {TEXTS.sidebar.admin.validity}
            </button>
            <button
              type="button"
              onClick={() => handleItemClick("admin-params")}
              className={navButtonClass("admin-params")}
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
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
              {TEXTS.sidebar.admin.aiParams}
            </button>
            <button
              type="button"
              onClick={() => handleItemClick("admin-faq")}
              className={navButtonClass("admin-faq")}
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
                <circle cx="12" cy="12" r="10" />
                <path d="M9.6 9a2.5 2.5 0 1 1 4.1 1.9c-1 .8-1.7 1.2-1.7 2.6M12 17h.01" />
              </svg>
              {TEXTS.sidebar.admin.faq}
            </button>
          </div>
        </>
      )}

      {sessionUser && (
        <>
          <div className="p-[20px_22px_6px] text-[13px] text-[#566079]">
            {TEXTS.sidebar.recent}
          </div>
          <div
            id="recent-conversations-list"
            className="flex flex-col gap-[3px] px-[12px]"
          >
            {recentLoading ? (
              <div role="status" className="px-[11px] py-[8px] text-[13px] text-[#566079]">
                {TEXTS.common.loading}
              </div>
            ) : currentRecentError ? (
              <div className="px-[11px] py-[8px] text-[13px] text-[#566079]">
                {currentRecentError}
              </div>
            ) : recentConversations.length === 0 ? (
              <div className="px-[11px] py-[8px] text-[13px] text-[#566079]">
                {TEXTS.sidebar.emptyRecentList}
              </div>
            ) : (
              recentConversations.map((item) => {
                const isRecentActive =
                  activeItem === `recent-${item.id}` ||
                  activeItem === item.title ||
                  propActive === item.title;
                const canDeleteItem =
                  !suppliedRecentConversations &&
                  Number.isSafeInteger(Number(item.id)) &&
                  Number(item.id) > 0;

                return (
                  <div
                    key={item.id}
                    className={`group flex items-center h-[40px] rounded-[9px] transition-colors ${
                      isRecentActive
                        ? "bg-[#E4EEFD] text-[#0F4FB8]"
                        : "bg-transparent text-[#0B1536] hover:bg-[#E4EEFD] hover:text-[#0F4FB8]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleRecentClick(item.title, item.id)}
                      className={`flex-1 min-w-0 h-full px-[11px] border-0 bg-transparent text-left text-[15px] cursor-pointer truncate text-inherit ${
                        isRecentActive ? "font-semibold" : "font-normal"
                      }`}
                    >
                      {item.title}
                    </button>
                    {canDeleteItem && (
                      <button
                        type="button"
                        aria-label={TEXTS.chat.deleteConversationAriaLabel(item.title)}
                        title={TEXTS.chat.deleteConversationTitle}
                        onClick={(event) => {
                          event.stopPropagation();
                          setDeleteTarget({ id: item.id, title: item.title });
                        }}
                        className={`flex-none w-[32px] h-[32px] mr-[4px] border-0 rounded-[7px] bg-transparent text-[#566079] hover:text-[#A11D1D] hover:bg-white/70 flex items-center justify-center cursor-pointer transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 ${
                          isRecentActive ? "md:opacity-100" : ""
                        }`}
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
                          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
                        </svg>
                      </button>
                    )}
                  </div>
                );
              })
            )}
            {allRecentConversations.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllRecent(!showAllRecent)}
                className="w-full text-[13px] text-[#1565E0] hover:text-[#0F4FB8] border-0 bg-transparent cursor-pointer py-[4px] px-[11px] truncate"
              >
                {showAllRecent ? TEXTS.sidebar.showLess : TEXTS.sidebar.showMore}
              </button>
            )}
          </div>
        </>
      )}

      </div> {/* Fin zone scrollable */}

      {/* Section profil - STATIQUE EN BAS */}
      <div
        ref={profileMenuRef}
        className="relative flex-shrink-0 mx-[12px] border-t border-[#E3E8F1] pt-[14px] pb-[16px]"
      >
        {profileMenuOpen && (
          <div
            role="menu"
            className="absolute bottom-[calc(100%+8px)] left-0 right-0 z-10 flex flex-col gap-[2px] rounded-[12px] border border-line-2 bg-white p-[6px] shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => setLocale(locale === "fr" ? "en" : "fr")}
              className="flex h-[40px] w-full items-center justify-between gap-[12px] rounded-[9px] border-0 bg-transparent px-[10px] text-left text-[15px] text-ink hover:bg-accent-soft hover:text-accent-dark"
            >
              <span>{TEXTS.common.language}</span>
              <span className="text-[13px] text-muted">
                {locale === "fr" ? TEXTS.common.switchToEnglish : TEXTS.common.switchToFrench}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleProfileNavigation}
              className="flex h-[40px] w-full items-center gap-[12px] rounded-[9px] border-0 bg-transparent px-[10px] text-left text-[15px] text-ink hover:bg-accent-soft hover:text-accent-dark"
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
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
              </svg>
              <span>{TEXTS.profile.title}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleProfileLogout}
              className="flex h-[40px] w-full items-center gap-[12px] rounded-[9px] border-0 bg-transparent px-[10px] text-left text-[15px] text-ink hover:bg-accent-soft hover:text-accent-dark"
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
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="m16 17 5-5-5-5M21 12H9" />
              </svg>
              <span>{TEXTS.auth.logoutButton}</span>
            </button>
          </div>
        )}
        <button
          type="button"
          aria-label={TEXTS.profile.openMenuAriaLabel}
          aria-haspopup="menu"
          aria-expanded={profileMenuOpen}
          onClick={() => setProfileMenuOpen((open) => !open)}
          className="flex w-full items-center gap-[11px] rounded-[9px] border-0 bg-transparent px-[10px] text-left hover:bg-accent-soft"
        >
          <span className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-accent-soft text-[13px] font-bold text-accent-dark">
            {currentUser.initials}
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
            <span className="truncate text-[15px] font-bold text-ink">
              {currentUser.name}
            </span>
            <span className="truncate text-[13px] text-muted">
              {translateRoleName(currentUser.role)}
            </span>
          </span>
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
            className={`flex-none text-muted transition-transform ${
              profileMenuOpen ? "rotate-180" : ""
            }`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
    </nav>
  );

  return (
    <>
      {/* 1) Version Desktop (>=768px) : affichée en permanence à gauche, largeur 270px, pleine hauteur */}
      <div className="hidden md:block w-[270px] h-screen flex-none">
        {sidebarContent}
      </div>

      {/* 2) Version Mobile (<768px) : tiroir avec overlay */}
      {isOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/40 transition-opacity"
            onClick={onClose}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-[270px] shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}

      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeletingConversation) setDeleteTarget(null);
        }}
        title={TEXTS.chat.deleteConversationConfirmTitle}
        description={
          deleteTarget
            ? TEXTS.chat.deleteConversationConfirmDescription(deleteTarget.title)
            : undefined
        }
        confirmLabel={TEXTS.common.delete}
        cancelLabel={TEXTS.common.cancel}
        onConfirm={() => void handleConfirmDeleteConversation()}
        isLoading={isDeletingConversation}
      />

      {toast && (
        <Toast
          variant={toast.variant}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}
    </>
  );
};

export default Sidebar;
