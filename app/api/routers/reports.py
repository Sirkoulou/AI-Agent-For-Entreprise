'''API routes for report preview, revision, and export.'''

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from typing import Optional

from app.api.dependencies import get_current_user
from app.services.reports import (
    ReportPreview,
    export_report,
    generate_report_preview,
    get_report,
    revise_report,
)

router = APIRouter()


class ReportPreviewRequest(BaseModel):
    report_type: str = Field(..., description="Type of report")
    filters: Optional[dict] = Field(None, description="Filters for the report")


class ReportPreviewResponse(BaseModel):
    data: list[dict]
    columns: list[str]
    total_rows: int
    page_number: int = 1
    page_size: int = 50


@router.get('/reports/preview', response_model=ReportPreviewResponse, tags=['reports'])
def get_report_preview(
    report_type: str,
    filters: Optional[str] = None,
    user_id: int = Depends(get_current_user)
):
    import json
    from typing import Any
    filter_dict: dict[str, Any] = {}
    if filters:
        filter_dict = json.loads(filters)
    
    try:
        preview: ReportPreview = generate_report_preview(
            user_id=user_id,
            report_type=report_type,
            filters=filter_dict
        )
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    
    return ReportPreviewResponse(
        data=preview.data,
        columns=preview.columns,
        total_rows=preview.total_rows,
        page_number=preview.page_number,
        page_size=preview.page_size
    )


class ReviseReportRequest(BaseModel):
    instruction: str = Field(..., min_length=1, max_length=4000)


@router.get('/reports/{report_id}', tags=['reports'])
def read_report(report_id: int, user_id: int = Depends(get_current_user)):
    try:
        return get_report(user_id, report_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post('/reports/{report_id}/revise', tags=['reports'])
def revise_existing_report(
    report_id: int,
    req: ReviseReportRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        return revise_report(user_id, report_id, req.instruction)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get('/reports/{report_id}/export', tags=['reports'])
def export_existing_report(
    report_id: int,
    format: str,
    user_id: int = Depends(get_current_user),
):
    try:
        filename, media_type, content = export_report(user_id, report_id, format)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )