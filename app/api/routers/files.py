'''API routes for file management.'''

import re

from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form
from pydantic import BaseModel
from typing import Optional, List, Literal

from app.api.dependencies import get_current_user
from app.config import get_settings
from app.services.reports import create_report_from_message, is_report_request
from app.services.files import (
    PrivateFileError,
    UploadValidationError,
    analyze_private_file,
    store_private_file,
    list_private_files,
    get_private_file,
    download_private_file,
    private_file_page_count,
    delete_private_file,
)

router = APIRouter()


class FileResponse(BaseModel):
    file_id: int
    conversation_id: Optional[int]
    filename: str
    size_bytes: int
    page_count: Optional[int]
    uploaded_at: str


class ListFilesResponse(BaseModel):
    files: List[FileResponse]


@router.get('/files', response_model=ListFilesResponse, tags=['files'])
def list_files(conversation_id: Optional[int] = None, user_id: int = Depends(get_current_user)):
    try:
        files = list_private_files(user_id, conversation_id=conversation_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    
    return ListFilesResponse(files=[_file_response(file) for file in files])


@router.delete('/files/{file_id}', status_code=status.HTTP_204_NO_CONTENT, tags=['files'])
def delete_file(file_id: int, user_id: int = Depends(get_current_user)):
    try:
        delete_private_file(user_id, file_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return


@router.get('/files/{file_id}', response_model=FileResponse, tags=['files'])
def get_file(file_id: int, user_id: int = Depends(get_current_user)):
    try:
        file_info = get_private_file(user_id, file_id)
        return _file_response(
            file_info,
            page_count=private_file_page_count(user_id, file_id),
        )
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


def _file_response(file_info: dict, *, page_count: int | None = None) -> FileResponse:
    return FileResponse(
        file_id=int(file_info["id"]),
        conversation_id=file_info["conversation_id"],
        filename=str(file_info["name"]),
        size_bytes=int(file_info["size_bytes"]),
        page_count=page_count,
        uploaded_at=str(file_info["created_at"]),
    )


class DownloadFileResponse(BaseModel):
    filename: str
    content: bytes


@router.get('/files/{file_id}/download', response_model=DownloadFileResponse, tags=['files'])
def download_file(file_id: int, user_id: int = Depends(get_current_user)):
    try:
        filename, content = download_private_file(user_id, file_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return DownloadFileResponse(filename=filename, content=content)


@router.post('/files/upload', tags=['files'])
async def upload_file(
    file: UploadFile = File(...),
    conversation_id: Optional[int] = Form(None, description="Optional conversation ID"),
    user_id: int = Depends(get_current_user)
):
    try:
        contents = await file.read(get_settings().max_upload_mb * 1024 * 1024 + 1)
        imported = store_private_file(
            user_id,
            file.filename or "unknown",
            contents,
            conversation_id=conversation_id,
        )
        return {
            "file_id": imported["id"],
            "status": "uploaded",
            "filename": imported["name"],
            "size_bytes": imported["size_bytes"],
            "conversation_id": imported["conversation_id"],
        }
    except (UploadValidationError, PrivateFileError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    finally:
        await file.close()


class FileAnalysisRequest(BaseModel):
    action: Literal["summarize", "key_points", "question", "report"]
    instruction: str = ""
    conversation_id: Optional[int] = None


@router.post("/files/{file_id}/analyze", tags=["files"])
def analyze_file(
    file_id: int,
    req: FileAnalysisRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        result = analyze_private_file(
            user_id,
            file_id,
            req.action,
            req.instruction,
            req.conversation_id,
        )
        if req.action == "report" or is_report_request(req.instruction):
            title_match = re.search(
                r"^\s{0,3}#\s+(.+)$",
                result["generated_answer"],
                flags=re.MULTILINE,
            )
            extracted_title = title_match.group(1).strip() if title_match else ""
            result["report"] = create_report_from_message(
                user_id,
                result["conversation_id"],
                result["message_id"],
                extracted_title or f"Analyse de {result['name']}",
                result["generated_answer"],
                result["sources"],
            )
        return result
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc