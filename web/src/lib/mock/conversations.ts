export interface ConversationSummary {
  id: string;
  title: string;
}

const recentConversationsData: ConversationSummary[] = [
  { id: "c-1", title: "Histoire et valeurs" },
  { id: "c-2", title: "Règles de sécurité" },
  { id: "c-3", title: "Outils des équipes" },
  { id: "c-4", title: "Catalogue des prestations" },
];

let faqQuestionsData: string[] = [
  "Quelle est l'histoire de cette entreprise ?",
  "Quels sont ses différents départements ?",
  "Quels services propose-t-elle ?",
  "Comment fonctionne son département informatique ?",
  "Quelles sont les procédures à respecter ?",
  "Quels outils sont utilisés par les collaborateurs ?",
];

export async function getRecentConversations(): Promise<ConversationSummary[]> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  return [...recentConversationsData];
}

export async function getFaqQuestions(): Promise<string[]> {
  await new Promise((resolve) => setTimeout(resolve, 30));
  return [...faqQuestionsData];
}

export async function saveFaqQuestions(questions: string[]): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  faqQuestionsData = [...questions];
}

export const mockRecentConversations = recentConversationsData;
export const mockFaqQuestions = faqQuestionsData;
