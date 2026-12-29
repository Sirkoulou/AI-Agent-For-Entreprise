"""Private file imports, analysis, and authorized original downloads."""
from __future__ import annotations

import io
import json
import csv
import re
import sqlite3
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.rag.context import context_state
from app.rag.generation import generate_answer
from app.rag.ingestion import PageText, chunk_pages, extract_pages
from app.services.chat import create_conversation, resolve_answer_sources
from app.services.roles import connection_scope, require_login


ALLOWED_EXTENSIONS = {"pdf", "docx", "txt", "xls", "xlsx", "csv"}


class UploadValidationError(ValueError):
    """Raised when an uploaded file has an unsupported type or size."""


class PrivateFileError(ValueError):
    """Raised when a private file is missing or its contents cannot be analyzed."""


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _column_name(index: int) -> str:
    name = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        name = chr(65 + remainder) + name
    return name


def _format_cell(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return str(value.isoformat())
    return str(value).replace("\n", " ").strip()


def _table_page(page: int, title: str, rows: list[list[str]]) -> PageText | None:
    lines = [f"Feuille : {title}"]
    for row_number, values in enumerate(rows, start=1):
        cells = [
            f"{_column_name(column)}{row_number}={value}"
            for column, value in enumerate(values, start=1)
            if value
        ]
        if cells:
            lines.append("Ligne " + str(row_number) + " : " + " | ".join(cells))
    if len(lines) == 1:
        return None
    return PageText(page, "\n".join(lines))


def _spreadsheet_pages(data: bytes, suffix: str) -> list[PageText]:
    if suffix == "csv":
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252")
        try:
            dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t|")
        except csv.Error:
            dialect = csv.excel
        rows = [list(row) for row in csv.reader(io.StringIO(text), dialect)]
        page = _table_page(1, "CSV", rows)
        return [page] if page else []

    if suffix == "xlsx":
        import openpyxl

        try:
            values_book = openpyxl.load_workbook(
                io.BytesIO(data),
                read_only=True,
                data_only=True,
            )
            formulas_book = openpyxl.load_workbook(
                io.BytesIO(data),
                read_only=True,
                data_only=False,
            )
        except (OSError, ValueError, zipfile.BadZipFile) as exc:
            raise UploadValidationError("Le fichier XLSX est invalide.") from exc
        pages: list[PageText] = []
        try:
            for page_number, values_sheet in enumerate(values_book.worksheets, start=1):
                formula_sheet = formulas_book[values_sheet.title]
                rows: list[list[str]] = []
                for value_row, formula_row in zip(
                    values_sheet.iter_rows(),
                    formula_sheet.iter_rows(),
                ):
                    row_values: list[str] = []
                    for value_cell, formula_cell in zip(value_row, formula_row):
                        value = value_cell.value
                        if formula_cell.data_type == "f" and value is None:
                            value = "[résultat calculé non enregistré]"
                        row_values.append(_format_cell(value))
                    rows.append(row_values)
                page = _table_page(page_number, values_sheet.title, rows)
                if page:
                    pages.append(page)
        finally:
            values_book.close()
            formulas_book.close()
        return pages

    import xlrd

    try:
        workbook = xlrd.open_workbook(file_contents=data, on_demand=True)
    except (OSError, ValueError, xlrd.XLRDError) as exc:
        raise UploadValidationError("Le fichier XLS est invalide.") from exc
    pages = []
    try:
        for page_number, sheet in enumerate(workbook.sheets(), start=1):
            rows = [
                [_format_cell(value) for value in sheet.row_values(row_index)]
                for row_index in range(sheet.nrows)
            ]
            page = _table_page(page_number, sheet.name, rows)
            if page:
                pages.append(page)
    finally:
        workbook.release_resources()
    return pages


def _validate_upload(name: str, data: bytes) -> str:
    suffix = Path(name).suffix.lower().lstrip(".")
    if suffix not in ALLOWED_EXTENSIONS:
        raise UploadValidationError(
            "Format non pris en charge. Choisissez un fichier PDF, DOCX, TXT, XLS, XLSX ou CSV."
        )
    max_bytes = get_settings().max_upload_mb * 1024 * 1024
    if not data:
        raise UploadValidationError("Le fichier est vide.")
    if len(data) > max_bytes:
        raise UploadValidationError(
            f"Le fichier dépasse la taille maximale de {get_settings().max_upload_mb} Mo."
        )
    if suffix == "pdf" and not data.startswith(b"%PDF-"):
        raise UploadValidationError("Le fichier PDF est invalide.")
    if suffix == "pdf":
        from pypdf import PdfReader
        from pypdf.errors import EmptyFileError, PdfReadError

        try:
            if not PdfReader(io.BytesIO(data), strict=True).pages:
                raise UploadValidationError("Le fichier PDF ne contient aucune page.")
        except (EmptyFileError, PdfReadError, OSError) as exc:
            raise UploadValidationError("Le fichier PDF est invalide.") from exc
    if suffix == "docx":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                required = {"[Content_Types].xml", "word/document.xml"}
                if not required.issubset(archive.namelist()):
                    raise UploadValidationError("Le fichier DOCX est invalide.")
        except zipfile.BadZipFile as exc:
            raise UploadValidationError("Le fichier DOCX est invalide.") from exc
        from docx import Document
        from docx.opc.exceptions import PackageNotFoundError

        try:
            Document(io.BytesIO(data))
        except (PackageNotFoundError, zipfile.BadZipFile) as exc:
            raise UploadValidationError("Le fichier DOCX est invalide.") from exc
    if suffix == "txt":
        try:
            data.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise UploadValidationError("Le fichier TXT doit être encodé en UTF-8.") from exc
    if suffix in {"xls", "xlsx", "csv"} and not _spreadsheet_pages(data, suffix):
        raise UploadValidationError("Le tableau ne contient aucune cellule exploitable.")
    return suffix


def _safe_original_name(name: str) -> str:
    original = Path(name.replace("\\", "/")).name
    clean = re.sub(r"[\x00-\x1f\x7f]", "", original).strip()
    if clean in {"", ".", ".."}:
        raise UploadValidationError("Le nom du fichier est invalide.")
    return clean[:240]


def _file_path(user_id: int, stored_path: str) -> Path:
    root = (Path(get_settings().data_dir) / "uploads" / str(user_id)).resolve()
    candidate = (Path(get_settings().data_dir) / stored_path).resolve()
    if not candidate.is_relative_to(root):
        raise PermissionError("Private file path is outside the user's upload directory.")
    return candidate


def store_private_file(
    user_id: int,
    name: str,
    data: bytes,
    *,
    conversation_id: int | None = None,
) -> dict[str, Any]:
    require_login(user_id)
    suffix = _validate_upload(name, data)
    safe_name = _safe_original_name(name)
    file_id = uuid.uuid4().hex
    relative_path = Path("uploads") / str(user_id) / f"{file_id}.{suffix}"
    path = _file_path(user_id, str(relative_path))
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    stored = False
    try:
        with connection_scope() as conn:
            require_login(user_id, conn=conn)
            if conversation_id is not None:
                _owned_conversation(conn, user_id, conversation_id)
            cursor = conn.execute(
                """
                INSERT INTO imported_files(user_id,conversation_id,name,path,size_bytes,created_at)
                VALUES (?,?,?,?,?,?)
                """,
                (user_id, conversation_id, safe_name, str(relative_path), len(data), _now()),
            )
            if cursor.lastrowid is None:
                raise RuntimeError("SQLite did not return an imported file id.")
            temporary.write_bytes(data)
            temporary.replace(path)
            imported = {
                "id": int(cursor.lastrowid),
                "user_id": user_id,
                "conversation_id": conversation_id,
                "name": safe_name,
                "path": str(relative_path),
                "size_bytes": len(data),
                "created_at": _now(),
            }
        stored = True
        return imported
    finally:
        if not stored:
            temporary.unlink(missing_ok=True)
            path.unlink(missing_ok=True)


def _owned_conversation(conn: sqlite3.Connection, user_id: int, conversation_id: int) -> sqlite3.Row:
    row = conn.execute(
        "SELECT * FROM conversations WHERE id=? AND user_id=?",
        (conversation_id, user_id),
    ).fetchone()
    if row is None:
        raise PrivateFileError("Conversation not found.")
    if row["is_read_only"] or row["is_archived"]:
        raise PrivateFileError("This conversation is read-only.")
    return row


def _owned_file(conn: sqlite3.Connection, user_id: int, file_id: int) -> sqlite3.Row:
    row = conn.execute(
        "SELECT * FROM imported_files WHERE id=? AND user_id=?",
        (file_id, user_id),
    ).fetchone()
    if row is None:
        raise PrivateFileError("File not found.")
    return row


def list_private_files(user_id: int, conversation_id: int | None = None) -> list[dict[str, Any]]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        if conversation_id is None:
            rows = conn.execute(
                """
                SELECT id,user_id,conversation_id,name,path,size_bytes,created_at
                FROM imported_files WHERE user_id=? ORDER BY created_at DESC,id DESC
                """,
                (user_id,),
            ).fetchall()
        else:
            conversation = conn.execute(
                "SELECT id FROM conversations WHERE id=? AND user_id=?",
                (conversation_id, user_id),
            ).fetchone()
            if conversation is None:
                raise PrivateFileError("Conversation not found.")
            rows = conn.execute(
                """
                SELECT id,user_id,conversation_id,name,path,size_bytes,created_at
                FROM imported_files WHERE user_id=? AND conversation_id=?
                ORDER BY created_at DESC,id DESC
                """,
                (user_id, conversation_id),
            ).fetchall()
        return [dict(row) for row in rows]


def get_private_file(user_id: int, file_id: int) -> dict[str, Any]:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        row = _owned_file(conn, user_id, file_id)
        return dict(row)


def download_private_file(user_id: int, file_id: int) -> tuple[str, bytes]:
    file = get_private_file(user_id, file_id)
    path = _file_path(user_id, str(file["path"]))
    if not path.is_file():
        raise FileNotFoundError("The original private file is not available.")
    return str(file["name"]), path.read_bytes()


def private_file_page_count(user_id: int, file_id: int) -> int:
    file = get_private_file(user_id, file_id)
    path = _file_path(user_id, str(file["path"]))
    if not path.is_file():
        raise FileNotFoundError("The original private file is not available.")
    return len(_extract_private_pages(path))


def delete_private_file(user_id: int, file_id: int) -> None:
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        file = _owned_file(conn, user_id, file_id)
        path = _file_path(user_id, str(file["path"]))
        conn.execute("DELETE FROM imported_files WHERE id=?", (file_id,))
        path.unlink(missing_ok=True)


def _analysis_passages(
    file_name: str,
    action: str,
    instruction: str,
    pages: list[PageText],
) -> list[dict[str, Any]]:
    chunks = chunk_pages(pages)
    if not chunks:
        raise PrivateFileError("Aucun texte exploitable n'a été trouvé dans le fichier.")
    query = instruction.strip() or {
        "summarize": "résumé général, objectifs, conclusions et idées principales du document",
        "key_points": "points clés, conclusions et recommandations du document",
    }.get(action, "")
    if not query:
        raise ValueError("Saisissez une question sur le document.")

    from rank_bm25 import BM25Okapi

    is_overview_query = action in {"summarize", "key_points"} or any(
        term in query.casefold()
        for term in ("résum", "synthes", "synthès", "points clés", "point clé", "contenu du fichier")
    )
    if is_overview_query:
        order = list(range(len(chunks)))
    else:
        tokenized = [re.findall(r"\w+", str(chunk["text"]).casefold()) for chunk in chunks]
        query_tokens = re.findall(r"\w+", query.casefold())
        ranked = BM25Okapi(tokenized).get_scores(query_tokens)
        order = sorted(range(len(chunks)), key=lambda index: (ranked[index], -index), reverse=True)
    selected: list[dict[str, Any]] = []
    size = 0
    for index in order:
        chunk = chunks[index]
        text = str(chunk["text"])
        if size + len(text) > 18_000 and selected:
            continue
        selected.append(
            {
                "title": file_name,
                "page": int(chunk["page"]),
                "text": text,
            }
        )
        size += len(text)
        if len(selected) >= 16 or size >= 18_000:
            break
    return selected


def _extract_private_pages(path: Path) -> list[PageText]:
    suffix = path.suffix.lower().lstrip(".")
    if suffix in {"xls", "xlsx", "csv"}:
        try:
            return _spreadsheet_pages(path.read_bytes(), suffix)
        except UploadValidationError as exc:
            raise PrivateFileError(str(exc)) from exc

    from docx.opc.exceptions import PackageNotFoundError
    from pypdf.errors import PdfReadError

    try:
        return extract_pages(path)
    except (
        OSError,
        ValueError,
        UnicodeError,
        zipfile.BadZipFile,
        PackageNotFoundError,
        PdfReadError,
    ) as exc:
        raise PrivateFileError("Impossible de lire le contenu du fichier importé.") from exc


def conversation_private_passages(
    user_id: int,
    conversation_id: int,
    query: str,
    *,
    conn: sqlite3.Connection | None = None,
) -> list[dict[str, Any]]:
    """Return excerpts from private files already attached to this conversation."""
    clean_query = query.strip()
    if not clean_query:
        return []
    with connection_scope(conn) as db:
        rows = db.execute(
            """
            SELECT id,name,path FROM imported_files
            WHERE user_id=? AND conversation_id=?
            ORDER BY created_at DESC,id DESC
            """,
            (user_id, conversation_id),
        ).fetchall()
    if not rows:
        return []
    selected: list[dict[str, Any]] = []
    total_chars = 0
    for row in rows:
        path = _file_path(user_id, str(row["path"]))
        if not path.is_file():
            continue
        try:
            pages = _extract_private_pages(path)
            if not pages:
                continue
            passages = _analysis_passages(str(row["name"]), "question", clean_query, pages)
        except (PrivateFileError, ValueError):
            continue
        for passage in passages:
            text_len = len(str(passage["text"]))
            if total_chars + text_len > 18_000 and selected:
                continue
            selected.append({**passage, "file_id": int(row["id"])})
            total_chars += text_len
            if len(selected) >= 16 or total_chars >= 18_000:
                return selected
    return selected


def analyze_private_file(
    user_id: int,
    file_id: int,
    action: str,
    instruction: str = "",
    conversation_id: int | None = None,
    *,
    ollama_client: Any | None = None,
) -> dict[str, Any]:
    if action not in {"summarize", "key_points", "question", "report"}:
        raise ValueError("Choose summarize, key_points, question, or report.")
    file = get_private_file(user_id, file_id)
    path = _file_path(user_id, str(file["path"]))
    if not path.is_file():
        raise FileNotFoundError("The original private file is not available.")
    pages = _extract_private_pages(path)
    prompt = {
        "summarize": "Résume ce document en français, avec ses idées principales et ses conclusions.",
        "key_points": "Extrais les points clés de ce document en français sous forme de liste.",
        "question": instruction.strip(),
        "report": (
            "Analyse ce document et rédige un rapport en français avec un titre, une synthèse, "
            "les constats et une conclusion. Ne propose des actions ou mesures que si "
            "l'utilisateur le demande explicitement."
        ),
    }[action]
    display_question = {
        "summarize": "Résume ce document.",
        "key_points": "Extrais les points clés.",
        "question": instruction.strip(),
        "report": "Analyse ce document et rédige un rapport.",
    }[action]
    if instruction.strip() and action != "question":
        prompt = f"{prompt}\nInstruction de l'utilisateur : {instruction.strip()}"
    if not prompt:
        raise ValueError("Saisissez une question sur le document.")
    prompt += (
        "\nDistinguez les valeurs observées de vos interprétations. N'inventez aucun chiffre. "
        "Si vous proposez des actions, reliez chacune à un constat du document."
    )
    passages = _analysis_passages(str(file["name"]), action, instruction, pages)

    settings = get_settings()
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        if conversation_id is not None:
            _owned_conversation(conn, user_id, conversation_id)
        model = conn.execute("SELECT * FROM llm_config WHERE id=1").fetchone()
        if model is None:
            raise RuntimeError("The language model configuration is not initialized.")
        model_config = dict(model)
    outcome = generate_answer(
        prompt,
        passages,
        model_config=model_config,
        client=ollama_client,
        timeout_s=settings.ollama_request_timeout_s,
        slow_after_s=settings.ollama_slow_after_s,
    )
    if outcome.status in {"unavailable", "cancelled"} or not outcome.text.strip():
        raise RuntimeError(
            {
                "unavailable": "Le modèle est temporairement indisponible. Réessayez dans quelques instants.",
                "slow": "La réponse prend plus de temps que prévu. Réessayez.",
                "cancelled": "L'analyse du fichier a été annulée.",
            }.get(outcome.status, "L'analyse du fichier n'a pas abouti.")
        )

    if conversation_id is None:
        conversation_id = create_conversation(user_id, f"Analyse de {file['name']}"[:120])
    now = _now()
    sources = resolve_answer_sources(
        display_question,
        outcome.text,
        [
            {
                "title": item["title"],
                "page": item["page"],
                "text": item.get("text", ""),
                "file_id": int(file_id),
            }
            for item in passages
        ],
    )
    content = f"{outcome.text}\n\nCe fichier n'est pas dans la base de connaissance."
    with connection_scope() as conn:
        require_login(user_id, conn=conn)
        _owned_conversation(conn, user_id, conversation_id)
        context_row = conn.execute(
            "SELECT cache_json FROM conversation_context WHERE conversation_id=?",
            (conversation_id,),
        ).fetchone()
        context = context_state(
            context_row["cache_json"] if context_row else None,
            [
                {"role": "user", "content": display_question},
                {"role": "assistant", "content": outcome.text, "sources": sources},
            ],
            int(get_settings().context_token_limit),
        )
        conn.execute(
            """
            INSERT INTO messages(conversation_id,author,kind,content,cited_sources,created_at)
            VALUES (?,'user','file',?,?,?)
            """,
            (
                conversation_id,
                f"{display_question}\n\nFichier : {file['name']}",
                json.dumps([{"private_file_id": file_id}]),
                now,
            ),
        )
        cursor = conn.execute(
            """
            INSERT INTO messages(conversation_id,author,kind,content,cited_sources,created_at)
            VALUES (?,'assistant','file',?,?,?)
            """,
            (conversation_id, content, json.dumps(sources, ensure_ascii=False), now),
        )
        conn.execute(
            """
            INSERT INTO conversation_context(conversation_id,summary,cache_json,token_count)
            VALUES (?,?,?,?)
            ON CONFLICT(conversation_id) DO UPDATE SET
                summary=excluded.summary,cache_json=excluded.cache_json,token_count=excluded.token_count
            """,
            (conversation_id, context.summary, context.as_json(), context.token_count),
        )
        conn.execute(
            "UPDATE conversations SET updated_at=?,is_read_only=? WHERE id=?",
            (now, int(context.is_read_only), conversation_id),
        )
        conn.execute(
            "UPDATE imported_files SET conversation_id=? WHERE id=? AND user_id=?",
            (conversation_id, file_id, user_id),
        )
        if cursor.lastrowid is None:
            raise RuntimeError("SQLite did not return a message id.")
        message_id = int(cursor.lastrowid)
    return {
        "conversation_id": conversation_id,
        "file_id": file_id,
        "message_id": message_id,
        "name": file["name"],
        "question": display_question,
        "generated_answer": outcome.text,
        "answer": content,
        "sources": sources,
        "status": outcome.status,
    }
