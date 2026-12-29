export interface DocumentItem {
  id: string;
  title: string;
  type: "PDF" | "DOCX" | "TXT";
  status: "Indexé" | "Indexation en cours";
  statusType: "indexed" | "indexing";
}

export interface FolderItem {
  id: string;
  title: string;
  documentsCount: number;
  documents: DocumentItem[];
}

let foldersData: FolderItem[] = [
  {
    id: "f-1",
    title: "Présentation de l'entreprise",
    documentsCount: 3,
    documents: [
      { id: "d-1", title: "Histoire et valeurs", type: "PDF", status: "Indexé", statusType: "indexed" },
      { id: "d-2", title: "Guide d'organisation interne", type: "PDF", status: "Indexé", statusType: "indexed" },
      { id: "d-3", title: "Manuel d'accueil", type: "DOCX", status: "Indexation en cours", statusType: "indexing" },
    ],
  },
  {
    id: "f-2",
    title: "Procédures",
    documentsCount: 2,
    documents: [
      { id: "d-4", title: "Guide des procédures", type: "PDF", status: "Indexé", statusType: "indexed" },
      { id: "d-5", title: "Sécurité et accès", type: "PDF", status: "Indexé", statusType: "indexed" },
    ],
  },
  {
    id: "f-3",
    title: "Catalogue des prestations",
    documentsCount: 1,
    documents: [
      { id: "d-6", title: "Prestations AI-Entreprise", type: "PDF", status: "Indexé", statusType: "indexed" },
    ],
  },
];

export async function getFolders(): Promise<FolderItem[]> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return foldersData.map((f) => ({ ...f, documents: [...f.documents] }));
}

export async function createFolder(title: string): Promise<FolderItem> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const newFolder: FolderItem = { id: `f-${Date.now()}`, title, documentsCount: 0, documents: [] };
  foldersData = [...foldersData, newFolder];
  return { ...newFolder };
}

export async function deleteFolder(folderId: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  foldersData = foldersData.filter((f) => f.id !== folderId);
}

export async function addDocument(
  folderId: string,
  doc: Omit<DocumentItem, "id">
): Promise<DocumentItem> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const newDoc: DocumentItem = { ...doc, id: `d-${Date.now()}` };
  foldersData = foldersData.map((f) =>
    f.id === folderId
      ? { ...f, documents: [...f.documents, newDoc], documentsCount: f.documents.length + 1 }
      : f
  );
  return newDoc;
}

export async function removeDocument(folderId: string, docId: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  foldersData = foldersData.map((f) =>
    f.id === folderId
      ? {
          ...f,
          documents: f.documents.filter((d) => d.id !== docId),
          documentsCount: f.documents.filter((d) => d.id !== docId).length,
        }
      : f
  );
}

export const mockFolders = foldersData;
