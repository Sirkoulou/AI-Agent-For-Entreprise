"""Structured report persistence, rendering, and exports."""
from __future__ import annotations

import io
import json
import re
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from html import escape
from typing import Any, Mapping, Sequence

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.config import get_settings
from app.services.roles import connection_scope, require_login


@dataclass
class ReportPreview:
    """Preview of a structured report."""
    data: list[dict]
    columns: list[str]
    total_rows: int
    page_number: int
    page_size: int


def generate_report_preview(
    user_id: int,
    report_type: str,
    filters: dict[str, Any] | None = None,
) -> ReportPreview:
    """Generate a preview of a structured report based on type and filters."""
    # This is a placeholder implementation - actual report generation
    # would query the database based on report_type and filters
    # For now, return empty preview
    return ReportPreview(
        data=[],
        columns=[],
        total_rows=0,
        page_number=1,
        page_size=50,
    )


class ReportSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=300)
    page: int = Field(ge=1)
    doc_id: int | None = None


class ReportSection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    body: str = Field(max_length=30_000)
    rows: list[dict[str, str]] = Field(default_factory=list)


class ReportPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=300)
    summary: str = Field(default="", max_length=10_000)
    sections: list[ReportSection] = Field(min_length=1, max_length=100)
    sources: list[ReportSource] = Field(default_factory=list, max_length=100)


class ReportError(ValueError):
    """Raised when a report is missing, invalid, or inaccessible."""


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _owned_report(
    conn: sqlite3.Connection,
    user_id: int,
    report_id: int,
) -> sqlite3.Row:
    row = conn.execute(
        """
        SELECT r.*,c.user_id
        FROM reports r JOIN conversations c ON c.id=r.conversation_id
        WHERE r.id=? AND c.user_id=?
        """,
        (report_id, user_id),
    ).fetchone()
    if row is None:
        raise ReportError("Report not found.")
    return row


def _owned_conversation(
    conn: sqlite3.Connection,
    user_id: int,
    conversation_id: int,
) -> sqlite3.Row:
    row = conn.execute(
        "SELECT * FROM conversations WHERE id=? AND user_id=?",
        (conversation_id, user_id),
    ).fetchone()
    if row is None:
        raise ReportError("Conversation not found.")
    return row


def validate_report_plan(value: ReportPlan | Mapping[str, Any]) -> ReportPlan:
    try:
        return value if isinstance(value, ReportPlan) else ReportPlan.model_validate(value)
    except ValidationError as exc:
        raise ReportError("The report plan is invalid.") from exc


def report_plan_from_answer(
    title: str,
    answer: str,
    sources: Sequence[Mapping[str, Any]] = (),
) -> ReportPlan:
    clean_title = title.strip()[:300] or "Rapport"
    text = answer.strip()
    headings: list[tuple[str, list[str]]] = []
    current_title = "Synthèse"
    current_lines: list[str] = []
    for line in text.splitlines():
        match = re.match(r"^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$", line)
        if match:
            headings.append((current_title, current_lines))
            current_title = match.group(1).strip()[:200] or "Section"
            current_lines = []
        else:
            current_lines.append(line)
    headings.append((current_title, current_lines))
    sections = [
        ReportSection(title=heading, body="\n".join(lines).strip())
        for heading, lines in headings
        if "\n".join(lines).strip()
    ]
    if not sections:
        sections = [ReportSection(title="Synthèse", body=text or clean_title)]
    source_items = [
        ReportSource(
            title=str(source.get("title", "")).strip(),
            page=int(source.get("page", 1)),
            doc_id=int(source["doc_id"]) if source.get("doc_id") is not None else None,
        )
        for source in sources
        if str(source.get("title", "")).strip()
    ]
    summary = next(
        (line.strip() for line in text.splitlines() if line.strip() and not line.startswith("#")),
        "",
    )
    return validate_report_plan(
        {
            "title": clean_title,
            "summary": summary[:10_000],
            "sections": [section.model_dump() for section in sections],
            "sources": [source.model_dump() for source in source_items],
        }
    )


