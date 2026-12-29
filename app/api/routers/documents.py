"""API routes for role-accessible knowledge base documents."""

import re
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.api.dependencies import get_current_user
from app.services.chat import export_role_document, list_role_documents

router = APIRouter()


def _content_disposition(filename: str) -> str:
    clean = re.sub(r'[\x00-\x1f\x7f"/\\]+', "_", filename).strip() or "document"
    ascii_fallback = clean.encode("ascii", "ignore").decode("ascii").strip() or "document"
    encoded = quote(clean)
    return f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded}'


@router.get("/documents", tags=["documents"])
def get_accessible_documents(user_id: int = Depends(get_current_user)):
    try:
        return {"documents": list_role_documents(user_id)}
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/documents/{document_id}/download", tags=["documents"])
def download_accessible_document(
    document_id: int,
    user_id: int = Depends(get_current_user),
):
    try:
        filename, media_type, content = export_role_document(user_id, document_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Le document original n'est pas disponible.",
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": _content_disposition(filename)},
    )
