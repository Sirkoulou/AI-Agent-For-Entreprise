import { TEXTS } from "@/lib/texts";

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  isUnread?: boolean;
  type: "global_reminder" | "personal_reminder" | "invitation";
  actionLabel?: string;
}

export const notificationsData: NotificationItem[] = [
  {
    id: "notif-1",
    title: TEXTS.agenda.reminderTitle,
    description: TEXTS.agenda.reminderDetail,
    isUnread: true,
    type: "global_reminder",
    actionLabel: TEXTS.common.viewEvent,
  },
  {
    id: "notif-2",
    title: TEXTS.agenda.personalReminderTitle,
    description: TEXTS.agenda.personalReminderDetail,
    isUnread: true,
    type: "personal_reminder",
  },
  {
    id: "notif-3",
    title: TEXTS.agenda.eventAddedTitle,
    description: TEXTS.agenda.eventAddedDetail,
    isUnread: true,
    type: "invitation",
  },
];

export async function getNotifications(): Promise<NotificationItem[]> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return notificationsData.map((n) => ({ ...n }));
}

export async function markAllNotificationsAsRead(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  notificationsData.forEach((n) => {
    n.isUnread = false;
  });
}

export const mockNotifications = notificationsData;