def create_report(
    user_id: int,
    conversation_id: int,
    plan: ReportPlan | Mapping[str, Any],
    *,
    message_id: int | None = None,
    message_content: str | None = None,
    question: str | None = None,
) -> dict[str, Any]:
    structured = validate_report_plan(plan)
    now = _now()
    content_json = structured.model_dump_json()
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        conversation = _owned_conversation(conn, user_id, conversation_id)
        if conversation["is_read_only"] or conversation["is_archived"]:
            raise ReportError("This conversation is read-only.")
        if question is not None:
            clean_question = question.strip()
            if not clean_question:
                raise ReportError("A report modification cannot be empty.")
            conn.execute(
                """
                INSERT INTO messages(conversation_id,author,kind,content,created_at)
                VALUES (?,'user','text',?,?)
                """,
                (conversation_id, clean_question, now),
            )
        if message_id is None:
            message_cursor = conn.execute(
                """
                INSERT INTO messages(conversation_id,author,kind,content,created_at)
                VALUES (?,'assistant','report',?,?)
                """,
                (conversation_id, message_content or structured.summary or structured.title, now),
            )
            if message_cursor.lastrowid is None:
                raise RuntimeError("SQLite did not return a message id.")
            message_id = int(message_cursor.lastrowid)
        else:
            message = conn.execute(
                "SELECT id FROM messages WHERE id=? AND conversation_id=? AND author='assistant'",
                (message_id, conversation_id),
            ).fetchone()
            if message is None:
                raise ReportError("The report message does not belong to this conversation.")
            conn.execute("UPDATE messages SET kind='report' WHERE id=?", (message_id,))

        version = int(
            conn.execute(
                "SELECT COALESCE(MAX(version),0)+1 AS version FROM reports WHERE conversation_id=?",
                (conversation_id,),
            ).fetchone()["version"]
        )
        cursor = conn.execute(
            """
            INSERT INTO reports(conversation_id,message_id,title,version,content_json,created_at)
            VALUES (?,?,?,?,?,?)
            """,
            (conversation_id, message_id, structured.title, version, content_json, now),
        )
        if cursor.lastrowid is None:
            raise RuntimeError("SQLite did not return a report id.")
        report_id = int(cursor.lastrowid)
        conn.execute(
            "UPDATE conversations SET updated_at=? WHERE id=?",
            (now, conversation_id),
        )
        return {
            "id": report_id,
            "conversation_id": conversation_id,
            "message_id": message_id,
            "title": structured.title,
            "version": version,
            "content": structured.model_dump(mode="json"),
            "created_at": now,
        }


def create_report_from_message(
    user_id: int,
    conversation_id: int,
    message_id: int,
    title: str,
    answer: str,
    sources: Sequence[Mapping[str, Any]] = (),
) -> dict[str, Any]:
    plan = report_plan_from_answer(title, answer, sources)
    return create_report(
        user_id,
        conversation_id,
        plan,
        message_id=message_id,
    )


def list_reports(user_id: int, conversation_id: int) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        _owned_conversation(conn, user_id, conversation_id)
        rows = conn.execute(
            """
            SELECT id,conversation_id,message_id,title,version,content_json,created_at
            FROM reports WHERE conversation_id=? ORDER BY version,id
            """,
            (conversation_id,),
        ).fetchall()
        return [
            {
                **{key: row[key] for key in ("id", "conversation_id", "message_id", "title", "version", "created_at")},
                "content": ReportPlan.model_validate_json(row["content_json"]).model_dump(mode="json"),
            }
            for row in rows
        ]


def automatic_preview_report_id(
    messages: Sequence[Mapping[str, Any]],
    reports: Sequence[Mapping[str, Any]],
    closed_report_id: int | None = None,
) -> int | None:
    if not messages:
        return None
    latest = messages[-1]
    if latest.get("author") != "assistant" or latest.get("kind") != "report":
        return None
    report = next(
        (
            item
            for item in reports
            if item.get("message_id") is not None
            and int(item["message_id"]) == int(latest["id"])
        ),
        None,
    )
    if report is None or int(report["id"]) == closed_report_id:
        return None
    return int(report["id"])


def get_report(user_id: int, report_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        row = _owned_report(conn, user_id, report_id)
        return {
            **{
                key: row[key]
                for key in ("id", "conversation_id", "message_id", "title", "version", "created_at")
            },
            "content": ReportPlan.model_validate_json(row["content_json"]).model_dump(mode="json"),
        }


def render_report_markdown(report: Mapping[str, Any]) -> str:
    plan = validate_report_plan(report.get("content", {}))
    lines = [f"# {plan.title}", ""]
    if plan.summary:
        lines.extend((plan.summary, ""))
    for section in plan.sections:
        lines.extend((f"## {section.title}", ""))
        if section.body:
            lines.extend((section.body, ""))
        if section.rows:
            headers = list(section.rows[0])
            lines.append("| " + " | ".join(headers) + " |")
            lines.append("| " + " | ".join("---" for _ in headers) + " |")
            for row in section.rows:
                lines.append("| " + " | ".join(row.get(key, "") for key in headers) + " |")
            lines.append("")
    if plan.sources:
        lines.extend(("## Sources", ""))
        lines.extend(f"- {source.title}, p. {source.page}" for source in plan.sources)
    return "\n".join(lines).strip()


def render_report_html(report: Mapping[str, Any]) -> str:
    plan = validate_report_plan(report.get("content", {}))
    parts = ['<article class="report-document">', f"<h2>{escape(plan.title)}</h2>"]
    if plan.summary:
        parts.append(f'<p class="report-summary">{escape(plan.summary)}</p>')
    for section in plan.sections:
        parts.append(f"<h3>{escape(section.title)}</h3>")
        for paragraph in filter(None, (part.strip() for part in section.body.split("\n\n"))):
            parts.append(f"<p>{escape(paragraph).replace(chr(10), '<br>')}</p>")
        if section.rows:
            headers = list(section.rows[0])
            parts.append("<table><thead><tr>")
            parts.extend(f"<th>{escape(header)}</th>" for header in headers)
            parts.append("</tr></thead><tbody>")
            for row in section.rows:
                parts.append("<tr>")
                parts.extend(f"<td>{escape(row.get(header, ''))}</td>" for header in headers)
                parts.append("</tr>")
            parts.append("</tbody></table>")
    if plan.sources:
        parts.append("<h3>Sources</h3>")
        parts.extend(
            f'<p class="report-source">{escape(source.title)}, p. {source.page}</p>'
            for source in plan.sources
        )
    parts.append("</article>")
    return "".join(parts)


def _filename(title: str, extension: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", title.strip()).strip("_")[:80] or "rapport"
    return f"{stem}.{extension}"


def _report_pdf(plan: ReportPlan) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_LEFT
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        Paragraph,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    output = io.BytesIO()
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="ReportTitle", parent=styles["Title"], alignment=TA_LEFT))
    document = SimpleDocTemplate(
        output,
        pagesize=A4,
        rightMargin=20 * mm,
        leftMargin=20 * mm,
        topMargin=20 * mm,
        bottomMargin=20 * mm,
        title=plan.title,
    )
    story: list[Any] = [Paragraph(escape(plan.title), styles["ReportTitle"]), Spacer(1, 8)]
    if plan.summary:
        story.extend((Paragraph(escape(plan.summary).replace("\n", "<br/>"), styles["BodyText"]), Spacer(1, 10)))
    for section in plan.sections:
        story.append(Paragraph(escape(section.title), styles["Heading2"]))
        if section.body:
            story.append(
                Paragraph(
                    escape(section.body).replace("\n", "<br/>"),
                    styles["BodyText"],
                )
            )
            story.append(Spacer(1, 8))
        if section.rows:
            headers = list(section.rows[0])
            data = [[Paragraph(escape(header), styles["BodyText"]) for header in headers]]
            data.extend(
                [[Paragraph(escape(row.get(header, "")), styles["BodyText"]) for header in headers]
                 for row in section.rows]
            )
            table = Table(data, repeatRows=1, hAlign="LEFT")
            table.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f3f5f9")),
                        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#dde3ee")),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("LEFTPADDING", (0, 0), (-1, -1), 6),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.extend((table, Spacer(1, 10)))
    if plan.sources:
        story.append(Paragraph("Sources", styles["Heading2"]))
        story.extend(
            Paragraph(f"{escape(source.title)}, p. {source.page}", styles["BodyText"])
            for source in plan.sources
        )
    document.build(story)
    return output.getvalue()


def _report_excel(plan: ReportPlan) -> bytes:
    from copy import copy as py_copy

    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Rapport"
    sheet.append([plan.title])
    sheet["A1"].font = Font(bold=True, size=16, color="0B1536")
    if plan.summary:
        sheet.append([plan.summary])
        sheet["A2"].alignment = Alignment(wrap_text=True, vertical="top")
        sheet.append([])
    for section in plan.sections:
        sheet.append([section.title])
        title_cell = sheet.cell(sheet.max_row, 1)
        title_cell.font = Font(bold=True, color="0F4FB8")
        if section.body:
            sheet.append([section.body])
            sheet.cell(sheet.max_row, 1).alignment = Alignment(wrap_text=True, vertical="top")
        if section.rows:
            headers = list(section.rows[0])
            sheet.append(headers)
            header_row = sheet.max_row
            for cell in sheet[header_row]:
                cell.font = Font(bold=True)
                cell.fill = PatternFill("solid", fgColor="F3F5F9")
            for row in section.rows:
                sheet.append([row.get(header, "") for header in headers])
        sheet.append([])
    if plan.sources:
        sheet.append(["Sources"])
        sheet.cell(sheet.max_row, 1).font = Font(bold=True, color="0F4FB8")
        for source in plan.sources:
            sheet.append([source.title, f"p. {source.page}"])
    for column in sheet.columns:
        width = min(max((len(str(cell.value or "")) for cell in column), default=0) + 2, 60)
        sheet.column_dimensions[column[0].column_letter].width = max(width, 14)

    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()


