import type { ApiReport } from "@/services/api";

export interface ReportSourceItem {
  label: string;
  docId?: number;
  title?: string;
}

export interface ReportView {
  id: string;
  title: string;
  subtitle: string;
  generatedFrom: string;
  version: number;
  sections: Array<{
    title: string;
    content: string;
    rows: Array<Record<string, string>>;
  }>;
  sources: string[];
  sourceItems?: ReportSourceItem[];
}

export function toReportView(report: ApiReport): ReportView {
  const sourceItems: ReportSourceItem[] = report.content.sources.map((source) => ({
    label: `${source.title}, p. ${source.page}`,
    docId: typeof source.doc_id === "number" ? source.doc_id : undefined,
    title: source.title,
  }));
  return {
    id: String(report.id),
    title: report.content.title,
    subtitle: `Version ${report.version}`,
    generatedFrom: report.content.summary,
    version: report.version,
    sections: report.content.sections.map((section) => ({
      title: section.title,
      content: section.body,
      rows: section.rows,
    })),
    sources: sourceItems.map((item) => item.label),
    sourceItems,
  };
}

export function reportText(report: ReportView): string {
  return [
    `# ${report.title}`,
    report.generatedFrom,
    ...report.sections.flatMap((section) => [
      `## ${section.title}`,
      section.content,
      ...section.rows.map((row) => Object.values(row).join(" | ")),
    ]),
    "## Sources",
    ...report.sources,
  ]
    .filter(Boolean)
    .join("\n\n");
}
