"""LangChain text splitters wrapper for token-aware chunking."""
from __future__ import annotations

from typing import Callable

from app.config import get_settings
from app.rag.chunking.config import ChunkingProfile, get_profile
from app.rag.chunking.models import Chunk, DocumentText


def _tokenizer() -> Callable[[str], list[int]]:
    """Get the tokenizer from the embedding model."""
    from sentence_transformers import SentenceTransformer

    settings = get_settings()
    model = SentenceTransformer(settings.embedding_model, cache_folder=str(settings.hf_home))
    # The tokenizer is accessible via model.tokenizer
    return model.tokenizer.encode


def _count_tokens(text: str) -> int:
    """Count tokens using the embedding model's tokenizer."""
    try:
        return len(_tokenizer()(text))
    except Exception:
        # Fallback: rough estimate
        return len(text) // 4


class RecursiveTokenTextSplitter:
    """Wrapper around langchain-text-splitters RecursiveCharacterTextSplitter configured for tokens."""
    
    def __init__(self, profile: ChunkingProfile):
        self.profile = profile
        self._splitter = self._create_splitter()
    
    def _create_splitter(self):
        from langchain_text_splitters import RecursiveCharacterTextSplitter
        
        if self.profile.length_function == "tokens":
            length_function = _count_tokens
        else:
            length_function = len
        
        return RecursiveCharacterTextSplitter(
            chunk_size=self.profile.chunk_size,
            chunk_overlap=self.profile.chunk_overlap,
            separators=self.profile.separators,
            keep_separator=self.profile.keep_separator,
            length_function=length_function,
            add_start_index=self.profile.add_start_index,
        )
    
    def split_text(self, text: str) -> list[tuple[str, int, int]]:
        """Split text and return list of (chunk_text, start_index, end_index)."""
        docs = self._splitter.create_documents([text])
        results = []
        for doc in docs:
            start = doc.metadata.get("start_index", 0)
            chunk_text = doc.page_content
            end = start + len(chunk_text)
            results.append((chunk_text, start, end))
        return results


def _map_chunk_to_pages(
    chunk: tuple[str, int, int],
    pages: list[tuple[int, str]],
    full_text: str
) -> tuple[int, int, list[str]]:
    """Map a chunk's character offsets to page numbers and extract heading path."""
    chunk_text, char_start, char_end = chunk
    
    # Find which pages the chunk spans
    current_offset = 0
    page_start = 1
    page_end = 1
    
    for page_num, page_text in pages:
        page_length = len(page_text) + 1  # +1 for newline separator
        page_end_offset = current_offset + page_length
        
        if char_start < page_end_offset and page_start == 1:
            page_start = page_num
        if char_end <= page_end_offset:
            page_end = page_num
            break
        current_offset = page_end_offset
    
    # Extract heading path from text before chunk
    # Look for markdown-style headings before the chunk
    heading_path = []
    preceding_text = full_text[:char_start]
    for line in preceding_text.split("\n"):
        stripped = line.strip()
        if stripped.startswith("#"):
            # Markdown heading
            level = len(stripped) - len(stripped.lstrip("#"))
            heading_text = stripped.lstrip("#").strip()
            if heading_text:
                heading_path.append(heading_text)
    
    return page_start, page_end, heading_path


def split_document(
    document_text: DocumentText,
    profile_name: str = "kb_default"
) -> list[Chunk]:
    """Split a document into chunks using the specified profile."""
    profile = get_profile(profile_name)
    splitter = RecursiveTokenTextSplitter(profile)
    
    # Split the full text
    raw_chunks = splitter.split_text(document_text.full_text)
    
    # Map to pages and create Chunk objects
    chunks = []
    for index, (text, char_start, char_end) in enumerate(raw_chunks):
        page_start, page_end, heading_path = _map_chunk_to_pages(
            (text, char_start, char_end),
            document_text.pages,
            document_text.full_text
        )
        token_count = _count_tokens(text)
        
        chunks.append(Chunk(
            index=index,
            text=text,
            page_start=page_start,
            page_end=page_end,
            heading_path=heading_path,
            token_count=token_count,
            char_start=char_start,
            char_end=char_end,
        ))
    
    return chunks


def split_document_legacy(
    document_text: DocumentText,
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
) -> list[Chunk]:
    """Legacy character-based chunking (backward compatibility)."""
    settings = get_settings()
    chunk_size = chunk_size if chunk_size is not None else settings.chunk_size
    chunk_overlap = chunk_overlap if chunk_overlap is not None else settings.chunk_overlap
    
    if chunk_size <= 0 or chunk_overlap < 0 or chunk_overlap >= chunk_size:
        raise ValueError("Chunk size must be positive and overlap must be smaller than size.")
    
    chunks = []
    full_text = document_text.full_text
    start = 0
    index = 0
    
    while start < len(full_text):
        end = min(start + chunk_size, len(full_text))
        text = full_text[start:end].strip()
        if text:
            # Simple page mapping for legacy
            page_start = 1
            page_end = 1
            for page_num, page_text in document_text.pages:
                if start < len(page_text):
                    page_start = page_num
                    break
            token_count = _count_tokens(text)
            
            chunks.append(Chunk(
                index=index,
                text=text,
                page_start=page_start,
                page_end=page_end,
                heading_path=[],
                token_count=token_count,
                char_start=start,
                char_end=end,
            ))
            index += 1
        
        if end == len(full_text):
            break
        start = end - chunk_overlap
    
    return chunks