def export_report(
    user_id: int,
    report_id: int,
    file_format: str,
) -> tuple[str, str, bytes]:
    report = get_report(user_id, report_id)
    plan = validate_report_plan(report["content"])
    fmt = file_format.strip().lower()
    if fmt == "pdf":
        return _filename(plan.title, "pdf"), "application/pdf", _report_pdf(plan)
    if fmt in {"excel", "xlsx"}:
        return (
            _filename(plan.title, "xlsx"),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            _report_excel(plan),
        )
    raise ValueError("Choose PDF or Excel.")


def report_page_count(user_id: int, report_id: int) -> int:
    from pypdf import PdfReader

    _name, _mime, content = export_report(user_id, report_id, "pdf")
    return len(PdfReader(io.BytesIO(content)).pages)


def revise_report(
    user_id: int,
    report_id: int,
    instruction: str,
    *,
    client: Any | None = None,
) -> dict[str, Any]:
    clean_instruction = instruction.strip()
    if not clean_instruction:
        raise ValueError("A report modification cannot be empty.")
    current = get_report(user_id, report_id)
    settings = get_settings()
    with connection_scope() as conn:
        model = conn.execute("SELECT * FROM llm_config WHERE id=1").fetchone()
        if model is None:
            raise RuntimeError("The language model configuration is not initialized.")
        model_config = dict(model)
        require_login(user_id, conn=conn)
        conversation = _owned_conversation(conn, user_id, int(current["conversation_id"]))
        if conversation["is_read_only"] or conversation["is_archived"]:
            raise ReportError("This conversation is read-only.")
    if client is None:
        import ollama

        client = ollama.Client(host=settings.ollama_host, timeout=settings.ollama_request_timeout_s)
    try:
        response = client.chat(
            model=str(model_config["model_name"]),
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Modifiez le rapport selon la demande, sans inventer de faits ni supprimer les sources. "
                        "Répondez avec un JSON conforme au schéma fourni."
                    ),
                },
                {
                    "role": "user",
                    "content": (
                        f"Rapport actuel :\n{json.dumps(current['content'], ensure_ascii=False)}"
                        f"\n\nDemande : {clean_instruction}"
                    ),
                },
            ],
            format=ReportPlan.model_json_schema(),
            options={
                "temperature": float(model_config["temperature"]),
                "top_p": float(model_config["top_p"]),
                "repeat_penalty": float(model_config["repeat_penalty"]),
                "num_predict": int(model_config["max_tokens"]),
            },
            stream=False,
        )
    except (TimeoutError, httpx.TimeoutException) as exc:
        raise ReportError("La modification du rapport a expiré. Réessayez.") from exc
    except (ConnectionError, httpx.NetworkError) as exc:
        raise ReportError("Le modèle est temporairement indisponible. Réessayez.") from exc
    except Exception as exc:
        if type(exc).__module__.startswith("ollama"):
            raise ReportError("La modification du rapport a échoué. Réessayez.") from exc
        raise
    message = response.get("message", {}) if isinstance(response, Mapping) else {}
    if not isinstance(response, Mapping):
        message = getattr(response, "message", None)
    content = (
        message.get("content", "")
        if isinstance(message, Mapping)
        else getattr(message, "content", "")
    )
    try:
        plan = ReportPlan.model_validate_json(str(content))
    except ValidationError as exc:
        raise ReportError("The language model returned an invalid report.") from exc
    return create_report(
        user_id,
        int(current["conversation_id"]),
        plan,
        message_content=plan.summary,
        question=clean_instruction,
    )


def is_report_request(question: str, *, has_previous_report: bool = False) -> bool:
    normalized = question.casefold()
    report_terms = ("rapport", "compte rendu", "synthèse")
    if any(term in normalized for term in report_terms):
        return True
    revision_terms = (
        "ajoute",
        "ajouter",
        "modifie",
        "modifier",
        "mets à jour",
        "inclue",
        "intègre",
        "retire",
        "supprime",
        "complète",
        "développe",
        "section",
    )
    return has_previous_report and any(term in normalized for term in revision_terms)
