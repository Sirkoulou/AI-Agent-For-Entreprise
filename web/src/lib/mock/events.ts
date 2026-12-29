import { notificationsData, NotificationItem } from "./notifications";
import { getUserByEmail } from "./users";
import { formatEventDate } from "../format";

export interface EventParticipant {
  id: string;
  name: string;
  role: "Organisateur" | "Participant";
  initials: string;
}

export interface PersonalReminder {
  userId: string;
  label: string;
}

export interface EventItem {
  id: string;
  title: string;
  dateLabel: string;
  date: string; // ISO
  location: string;
  organizerId: string;
  organizerName: string;
  participantIds: string[];
  participants: EventParticipant[];
  personalReminders: PersonalReminder[];
}

let eventsData: EventItem[] = [
  {
    id: "evt-1",
    title: "Point d'intégration",
    dateLabel: "Lundi 23 novembre, 09:00",
    date: "2026-11-23T09:00:00",
    location: "Salle A — Bâtiment principal",
    organizerId: "u-1",
    organizerName: "Awa Mbarga",
    participantIds: ["u-2", "u-3"],
    participants: [
      { id: "u-1", name: "Awa Mbarga", role: "Organisateur", initials: "AM" },
      { id: "u-2", name: "Karim Bello", role: "Participant", initials: "KB" },
      { id: "u-3", name: "Lea Mvondo", role: "Participant", initials: "LM" },
    ],
    personalReminders: [
      { userId: "u-1", label: "La veille à 09:00" },
    ],
  },
  {
    id: "evt-2",
    title: "Revue de projet",
    dateLabel: "Mardi 24 novembre, 14:00",
    date: "2026-11-24T14:00:00",
    location: "https://meet.ai-entreprise.tech/revue",
    organizerId: "u-1",
    organizerName: "Awa Mbarga",
    participantIds: ["u-2"],
    participants: [
      { id: "u-1", name: "Awa Mbarga", role: "Organisateur", initials: "AM" },
      { id: "u-2", name: "Karim Bello", role: "Participant", initials: "KB" },
    ],
    personalReminders: [
      { userId: "u-2", label: "La veille à 09:00" },
    ],
  },
];

let eventIdCounter = 3;

export async function getEvents(): Promise<EventItem[]> {
  await new Promise((r) => setTimeout(r, 50));
  return eventsData.map((e) => ({ ...e, participants: [...e.participants], personalReminders: [...e.personalReminders] }));
}

export async function getEventById(id: string): Promise<EventItem | undefined> {
  await new Promise((r) => setTimeout(r, 30));
  const ev = eventsData.find((e) => e.id === id);
  if (!ev) return undefined;
  return { ...ev, participants: [...ev.participants], personalReminders: [...ev.personalReminders] };
}

export async function createEvent(data: {
  title: string;
  date: string;
  dateLabel?: string;
  location: string;
  organizerId: string;
  organizerName: string;
  organizerInitials: string;
}): Promise<EventItem> {
  await new Promise((r) => setTimeout(r, 60));
  const newEvent: EventItem = {
    id: `evt-${eventIdCounter++}`,
    title: data.title,
    dateLabel: data.dateLabel || formatEventDate(data.date),
    date: data.date,
    location: data.location,
    organizerId: data.organizerId,
    organizerName: data.organizerName,
    participantIds: [],
    participants: [
      { id: data.organizerId, name: data.organizerName, role: "Organisateur", initials: data.organizerInitials },
    ],
    personalReminders: [],
  };
  eventsData.push(newEvent);
  return { ...newEvent };
}

export async function updateEvent(id: string, partial: Partial<Pick<EventItem, "title" | "date" | "dateLabel" | "location">>): Promise<EventItem> {
  await new Promise((r) => setTimeout(r, 50));
  const idx = eventsData.findIndex((e) => e.id === id);
  if (idx === -1) throw new Error("Événement introuvable.");
  const dateLabel = partial.date ? formatEventDate(partial.date) : partial.dateLabel;
  eventsData[idx] = {
    ...eventsData[idx],
    ...partial,
    ...(dateLabel ? { dateLabel } : {}),
  };
  return { ...eventsData[idx], participants: [...eventsData[idx].participants], personalReminders: [...eventsData[idx].personalReminders] };
}

export async function deleteEvent(id: string): Promise<void> {
  await new Promise((r) => setTimeout(r, 50));
  eventsData = eventsData.filter((e) => e.id !== id);
}

export async function addParticipant(
  eventId: string,
  email: string
): Promise<EventItem> {
  await new Promise((r) => setTimeout(r, 60));
  const user = await getUserByEmail(email);
  if (!user || user.status !== "active") {
    throw new Error("inactive");
  }
  const ev = eventsData.find((e) => e.id === eventId);
  if (!ev) throw new Error("Événement introuvable.");
  if (ev.participantIds.includes(user.id)) {
    return { ...ev, participants: [...ev.participants], personalReminders: [...ev.personalReminders] };
  }
  ev.participantIds.push(user.id);
  ev.participants.push({ id: user.id, name: user.name, role: "Participant", initials: user.initials });

  // Ajoute une notification
  const notif: NotificationItem = {
    id: `notif-evt-${Date.now()}`,
    title: "Ajout à un événement",
    description: `${ev.organizerName} vous a ajouté à ${ev.title}.`,
    isUnread: true,
    type: "invitation",
    actionLabel: "Voir l'événement",
  };
  notificationsData.push(notif);

  return { ...ev, participants: [...ev.participants], personalReminders: [...ev.personalReminders] };
}

export async function removeParticipant(eventId: string, userId: string): Promise<EventItem> {
  await new Promise((r) => setTimeout(r, 50));
  const ev = eventsData.find((e) => e.id === eventId);
  if (!ev) throw new Error("Événement introuvable.");
  ev.participantIds = ev.participantIds.filter((id) => id !== userId);
  ev.participants = ev.participants.filter((p) => p.id !== userId);
  return { ...ev, participants: [...ev.participants], personalReminders: [...ev.personalReminders] };
}

export async function addPersonalReminder(eventId: string, userId: string, label: string): Promise<EventItem> {
  await new Promise((r) => setTimeout(r, 40));
  const ev = eventsData.find((e) => e.id === eventId);
  if (!ev) throw new Error("Événement introuvable.");
  ev.personalReminders.push({ userId, label });
  return { ...ev, participants: [...ev.participants], personalReminders: [...ev.personalReminders] };
}

export async function removePersonalReminder(eventId: string, userId: string, reminderIdx: number): Promise<EventItem> {
  await new Promise((r) => setTimeout(r, 40));
  const ev = eventsData.find((e) => e.id === eventId);
  if (!ev) throw new Error("Événement introuvable.");
  const userReminders = ev.personalReminders.filter((r) => r.userId === userId);
  const target = userReminders[reminderIdx];
  if (target) {
    const globalIdx = ev.personalReminders.indexOf(target);
    if (globalIdx !== -1) ev.personalReminders.splice(globalIdx, 1);
  }
  return { ...ev, participants: [...ev.participants], personalReminders: [...ev.personalReminders] };
}
