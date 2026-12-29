export interface ReportSection {
  title: string;
  content: string;
}

export interface ReportRoleRow {
  pole: string;
  role: string;
  responsable?: string;
}

export interface ReportItem {
  id: string;
  title: string;
  subtitle: string;
  generatedFrom: string;
  version: number;
  totalPages: number;
  currentPage: number;
  sections: ReportSection[];
  rolesTable: ReportRoleRow[];
  sources: string[];
}

const mockReportData: ReportItem = {
  id: "rep-1",
  title: "Rapport : organisation d'AI-Entreprise",
  subtitle: "Brouillon, 2 pages",
  generatedFrom: "Généré à partir du guide d'organisation interne",
  version: 1,
  totalPages: 2,
  currentPage: 1,
  sections: [
    {
      title: "1. Présentation générale",
      content:
        "AI-Entreprise est un acteur spécialisé dans l'ingénierie logicielle et les services numériques. Le présent document détaille la structure organisationnelle en pôles de compétences et décrit la répartition des responsabilités.",
    },
    {
      title: "2. Pôles et rôles",
      content:
        "L'entreprise est organisée en pôles opérationnels travaillant en synergie pour assurer la delivery des projets et la maintenance des infrastructures.",
    },
  ],
  rolesTable: [
    {
      pole: "[Pôle 1] Pôle Technique",
      role: "Conception, développement et maintenance des plateformes",
      responsable: "Awa Mbarga",
    },
    {
      pole: "[Pôle 2] Pôle Commercial",
      role: "Développement des affaires, relations clients et partenariats",
      responsable: "Karim Bello",
    },
    {
      pole: "[Pôle 3] Pôle Exploitation & Support",
      role: "Support utilisateur, supervision et conformité",
      responsable: "Fatou Ndiaye",
    },
  ],
  sources: [
    "Guide d'organisation interne, p. 4",
    "Manuel d'accueil, p. 12",
  ],
};

const reportsMap = new Map<string, ReportItem>();
reportsMap.set(mockReportData.id, mockReportData);

export async function getReportById(id: string): Promise<ReportItem> {
  await new Promise((resolve) => setTimeout(resolve, 40));
  const report = reportsMap.get(id);
  if (report) {
    return JSON.parse(JSON.stringify(report));
  }
  return JSON.parse(JSON.stringify(mockReportData));
}

export async function createReport(title?: string): Promise<ReportItem> {
  await new Promise((resolve) => setTimeout(resolve, 80));
  const newReport: ReportItem = {
    ...JSON.parse(JSON.stringify(mockReportData)),
    id: `rep-${Date.now()}`,
    title: title || "Rapport : organisation d'AI-Entreprise",
  };
  reportsMap.set(newReport.id, newReport);
  return newReport;
}

export async function modifyReport(
  id: string,
  modificationText: string
): Promise<ReportItem> {
  // The mock always appends the same example section regardless of the prompt.
  void modificationText;
  await new Promise((resolve) => setTimeout(resolve, 80));
  const existing = await getReportById(id);
  const updatedReport: ReportItem = {
    ...existing,
    id: `rep-${Date.now()}`,
    version: existing.version + 1,
    sections: [
      ...existing.sections,
      {
        title: `${existing.sections.length + 1}. Outils et équipements`,
        content:
          "Les équipes utilisent la suite AI-Entreprise Workspace, les outils de développement internes ainsi que les référentiels sécurisés.",
      },
    ],
  };
  reportsMap.set(updatedReport.id, updatedReport);
  return updatedReport;
}
