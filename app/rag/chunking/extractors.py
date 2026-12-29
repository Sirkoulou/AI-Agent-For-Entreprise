"""Document extraction with page-aware offsets."""
from __future__ import annotations

from pathlib import Path
from typing import Iterable

from app.rag.chunking.models import DocumentText


def extract_pdf_pages(path: Path) -> list[tuple[int, str]]:
    """Extract text from each page of a PDF with page numbers (1-indexed)."""
    from pypdf import PdfReader

    reader = PdfReader(str(path))
    pages = []
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        pages.append((i, text))
    return pages


def extract_docx_pages(path: Path) -> list[tuple[int, str]]:
    """Extract text from a DOCX as a single page."""
    from docx import Document

    doc = Document(str(path))
    text = "\n".join(paragraph.text for paragraph in doc.paragraphs)
    return [(1, text)]


def extract_txt_pages(path: Path) -> list[tuple[int, str]]:
    """Extract text from a TXT file, splitting on form feed for pages."""
    text = path.read_text(encoding="utf-8")
    if "\f" in text:
        pages = [(i, page) for i, page in enumerate(text.split("\f"), start=1)]
    else:
        pages = [(1, text)]
    return pages


def extract_document(path: Path, source_type: str | None = None) -> DocumentText:
    """Extract text from a document with page information."""
    kind = (source_type or path.suffix.lstrip(".")).lower()

    if kind == "pdf":
        pages = extract_pdf_pages(path)
    elif kind == "docx":
        pages = extract_docx_pages(path)
    elif kind == "txt":
        pages = extract_txt_pages(path)
    else:
        raise ValueError(f"Unsupported document type: {kind}")

    full_text = "\n".join(text for _, text in pages)
    return DocumentText(pages=pages, full_text=full_text)


def extract_headings_from_docx(path: Path) -> list[tuple[int, str, int]]:
    """Extract heading structure from DOCX with page and character offset.
    
    Returns list of (page_number, heading_text, char_offset_in_full_text).
    For DOCX, everything is page 1.
    """
    from docx import Document
    from docx.oxml.ns import qn

    doc = Document(str(path))
    headings = []
    char_offset = 0
    
    for para in doc.paragraphs:
        # Check if paragraph is a heading
        if para.style.name.startswith("Heading"):
            heading_text = para.text.strip()
            if heading_text:
                headings.append((1, heading_text, char_offset))
        char_offset += len(para.text) + 1  # +1 for newline
    
    return headings


def extract_headings_from_pdf(path: Path) -> list[tuple[int, str, int]]:
    """Extract heading-like structure from PDF.
    
    Note: PDF doesn't have semantic headings, so this is a best-effort
    heuristic based on font size/weight (not available in pypdf basic).
    For now, returns empty - headings will be inferred from text patterns.
    """
    return []


def extract_headings_from_txt(path: Path) -> list[tuple[int, str, int]]:
    """Extract headings from TXT (markdown-style # headings)."""
    import re
    
    text = path.read_text(encoding="utf-8")
    headings = []
    char_offset = 0
    
    for line in text.split("\n"):
        match = re.match(r"^(#{1,6})\s+(.+)$", line.strip())
        if match:
            heading_text = match.group(2).strip()
            headings.append((1, heading_text, char_offset))
        char_offset += len(line) + 1
    
    return headings