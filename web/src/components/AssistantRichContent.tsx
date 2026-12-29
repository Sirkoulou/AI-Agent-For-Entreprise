"use client";

import React from "react";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";

type Block =
  | { kind: "paragraph"; lines: string[] }
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "code"; language: string; code: string }
  | { kind: "diagram"; code: string }
  | { kind: "chart"; code: string };

interface ChartDataset {
  label: string;
  data: number[];
}

interface ChartSpec {
  type: "bar" | "line" | "pie";
  title?: string;
  labels: string[];
  datasets: ChartDataset[];
  unit?: string;
}

interface DiagramNode {
  id: string;
  label: string;
  shape: "rect" | "round" | "diamond";
}

interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
}

interface FlowDiagram {
  direction: "TD" | "LR";
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

interface SequenceMessage {
  from: string;
  to: string;
  text: string;
}

interface SequenceDiagram {
  participants: string[];
  messages: SequenceMessage[];
}

interface ClassDefinition {
  name: string;
  members: string[];
}

interface ClassRelation {
  from: string;
  to: string;
  kind: string;
  label?: string;
}

interface ClassDiagram {
  classes: ClassDefinition[];
  relations: ClassRelation[];
}

const chartColors = [
  "var(--color-primary)",
  "var(--color-success-ink)",
  "var(--color-primary-ink)",
  "var(--color-warning-ink)",
  "var(--color-error-ink)",
  "var(--color-muted)",
];

function normalizeMarkdown(value: string): string {
  return value
    .replace(/\\([|*_`~])/g, "$1")
    .replace(/\\\r?\n/g, "\n")
    .replace(/\r\n/g, "\n");
}

function splitTableCells(line: string): string[] {
  let value = line.trim();
  if (value.startsWith("|")) value = value.slice(1);
  if (value.endsWith("|")) value = value.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  let escaped = false;
  for (const character of value) {
    if (character === "\\" && !escaped) {
      escaped = true;
      current += character;
      continue;
    }
    if (character === "|" && !escaped) {
      cells.push(current.trim());
      current = "";
    } else {
      current += character;
    }
    escaped = false;
  }
  cells.push(current.trim());
  return cells.map((cell) => cell.replace(/\\\|/g, "|"));
}

function isTableSeparator(line: string | undefined): boolean {
  if (!line || !line.includes("|")) return false;
  return splitTableCells(line).length > 0 &&
    splitTableCells(line).every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  if (!line.trim()) return true;
  if (/^#{1,3}\s+/.test(line) || /^```/.test(line) || /^>\s?/.test(line)) return true;
  if (/^(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) return true;
  return Boolean(lines[index + 1] && line.includes("|") && isTableSeparator(lines[index + 1]));
}

function parseBlocks(markdown: string): Block[] {
  const lines = normalizeMarkdown(markdown).split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = line.match(/^```\s*([\w-]*)\s*$/);
    if (fence) {
      const language = fence[1].toLowerCase();
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index] ?? "")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) index += 1;
      if (language === "mermaid") blocks.push({ kind: "diagram", code: codeLines.join("\n") });
      else if (language === "chart" || language === "graph-json" || language === "json") {
        blocks.push({ kind: "chart", code: codeLines.join("\n") });
      } else {
        blocks.push({ kind: "code", language, code: codeLines.join("\n") });
      }
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push({ kind: "heading", level: heading[1].length as 1 | 2 | 3, text: heading[2].trim() });
      index += 1;
      continue;
    }

    if (line.includes("|") && isTableSeparator(lines[index + 1])) {
      const headers = splitTableCells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && (lines[index] ?? "").includes("|") && (lines[index] ?? "").trim()) {
        rows.push(splitTableCells(lines[index] ?? ""));
        index += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    if (/^(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) {
      const ordered = /^\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (index < lines.length) {
        const match = (lines[index] ?? "").match(ordered ? /^\d+[.)]\s+(.+)$/ : /^[-*+]\s+(.+)$/);
        if (!match) break;
        items.push(match[1]);
        index += 1;
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index] ?? "")) {
        quoteLines.push((lines[index] ?? "").replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ kind: "quote", lines: quoteLines });
      continue;
    }

    const paragraphLines = [line];
    index += 1;
    while (index < lines.length && !isBlockStart(lines, index)) {
      paragraphLines.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push({ kind: "paragraph", lines: paragraphLines });
  }
  return blocks;
}

function renderInline(value: string, keyPrefix: string): React.ReactNode[] {
  const tokenPattern = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*|_[^_]+_)/g;
  const parts = value.split(tokenPattern).filter((part) => part !== "");
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (link) {
      return <a key={key} href={link[2]} target="_blank" rel="noreferrer">{renderInline(link[1], key)}</a>;
    }
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) {
      return <strong key={key}>{renderInline(part.slice(2, -2), key)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) {
      return <em key={key}>{renderInline(part.slice(1, -1), key)}</em>;
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

function renderTextLines(lines: string[], keyPrefix: string): React.ReactNode[] {
  return lines.flatMap((line, index) => [
    ...(index > 0 ? [<br key={`${keyPrefix}-break-${index}`} />] : []),
    ...renderInline(line, `${keyPrefix}-${index}`),
  ]);
}

function wrapLabel(value: string, maxLength = 22): string[] {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (current && `${current} ${word}`.length > maxLength) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 4);
}

function parseFlowDiagram(code: string): FlowDiagram | null {
  const lines = code.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("%%"));
  const header = lines.shift()?.match(/^(?:flowchart|graph)\s+(TD|LR)\b/i);
  if (!header) return null;
  const direction = header[1].toUpperCase() as "TD" | "LR";
  const nodes = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];
  const readNode = (raw: string): string => {
    const value = raw.trim();
    const match = value.match(/^([\w-]+)(?:\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})?$/);
    if (!match) return value;
    const id = match[1];
    const label = match[2] ?? match[3] ?? match[4] ?? id;
    const shape = match[4] ? "diamond" : match[3] ? "round" : "rect";
    if (!nodes.has(id)) nodes.set(id, { id, label, shape });
    else if (match[2] || match[3] || match[4]) nodes.set(id, { id, label, shape });
    return id;
  };

  for (const line of lines) {
    if (/^(?:subgraph|end|classDef|class|style)\b/i.test(line)) continue;
    const edge = line.match(/^(.+?)\s+(?:-->|---|-.->|==>)\s*(?:\|([^|]+)\|\s*)?(.+)$/);
    if (edge) {
      const from = readNode(edge[1]);
      const to = readNode(edge[3]);
      if (from && to) edges.push({ from, to, label: edge[2]?.trim() });
    } else {
      readNode(line);
    }
  }
  if (!nodes.size || !edges.length) return null;
  return { direction, nodes: [...nodes.values()], edges };
}

function FlowDiagramView({ diagram }: { diagram: FlowDiagram }) {
  const markerId = React.useId().replace(/:/g, "");
  const levels = new Map<string, number>(diagram.nodes.map((node) => [node.id, 0]));
  for (let pass = 0; pass < diagram.nodes.length; pass += 1) {
    for (const edge of diagram.edges) {
      levels.set(edge.to, Math.max(levels.get(edge.to) ?? 0, (levels.get(edge.from) ?? 0) + 1));
    }
  }
  const grouped = new Map<number, DiagramNode[]>();
  for (const node of diagram.nodes) {
    const level = levels.get(node.id) ?? 0;
    grouped.set(level, [...(grouped.get(level) ?? []), node]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (const [level, group] of grouped) {
    group.forEach((node, index) => {
      positions.set(node.id, diagram.direction === "LR"
        ? { x: 110 + level * 220, y: 55 + index * 100 }
        : { x: 105 + index * 220, y: 55 + level * 100 });
    });
  }
  const width = diagram.direction === "LR" ? Math.max(440, grouped.size * 220 + 90) : Math.max(440, Math.max(...[...grouped.values()].map((group) => group.length)) * 220 + 40);
  const height = diagram.direction === "LR" ? Math.max(180, Math.max(...[...grouped.values()].map((group) => group.length)) * 100 + 70) : Math.max(180, grouped.size * 100 + 70);

  return (
    <svg className="assistant-diagram-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={TEXTS.chat.diagramGeneratedAriaLabel}>
      <defs>
        <marker id={markerId} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0 0L8 4L0 8Z" fill="var(--color-primary)" />
        </marker>
      </defs>
      {diagram.edges.map((edge, index) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) return null;
        const x1 = from.x + 85;
        const y1 = from.y + 28;
        const x2 = to.x + 85;
        const y2 = to.y + 28;
        return (
          <g key={`edge-${index}`}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="assistant-diagram-edge" markerEnd={`url(#${markerId})`} />
            {edge.label && <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} className="assistant-diagram-label" textAnchor="middle">{edge.label}</text>}
          </g>
        );
      })}
      {diagram.nodes.map((node) => {
        const position = positions.get(node.id);
        if (!position) return null;
        const lines = wrapLabel(node.label);
        return (
          <g key={node.id}>
            {node.shape === "diamond" ? (
              <path d={`M${position.x + 85} ${position.y} L${position.x + 170} ${position.y + 28} L${position.x + 85} ${position.y + 56} L${position.x} ${position.y + 28} Z`} className="assistant-diagram-node assistant-diagram-diamond" />
            ) : (
              <rect x={position.x} y={position.y} width="170" height="56" rx={node.shape === "round" ? "28" : "10"} className="assistant-diagram-node" />
            )}
            {lines.map((line, index) => (
              <text key={`${node.id}-${index}`} x={position.x + 85} y={position.y + 24 + index * 14} className="assistant-diagram-text" textAnchor="middle">{line}</text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function parseSequenceDiagram(code: string): SequenceDiagram | null {
  const participants: string[] = [];
  const messages: SequenceMessage[] = [];
  for (const rawLine of code.split("\n")) {
    const line = rawLine.trim();
    if (!line || /^sequenceDiagram$/i.test(line)) continue;
    const participant = line.match(/^(?:participant|actor)\s+(.+)$/i);
    if (participant) {
      const name = participant[1].trim();
      if (!participants.includes(name)) participants.push(name);
      continue;
    }
    const message = line.match(/^([\w -]+?)\s*(?:-+>>?|<<-+|-->)\s*([\w -]+?)\s*:\s*(.+)$/);
    if (message) {
      const from = message[1].trim();
      const to = message[2].trim();
      if (!participants.includes(from)) participants.push(from);
      if (!participants.includes(to)) participants.push(to);
      messages.push({ from, to, text: message[3].trim() });
    }
  }
  return participants.length >= 2 && messages.length ? { participants, messages } : null;
}

function parseClassDiagram(code: string): ClassDiagram | null {
  const lines = code.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("%%"));
  if (!/^classDiagram$/i.test(lines.shift() ?? "")) return null;

  const classes = new Map<string, ClassDefinition>();
  const relations: ClassRelation[] = [];
  let current: ClassDefinition | null = null;
  const ensureClass = (name: string) => {
    if (!classes.has(name)) classes.set(name, { name, members: [] });
    return classes.get(name)!;
  };

  for (const line of lines) {
    const declaration = line.match(/^class\s+([\w-]+)(?:\s*<<[^>]+>>)?\s*(\{)?$/i);
    if (declaration) {
      current = ensureClass(declaration[1]);
      if (!declaration[2]) current = null;
      continue;
    }
    if (line === "}") {
      current = null;
      continue;
    }
    if (current) {
      current.members.push(line);
      continue;
    }
    const relation = line.match(/^([\w-]+)\s+(<\|--|<\|\.\.|\*--|o--|-->|\.\.>|\.\.|--)\s+([\w-]+)(?:\s*:\s*(.+))?$/);
    if (relation) {
      ensureClass(relation[1]);
      ensureClass(relation[3]);
      relations.push({ from: relation[1], to: relation[3], kind: relation[2], label: relation[4]?.trim() });
    }
  }
  return classes.size ? { classes: [...classes.values()], relations } : null;
}

function ClassDiagramView({ diagram }: { diagram: ClassDiagram }) {
  const markerId = React.useId().replace(/:/g, "");
  const columns = Math.min(3, Math.max(1, diagram.classes.length));
  const boxWidth = 210;
  const boxHeight = 132;
  const gapX = 30;
  const gapY = 54;
  const positions = new Map<string, { x: number; y: number }>();
  diagram.classes.forEach((item, index) => {
    positions.set(item.name, {
      x: 30 + (index % columns) * (boxWidth + gapX),
      y: 28 + Math.floor(index / columns) * (boxHeight + gapY),
    });
  });
  const rows = Math.ceil(diagram.classes.length / columns);
  const width = columns * boxWidth + (columns - 1) * gapX + 60;
  const height = rows * boxHeight + (rows - 1) * gapY + 56;

  return (
    <svg className="assistant-diagram-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={TEXTS.chat.classDiagramGeneratedAriaLabel}>
      <defs>
        <marker id={markerId} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0 0L8 4L0 8Z" fill="var(--color-primary)" />
        </marker>
      </defs>
      {diagram.relations.map((relation, index) => {
        const from = positions.get(relation.from);
        const to = positions.get(relation.to);
        if (!from || !to) return null;
        const x1 = from.x + boxWidth / 2;
        const y1 = from.y + boxHeight / 2;
        const x2 = to.x + boxWidth / 2;
        const y2 = to.y + boxHeight / 2;
        return (
          <g key={`class-relation-${index}`}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="assistant-class-relation" markerEnd={`url(#${markerId})`} />
            {relation.label && <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 7} className="assistant-diagram-label" textAnchor="middle">{relation.label}</text>}
          </g>
        );
      })}
      {diagram.classes.map((item) => {
        const position = positions.get(item.name)!;
        const memberLines = item.members.slice(0, 5);
        return (
          <g key={item.name}>
            <rect x={position.x} y={position.y} width={boxWidth} height={boxHeight} rx="10" className="assistant-diagram-node" />
            <rect x={position.x} y={position.y} width={boxWidth} height="32" rx="10" className="assistant-class-header" />
            <rect x={position.x} y={position.y + 22} width={boxWidth} height="10" className="assistant-class-header" />
            <text x={position.x + boxWidth / 2} y={position.y + 21} className="assistant-diagram-text" textAnchor="middle">{item.name}</text>
            {memberLines.map((member, index) => (
              <text key={`${item.name}-${index}`} x={position.x + 12} y={position.y + 52 + index * 15} className="assistant-class-member">{wrapLabel(member, 28)[0]}</text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function SequenceDiagramView({ diagram }: { diagram: SequenceDiagram }) {
  const markerId = React.useId().replace(/:/g, "");
  const width = Math.max(520, diagram.participants.length * 170 + 40);
  const height = Math.max(180, diagram.messages.length * 70 + 100);
  const xFor = (participant: string) => 100 + diagram.participants.indexOf(participant) * 170;
  return (
    <svg className="assistant-diagram-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={TEXTS.chat.sequenceDiagramGeneratedAriaLabel}>
      <defs>
        <marker id={markerId} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0 0L8 4L0 8Z" fill="var(--color-primary)" />
        </marker>
      </defs>
      {diagram.participants.map((participant, index) => {
        const x = 100 + index * 170;
        return (
          <g key={participant}>
            <rect x={x - 62} y="18" width="124" height="34" rx="10" className="assistant-diagram-node" />
            <text x={x} y="40" className="assistant-diagram-text" textAnchor="middle">{participant}</text>
            <line x1={x} y1="52" x2={x} y2={height - 18} className="assistant-sequence-line" />
          </g>
        );
      })}
      {diagram.messages.map((message, index) => {
        const x1 = xFor(message.from);
        const x2 = xFor(message.to);
        const y = 88 + index * 70;
        return (
          <g key={`${message.from}-${message.to}-${index}`}>
            <line x1={x1} y1={y} x2={x2} y2={y} className="assistant-diagram-edge" markerEnd={`url(#${markerId})`} />
            <text x={(x1 + x2) / 2} y={y - 8} className="assistant-diagram-label" textAnchor="middle">{message.text}</text>
          </g>
        );
      })}
    </svg>
  );
}

function DiagramBlock({ code }: { code: string }) {
  const classDiagram = parseClassDiagram(code);
  const flow = parseFlowDiagram(code);
  const sequence = parseSequenceDiagram(code);
  if (!classDiagram && !flow && !sequence) return <CodeBlock language="mermaid" code={code} />;
  return (
    <figure className="assistant-visual assistant-diagram">
      {classDiagram ? <ClassDiagramView diagram={classDiagram} /> : flow ? <FlowDiagramView diagram={flow} /> : <SequenceDiagramView diagram={sequence!} />}
      <figcaption className="sr-only">{TEXTS.chat.diagramCaption}</figcaption>
    </figure>
  );
}

function normalizeChart(value: unknown): ChartSpec | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const type = source.type;
  if (type !== "bar" && type !== "line" && type !== "pie") return null;
  const labels = Array.isArray(source.labels) ? source.labels.map(String).slice(0, 24) : [];
  const rawDatasets = Array.isArray(source.datasets) ? source.datasets : [];
  const datasets = rawDatasets.slice(0, 6).flatMap((dataset) => {
    if (!dataset || typeof dataset !== "object") return [];
    const item = dataset as Record<string, unknown>;
    const data = Array.isArray(item.data) ? item.data.map(Number).slice(0, labels.length) : [];
    if (!data.length || data.some((number) => !Number.isFinite(number))) return [];
    return [{ label: String(item.label ?? TEXTS.chat.seriesLabel), data }];
  });
  if (!labels.length || !datasets.length) return null;
  return {
    type,
    title: typeof source.title === "string" ? source.title : undefined,
    labels,
    datasets,
    unit: typeof source.unit === "string" ? source.unit : undefined,
  };
}

function chartMax(spec: ChartSpec): number {
  return Math.max(1, ...spec.datasets.flatMap((dataset) => dataset.data.map((value) => Math.max(0, value))));
}

function ChartBlock({ code }: { code: string }) {
  let spec: ChartSpec | null = null;
  try {
    spec = normalizeChart(JSON.parse(code));
  } catch {
    spec = null;
  }
  if (!spec) return <CodeBlock language="chart" code={code} />;

  const width = 720;
  const height = 330;
  const plot = { left: 58, top: 28, width: 620, height: 220 };
  const max = chartMax(spec);
  const xStep = plot.width / Math.max(1, spec.labels.length);
  const valueY = (value: number) => plot.top + plot.height - (Math.max(0, value) / max) * plot.height;
  const labelX = (index: number) => plot.left + xStep * index + xStep / 2;

  return (
    <figure className="assistant-visual assistant-chart">
      {spec.title && <figcaption className="assistant-visual-title">{spec.title}</figcaption>}
      <svg className="assistant-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={spec.title || TEXTS.chat.chartGeneratedAriaLabel}>
        {spec.type !== "pie" && [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = plot.top + plot.height - ratio * plot.height;
          const value = Math.round(max * ratio * 100) / 100;
          return (
            <g key={ratio}>
              <line x1={plot.left} y1={y} x2={plot.left + plot.width} y2={y} className="assistant-chart-grid" />
              <text x={plot.left - 10} y={y + 4} className="assistant-chart-axis-label" textAnchor="end">{value}{spec?.unit ? ` ${spec.unit}` : ""}</text>
            </g>
          );
        })}
        {spec.type !== "pie" && (
          <>
            <line x1={plot.left} y1={plot.top} x2={plot.left} y2={plot.top + plot.height} className="assistant-chart-axis" />
            <line x1={plot.left} y1={plot.top + plot.height} x2={plot.left + plot.width} y2={plot.top + plot.height} className="assistant-chart-axis" />
            {spec.labels.map((label, index) => (
              <text key={label + index} x={labelX(index)} y={plot.top + plot.height + 26} className="assistant-chart-axis-label" textAnchor="middle">{wrapLabel(label, 14).slice(0, 2).map((line, lineIndex) => <tspan key={line} x={labelX(index)} dy={lineIndex === 0 ? 0 : 14}>{line}</tspan>)}</text>
            ))}
          </>
        )}
        {spec.type === "bar" && spec.datasets.map((dataset, datasetIndex) => dataset.data.map((value, index) => {
          const groupWidth = xStep * 0.72;
          const barWidth = Math.max(8, groupWidth / spec!.datasets.length - 4);
          const x = plot.left + xStep * index + (xStep - groupWidth) / 2 + datasetIndex * (barWidth + 4);
          const y = valueY(value);
          return <rect key={`${dataset.label}-${index}`} x={x} y={y} width={barWidth} height={plot.top + plot.height - y} fill={chartColors[datasetIndex % chartColors.length]} rx="3" />;
        }))}
        {spec.type === "line" && spec.datasets.map((dataset, datasetIndex) => {
          const points = dataset.data.map((value, index) => `${labelX(index)},${valueY(value)}`).join(" ");
          return (
            <g key={dataset.label}>
              <polyline points={points} fill="none" stroke={chartColors[datasetIndex % chartColors.length]} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {dataset.data.map((value, index) => <circle key={index} cx={labelX(index)} cy={valueY(value)} r="4" fill="var(--color-surface)" stroke={chartColors[datasetIndex % chartColors.length]} strokeWidth="2" />)}
            </g>
          );
        })}
        {spec.type === "pie" && (() => {
          const data = spec!.datasets[0].data.map((value) => Math.max(0, value));
          const total = Math.max(1, data.reduce((sum, value) => sum + value, 0));
          const radius = 82;
          const circumference = 2 * Math.PI * radius;
          let offset = 0;
          return (
            <g transform="translate(240 155) rotate(-90)">
              <circle r={radius} fill="none" stroke="var(--color-separator)" strokeWidth="54" />
              {data.map((value, index) => {
                const length = (value / total) * circumference;
                const circle = <circle key={spec!.labels[index] + index} r={radius} fill="none" stroke={chartColors[index % chartColors.length]} strokeWidth="54" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} />;
                offset += length;
                return circle;
              })}
            </g>
          );
        })()}
      </svg>
      <div className="assistant-chart-legend" aria-label={TEXTS.chat.chartLegendAriaLabel}>
        {(spec.type === "pie" ? spec.labels.map((label, index) => ({ label, color: chartColors[index % chartColors.length] })) : spec.datasets.map((dataset, index) => ({ label: dataset.label, color: chartColors[index % chartColors.length] }))).map((item) => (
          <span key={item.label} className="assistant-chart-legend-item"><i style={{ backgroundColor: item.color }} />{item.label}</span>
        ))}
      </div>
      <figcaption className="sr-only">{TEXTS.chat.chartCategoriesAriaLabel(spec.labels.join(", "))}</figcaption>
    </figure>
  );
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  return (
    <pre className="assistant-code-block" data-language={language || undefined}>
      <code>{code}</code>
    </pre>
  );
}

function BlockView({ block, index }: { block: Block; index: number }) {
  switch (block.kind) {
    case "heading": {
      const Heading = `h${block.level}` as React.ElementType;
      return <Heading key={index}>{renderInline(block.text, `heading-${index}`)}</Heading>;
    }
    case "paragraph":
      return <p key={index}>{renderTextLines(block.lines, `paragraph-${index}`)}</p>;
    case "list": {
      const List = block.ordered ? "ol" : "ul";
      return <List key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item, `list-${index}-${itemIndex}`)}</li>)}</List>;
    }
    case "quote":
      return <blockquote key={index}>{renderTextLines(block.lines, `quote-${index}`)}</blockquote>;
    case "table":
      return (
        <div key={index} className="assistant-table-shell" role="region" aria-label={TEXTS.chat.tableAnswerAriaLabel} tabIndex={0}>
          <table className="assistant-table">
            <thead><tr>{block.headers.map((header, headerIndex) => <th key={headerIndex}>{renderInline(header, `header-${index}-${headerIndex}`)}</th>)}</tr></thead>
            <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{block.headers.map((_, columnIndex) => <td key={columnIndex}>{renderInline(row[columnIndex] ?? "", `cell-${index}-${rowIndex}-${columnIndex}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    case "diagram":
      return <DiagramBlock key={index} code={block.code} />;
    case "chart":
      return <ChartBlock key={index} code={block.code} />;
    case "code":
      return <CodeBlock key={index} language={block.language} code={block.code} />;
  }
}

export default function AssistantRichContent({ content, streaming = false }: { content: string; streaming?: boolean }) {
  useLocale();
  if (streaming) return <span>{content}</span>;
  return <div className="assistant-rich-content">{parseBlocks(content).map((block, index) => <BlockView key={index} block={block} index={index} />)}</div>;
}
