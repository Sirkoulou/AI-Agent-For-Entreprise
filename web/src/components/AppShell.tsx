"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { Toast } from "@/components/ui";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { useSession } from "@/lib/session";
import {
  getNotificationConfig,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/services/api";

type NotificationView = {
  id: number;
  title: string;
  description: string;
  isUnread: boolean;
  type: string;
  target: string | null;
  eventStartsAt: string | null;
  actionLabel?: string;
};

const notificationFallbackTargets: Record<string, string> = {
  invitation: "/agenda",
  reminder: "/agenda",
  expiry: "/profil",
  registration: "/admin/inscriptions",
  reactivation: "/admin/reactivations",
  indexing: "/admin/base-connaissance",
};

function getNotificationTarget(type: string, target: string | null): string {
  if (target?.startsWith("/") && !target.startsWith("//")) {
    if (target === "/admin/unanswered") return "/admin/faq";
    if (target === "/admin/agenda") return "/agenda";
    const eventId = target.startsWith("/agenda?")
      ? new URLSearchParams(target.split("?")[1] ?? "").get("event_id")
      : null;
    if (eventId && /^\d+$/.test(eventId)) return `/agenda/${eventId}`;
    return target;
  }
  return notificationFallbackTargets[type] ?? "/chat";
}

function isTargetValid(target: string): boolean {
  const validPrefixes = [
    "/chat",
    "/profil",
    "/agenda",
    "/admin",
  ];
  return validPrefixes.some((prefix) => target.startsWith(prefix));
}

export function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  // 1. Tous les hooks déclarés impérativement au début du composant
  const pathname = usePathname();
  const router = useRouter();
  useLocale();
  const { user, isLoading: isSessionLoading } = useSession();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [notificationToast, setNotificationToast] = useState<string | null>(null);
  const notifPanelRef = useRef<HTMLDivElement>(null);
  const notifButtonRef = useRef<HTMLButtonElement>(null);
  const notificationSnapshotRef = useRef<Map<number, boolean>>(new Map());
  const notificationUnreadRef = useRef<Map<number, boolean>>(new Map());
  const reminderToastTimersRef = useRef<Map<number, number>>(new Map());
  const toastRepeatMinutesRef = useRef(5);
  const sessionUserId = user?.id;

  const stopReminderToast = useCallback((notificationId: number) => {
    const timerId = reminderToastTimersRef.current.get(notificationId);
    if (timerId !== undefined) {
      window.clearInterval(timerId);
      reminderToastTimersRef.current.delete(notificationId);
    }
  }, []);

  const scheduleReminderToast = useCallback(
    (notification: NotificationView) => {
      if (
        notification.type !== "reminder" ||
        !notification.isUnread ||
        !notification.eventStartsAt ||
        reminderToastTimersRef.current.has(notification.id)
      ) {
        return;
      }
      const eventTimestamp = Date.parse(notification.eventStartsAt);
      const repeatMinutes = toastRepeatMinutesRef.current;
      if (!Number.isFinite(eventTimestamp) || repeatMinutes <= 0) return;
      const lastHourTimestamp = eventTimestamp - 60 * 60_000;

      const timerId = window.setInterval(() => {
        if (
          Date.now() >= eventTimestamp ||
          !notificationUnreadRef.current.get(notification.id)
        ) {
          stopReminderToast(notification.id);
          return;
        }
        if (Date.now() < lastHourTimestamp) return;
        setNotificationToast(
          notification.description
            ? `${notification.title} — ${notification.description}`
            : notification.title,
        );
      }, repeatMinutes * 60_000);
      reminderToastTimersRef.current.set(notification.id, timerId);
    },
    [stopReminderToast],
  );

  const fetchNotifications = useCallback(async () => {
    const { notifications: data } = await listNotifications();
    return data.map((item) => {
      let actionLabel: string;
      switch (item.type) {
        case "registration":
          actionLabel = TEXTS.common.viewInscriptions;
          break;
        case "reactivation":
          actionLabel = TEXTS.common.viewReactivation;
          break;
        case "indexing":
          actionLabel = TEXTS.common.viewKnowledge;
          break;
        case "expiry":
          actionLabel = TEXTS.common.viewProfile;
          break;
        default:
          actionLabel = TEXTS.common.viewEvent;
      }
      return {
        id: item.id,
        title: item.title,
        description: item.body ?? "",
        isUnread: !item.is_read,
        type: item.type,
        target: getNotificationTarget(item.type, item.target),
        eventStartsAt: item.event_starts_at,
        actionLabel,
      };
    });
  }, []);

  const loadNotifications = useCallback(async (showToast = false) => {
    try {
      const nextNotifications = await fetchNotifications();
      if (showToast && notificationSnapshotRef.current.size > 0) {
        const newUnread = nextNotifications.filter(
          (notification) =>
            notification.isUnread &&
            !notificationSnapshotRef.current.has(notification.id),
        );
        if (newUnread.length === 1) {
          const notification = newUnread[0];
          setNotificationToast(
            notification.description
              ? `${notification.title} — ${notification.description}`
              : notification.title,
          );
        } else if (newUnread.length > 1) {
          setNotificationToast(`${newUnread.length} nouvelles notifications.`);
        }
      }
      const unreadById = new Map(
        nextNotifications.map((notification) => [
          notification.id,
          notification.isUnread,
        ]),
      );
      notificationUnreadRef.current = unreadById;
      for (const notificationId of reminderToastTimersRef.current.keys()) {
        if (!unreadById.get(notificationId)) {
          stopReminderToast(notificationId);
        }
      }
      nextNotifications.forEach(scheduleReminderToast);
      notificationSnapshotRef.current = new Map(
        nextNotifications.map((notification) => [notification.id, notification.isUnread]),
      );
      setNotifications(nextNotifications);
      setNotificationError(null);
    } catch (error) {
      setNotificationError(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    }
  }, [fetchNotifications, scheduleReminderToast, stopReminderToast]);

  useEffect(() => {
    if (isSessionLoading || !sessionUserId) return;
    notificationSnapshotRef.current = new Map();
    const initializeNotifications = async () => {
      try {
        const config = await getNotificationConfig();
        if (Number.isFinite(config.toast_repeat_minutes) && config.toast_repeat_minutes > 0) {
          toastRepeatMinutesRef.current = config.toast_repeat_minutes;
        }
      } catch {
        // Keep the five-minute local default if the optional configuration call fails.
      }
      await loadNotifications(false);
    };
    void initializeNotifications();
    const intervalId = window.setInterval(() => {
      void loadNotifications(true);
    }, 30_000);
    const reminderToastTimers = reminderToastTimersRef.current;
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void loadNotifications(true);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      for (const notificationId of reminderToastTimers.keys()) {
        stopReminderToast(notificationId);
      }
      notificationUnreadRef.current.clear();
    };
  }, [isSessionLoading, loadNotifications, sessionUserId, stopReminderToast]);

  // Fermeture du panneau de notifications au clic extérieur ou touche Échap
  useEffect(() => {
    if (!notificationsOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNotificationsOpen(false);
      }
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (
        notifPanelRef.current &&
        !notifPanelRef.current.contains(e.target as Node) &&
        notifButtonRef.current &&
        !notifButtonRef.current.contains(e.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [notificationsOpen]);

  // Actions de notifications
  const handleMarkAllAsRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isUnread: false })));
      for (const notificationId of reminderToastTimersRef.current.keys()) {
        stopReminderToast(notificationId);
      }
      notificationUnreadRef.current.forEach((_isUnread, notificationId) => {
        notificationUnreadRef.current.set(notificationId, false);
      });
      setNotificationError(null);
    } catch (error) {
      setNotificationError(
        error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
      );
    }
  };

  const handleNotificationClick = async (notification: NotificationView) => {
    let readFailed = false;
    if (notification.isUnread) {
      try {
        await markNotificationRead(notification.id);
        setNotifications((previous) =>
          previous.map((item) =>
            item.id === notification.id ? { ...item, isUnread: false } : item,
          ),
        );
        notificationUnreadRef.current.set(notification.id, false);
        stopReminderToast(notification.id);
        setNotificationError(null);
      } catch (error) {
        readFailed = true;
        setNotificationError(
          error instanceof Error ? error.message : TEXTS.toasts.operationFailed,
        );
      }
    }
    if (!readFailed) setNotificationsOpen(false);

    // Check if target is valid before navigating
    const target = notification.target ?? "/chat";
    if (isTargetValid(target)) {
      router.push(target);
    } else {
      // Target is stale (e.g., deleted event or expired reactivation)
      setNotificationError(TEXTS.notifications.staleTarget);
    }
    if (!readFailed) setNotificationError(null);
  };

  const unreadCount = notifications.filter((n) => n.isUnread).length;

  const adminPages = [
    {
      path: "/admin/inscriptions",
      activeItem: "admin-inscriptions",
      title: TEXTS.admin.inscriptionsTitle,
    },
    {
      path: "/admin/utilisateurs",
      activeItem: "admin-users",
      title: TEXTS.admin.usersTitle,
    },
    {
      path: "/admin/roles",
      activeItem: "admin-roles",
      title: TEXTS.admin.rolesTitle,
    },
    {
      path: "/admin/base-connaissance",
      activeItem: "admin-kb",
      title: TEXTS.admin.kbTitle,
    },
    {
      path: "/admin/reactivations",
      activeItem: "admin-reactivations",
      title: TEXTS.admin.reactivationsTitle,
    },
    {
      path: "/admin/validite",
      activeItem: "admin-validite",
      title: TEXTS.admin.validityTitle,
    },
    {
      path: "/admin/parametres-ia",
      activeItem: "admin-params",
      title: TEXTS.admin.aiParamsTitle,
    },
    {
      path: "/admin/faq",
      activeItem: "admin-faq",
      title: TEXTS.admin.faqTitle,
    },
  ];
  const currentAdminPage = adminPages.find(
    ({ path }) => pathname === path || pathname.startsWith(`${path}/`)
  );
  const activeItem =
    currentAdminPage?.activeItem ??
    (pathname.startsWith("/profil")
      ? "profile"
      : pathname.startsWith("/agenda")
        ? "agenda"
        : "new");
  const headerTitle =
    currentAdminPage?.title ??
    (pathname.startsWith("/profil")
      ? TEXTS.profile.title
      : pathname.startsWith("/agenda")
        ? TEXTS.agenda.title
        : TEXTS.app.headerTitle);

  // 2. Rendu conditionnel placé STRICTEMENT après l'ensemble des hooks
  if (isSessionLoading || !user) {
    return (
      <div
        role="status"
        className="flex h-screen w-full items-center justify-center bg-white font-sans text-[15px] text-[#566079]"
      >
        {TEXTS.common.loading}
      </div>
    );
  }

  if (pathname.startsWith("/rapport")) {
    return <>{children}</>;
  }

  return (
    <div className="flex h-screen w-full min-w-0 bg-white font-sans text-[#0B1536] overflow-hidden">
      {notificationToast && (
        <Toast
          variant="info"
          message={notificationToast}
          onClose={() => setNotificationToast(null)}
        />
      )}
      {/* 
        1) Desktop (>=768px) : Sidebar permanente à gauche, largeur 270px, pleine hauteur
        2) Mobile (<768px) : Sidebar en tiroir avec overlay
      */}
      <Sidebar
        active={activeItem}
        isOpen={sidebarOpen}
        closable={true}
        onClose={() => setSidebarOpen(false)}
      />

      {/* Contenu principal occupant tout le reste */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-white relative">
        {/* En-tête partagé pour toutes les pages connectées */}
        <header className="h-[58px] flex-none box-border border-b border-[#E3E8F1] flex items-center justify-between px-[14px] md:px-[26px]">
          <div className="flex min-w-0 flex-1 items-center gap-[10px]">
            {/* Bouton burger pour ouvrir le menu sur mobile (<768px) */}
            <button
              type="button"
              aria-label={TEXTS.common.openMenu}
              onClick={() => setSidebarOpen(true)}
              className="md:hidden w-[40px] h-[40px] flex-none border-0 bg-transparent text-[#0B1536] flex items-center justify-center cursor-pointer rounded-[8px] hover:bg-[#F3F5F9]"
            >
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>

            <span className="min-w-0 truncate text-[16px] font-semibold text-[#0B1536]">
              {headerTitle}
            </span>
          </div>

          {/* Cloche de notifications */}
          <div className="relative">
            <button
              ref={notifButtonRef}
              type="button"
              aria-label={
                unreadCount > 0
                  ? `Notifications, ${unreadCount} non lues`
                  : "Notifications"
              }
              aria-expanded={notificationsOpen}
              onClick={() => {
                const opening = !notificationsOpen;
                setNotificationsOpen(opening);
                if (opening) void loadNotifications();
              }}
              className={`relative w-[38px] h-[38px] flex-none border-0 flex items-center justify-center cursor-pointer transition-colors ${
                notificationsOpen
                  ? "rounded-[10px] bg-[#E4EEFD] text-[#1565E0]"
                  : "rounded-full bg-transparent text-[#0B1536] hover:bg-[#F3F5F9]"
              }`}
            >
              <svg
                aria-hidden="true"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
                <path d="M10 21a2 2 0 0 0 4 0" />
              </svg>

              {/* Pastille bleue qui disparaît quand tout est lu */}
              {unreadCount > 0 && (
                <span className="absolute -top-[3px] -right-[5px] min-w-[18px] h-[18px] px-[4px] box-border rounded-full bg-[#1565E0] text-white text-[10px] leading-[18px] text-center font-bold border-2 border-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>

            {/* Panneau de notifications */}
            {notificationsOpen && (
              <section
                ref={notifPanelRef}
                aria-label={TEXTS.common.notifications}
                className="absolute top-[48px] right-0 w-[395px] max-w-[calc(100vw-28px)] box-border bg-white border border-[#DDE3EE] rounded-[16px] shadow-[0_12px_32px_rgba(11,21,54,.14)] overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-100"
              >
                {/* En-tête du panneau avec bouton "Tout marquer comme lu" */}
                <div className="flex items-center justify-between p-[14px_16px_10px_18px]">
                  <h2 className="m-0 text-[15px] font-semibold text-[#0B1536]">
                    {TEXTS.common.notifications}
                  </h2>
                  <button
                    type="button"
                    onClick={handleMarkAllAsRead}
                    className="h-[32px] px-[13px] border border-[#1565E0] rounded-[999px] bg-white text-[#1565E0] text-[13px] font-medium whitespace-nowrap cursor-pointer hover:bg-[#E4EEFD] transition-colors"
                  >
                    {TEXTS.common.markAllRead}
                  </button>
                </div>

                {/* Liste des notifications - scrollable container */}
                <div className="overflow-y-auto max-h-[400px]">
                  {notifications.map((notif) => {
                    const isGlobalReminder =
                      notif.type === "reminder" &&
                      notif.description.includes("Rappel global");
                    const isUnread = notif.isUnread;

                    return (
                      <button
                        type="button"
                        key={notif.id}
                        aria-label={`${notif.title}. ${isUnread ? TEXTS.common.notificationUnread : TEXTS.common.notificationRead}. ${notif.actionLabel}`}
                        onClick={() => void handleNotificationClick(notif)}
                        className={`w-full text-left p-[12px_18px_14px] border-t border-[#E8ECF3] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1565E0] relative ${
                          isUnread || isGlobalReminder
                            ? "bg-[#D6E8FD] hover:bg-[#C5DBFC] before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[4px] before:bg-[#1565E0]"
                            : "bg-white hover:bg-[#F3F5F9]"
                        }`}
                      >
                        <div className="flex gap-[10px] items-start">
                          <svg
                            aria-hidden="true"
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={
                              isGlobalReminder || isUnread
                                ? "#1565E0"
                                : "#566079"
                            }
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="mt-[3px] flex-none"
                          >
                            <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
                            <path d="M10 21a2 2 0 0 0 4 0" />
                          </svg>

                          <div className="leading-[1.45] flex-1 min-w-0">
                            <div className={`text-[14.5px] ${isUnread ? "font-bold" : "font-medium"} text-[#0B1536]`}>
                              {notif.title}
                            </div>
                            <div className="text-[14.5px] text-[#566079]">
                              {notif.description}
                            </div>
                          </div>
                          <span
                            className={`flex-none rounded-full border px-[8px] py-[2px] text-[11px] ${
                              isUnread
                                ? "border-[#1565E0] bg-[#D6E8FD] text-[#1565E0]"
                                : "border-[#DDE3EE] bg-[#F3F5F9] text-[#566079]"
                            }`}
                          >
                            {isUnread
                              ? TEXTS.common.notificationUnread
                              : TEXTS.common.notificationRead}
                          </span>
                        </div>

                        {notif.actionLabel && (
                          <span
                            aria-hidden="true"
                            className="flex w-full h-[38px] mt-[10px] items-center justify-center rounded-[999px] bg-[#1565E0] text-white text-[14.5px] font-medium"
                          >
                            {notif.actionLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {notificationError && (
                    <p role="alert" className="m-0 border-t border-[#E3E8F1] p-3 text-[13px] text-[#B42318]">
                      {notificationError}
                    </p>
                  )}
                </div>
              </section>
            )}
          </div>
        </header>

        {/* Contenu spécifique de la page (Chat, Agenda, etc.) */}
        <div className="flex-1 min-w-0 flex flex-col h-[calc(100vh-58px)] overflow-x-hidden overflow-y-hidden">
          {children}
        </div>
      </div>
    </div>
  );
}

export default AppShell;
