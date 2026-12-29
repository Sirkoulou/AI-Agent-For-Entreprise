export interface AgendaEvent {
  id: string;
  title: string;
  dateTime: string;
  reminderLabel: string;
}

const agendaEventsData: AgendaEvent[] = [
  {
    id: "evt-1",
    title: "Point d'intégration",
    dateTime: "Lundi 23 novembre, 09:00",
    reminderLabel: "Rappel H-1",
  },
  {
    id: "evt-2",
    title: "Revue de projet",
    dateTime: "Mardi 24 novembre, 14:00",
    reminderLabel: "Rappel H-1",
  },
];

export async function getAgendaEvents(): Promise<AgendaEvent[]> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return [...agendaEventsData];
}

export const mockAgendaEvents = agendaEventsData;
