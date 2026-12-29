'''API routes for administration.'''

import logging

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from typing import Optional, List

from app.api.dependencies import get_current_user
from app.services.roles import create_role, delete_role
from app.services.administration import (
    change_user_role,
    get_account_policy,
    get_model_config,
    get_role,
    list_administrators,
    list_approved_users,
    list_pending_reactivations,
    list_pending_registrations,
    list_roles,
    list_users,
    get_system_stats,
    run_account_maintenance,
    save_faq_questions,
    set_folder_access,
    set_folder_hidden,
    update_model_config,
)
from app.services.accounts import (
    decide_reactivation,
    reactivate_user,
    restore_account,
    soft_delete_account,
    update_account_policy,
)
from app.services.administration import (
    add_document,
    create_document_record,
    create_folder,
    delete_folder,
    list_documents,
    list_folders,
    require_admin_access,
    remove_document,
)

router = APIRouter()
logger = logging.getLogger(__name__)


def _index_document_background(document_id: int) -> None:
    from app.rag.ingestion import index_document

    try:
        index_document(document_id)
    except Exception:
        logger.exception("Background indexing failed for document %s.", document_id)


class PendingRegistration(BaseModel):
    user_id: int
    full_name: str
    email: str
    created_at: str


class ListPendingResponse(BaseModel):
    registrations: List[PendingRegistration]


@router.get('/admin/pending-registrations', response_model=ListPendingResponse, tags=['admin'])
def list_pending(user_id: int = Depends(get_current_user)):
    """List pending registrations - admin only (handled by service)."""
    try:
        registrations = list_pending_registrations(user_id)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    
    return ListPendingResponse(registrations=registrations)


class SystemStats(BaseModel):
    total_users: int
    active_users: int
    total_conversations: int
    total_files: int
    storage_used_mb: float


@router.get('/admin/stats', response_model=SystemStats, tags=['admin'])
def get_stats(user_id: int = Depends(get_current_user)):
    try:
        stats = get_system_stats(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    
    return SystemStats(**stats)


class MaintenanceResponse(BaseModel):
    deactivated_count: int
    restored_count: int
    purged_count: int


@router.post('/admin/maintenance', response_model=MaintenanceResponse, tags=['admin'])
def run_maintenance(user_id: int = Depends(get_current_user)):
    try:
        deactivated, restored, purged = run_account_maintenance(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    
    return MaintenanceResponse(
        deactivated_count=deactivated,
        restored_count=restored,
        purged_count=purged
    )


class RestoreRequest(BaseModel):
    user_id: int


@router.post('/admin/restore', tags=['admin'])
def restore_user(req: RestoreRequest, user_id: int = Depends(get_current_user)):
    try:
        restore_account(user_id, req.user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return {"status": "restored"}


class PurgeRequest(BaseModel):
    user_id: int


@router.post('/admin/purge', tags=['admin'])
def purge_user(req: PurgeRequest, user_id: int = Depends(get_current_user)):
    try:
        from app.services.roles import connection_scope, require_admin

        with connection_scope() as conn:
            require_admin(conn, user_id)
        from app.services.accounts import purge_deleted_accounts

        count = purge_deleted_accounts()
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return {"status": "purged", "count": count}


class UserRoleRequest(BaseModel):
    role_id: int


class RoleRequest(BaseModel):
    name: str = Field(..., min_length=1)
    can_manage_calendar: bool = False
    folder_ids: List[int] = Field(default_factory=list)


class AccountPolicyRequest(BaseModel):
    validity_value: int = Field(..., ge=1)
    validity_unit: str
    auto_deactivate: bool


class ModelConfigRequest(BaseModel):
    model_name: str = Field(..., min_length=1)
    temperature: float
    top_p: float
    repeat_penalty: float
    max_tokens: int
    confidence_threshold: float


class FaqRequest(BaseModel):
    questions: List[str]


class ReactivationDecisionRequest(BaseModel):
    approve: bool


@router.get('/admin/users', tags=['admin'])
def get_admin_users(search: str = "", user_id: int = Depends(get_current_user)):
    try:
        return list_users(user_id, search)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.patch('/admin/users/{target_user_id}/role', tags=['admin'])
def assign_user_role(
    target_user_id: int,
    req: UserRoleRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        change_user_role(user_id, target_user_id, req.role_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "updated"}


@router.delete('/admin/users/{target_user_id}', status_code=status.HTTP_204_NO_CONTENT, tags=['admin'])
def delete_admin_user(target_user_id: int, user_id: int = Depends(get_current_user)):
    try:
        soft_delete_account(user_id, target_user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post('/admin/users/{target_user_id}/restore', tags=['admin'])
def restore_admin_user(target_user_id: int, user_id: int = Depends(get_current_user)):
    try:
        restore_account(user_id, target_user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "restored"}


@router.post('/admin/users/{target_user_id}/reactivate', tags=['admin'])
def reactivate_admin_user(target_user_id: int, user_id: int = Depends(get_current_user)):
    try:
        reactivate_user(user_id, target_user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "reactivated"}


@router.get('/admin/reactivations', tags=['admin'])
def get_admin_reactivations(user_id: int = Depends(get_current_user)):
    try:
        return list_pending_reactivations(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.post('/admin/reactivations/{request_id}/decision', tags=['admin'])
def decide_admin_reactivation(
    request_id: int,
    req: ReactivationDecisionRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        decide_reactivation(user_id, request_id, req.approve)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "accepted" if req.approve else "refused"}


@router.get('/admin/roles', tags=['admin'])
def get_admin_roles(user_id: int = Depends(get_current_user)):
    try:
        return list_roles(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get('/admin/roles/{role_id}', tags=['admin'])
def get_admin_role(role_id: int, user_id: int = Depends(get_current_user)):
    try:
        return get_role(user_id, role_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post('/admin/roles', status_code=status.HTTP_201_CREATED, tags=['admin'])
def post_admin_role(req: RoleRequest, user_id: int = Depends(get_current_user)):
    try:
        role_id = create_role(
            user_id,
            req.name,
            req.can_manage_calendar,
            req.folder_ids,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"role_id": role_id}


@router.put('/admin/roles/{role_id}', tags=['admin'])
def put_admin_role(
    role_id: int,
    req: RoleRequest,
    user_id: int = Depends(get_current_user),
):
    from app.services.roles import update_role

    try:
        update_role(
            user_id,
            role_id,
            req.name,
            req.can_manage_calendar,
            req.folder_ids,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "updated"}


@router.delete('/admin/roles/{role_id}', status_code=status.HTTP_204_NO_CONTENT, tags=['admin'])
def delete_admin_role(role_id: int, user_id: int = Depends(get_current_user)):
    try:
        delete_role(user_id, role_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get('/admin/approved-users', tags=['admin'])
def get_approved_admin_users(search: str = "", user_id: int = Depends(get_current_user)):
    try:
        return list_approved_users(user_id, search)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get('/admin/administrators', tags=['admin'])
def get_admin_administrators(user_id: int = Depends(get_current_user)):
    try:
        return list_administrators(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get('/admin/account-policy', tags=['admin'])
def get_admin_account_policy(user_id: int = Depends(get_current_user)):
    try:
        return get_account_policy(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.put('/admin/account-policy', tags=['admin'])
def put_admin_account_policy(
    req: AccountPolicyRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        update_account_policy(
            user_id,
            req.validity_value,
            req.validity_unit,
            req.auto_deactivate,
        )
        return get_account_policy(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get('/admin/model-config', tags=['admin'])
def get_admin_model_config(user_id: int = Depends(get_current_user)):
    try:
        return get_model_config(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.put('/admin/model-config', tags=['admin'])
def put_admin_model_config(
    req: ModelConfigRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        update_model_config(
            user_id,
            req.model_name,
            req.temperature,
            req.top_p,
            req.repeat_penalty,
            req.max_tokens,
            req.confidence_threshold,
        )
        return get_model_config(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get('/admin/faq', tags=['admin'])
def get_admin_faq(user_id: int = Depends(get_current_user)):
    from app.services.administration import get_faq_questions

    try:
        return {"questions": get_faq_questions(user_id)}
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.put('/admin/faq', tags=['admin'])
def put_admin_faq(req: FaqRequest, user_id: int = Depends(get_current_user)):
    from app.services.administration import get_faq_questions

    try:
        save_faq_questions(user_id, req.questions)
        return {"questions": get_faq_questions(user_id)}
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get('/admin/folders', tags=['admin'])
def get_admin_folders(user_id: int = Depends(get_current_user)):
    try:
        return list_folders(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.patch('/admin/folders/{folder_id}', tags=['admin'])
def patch_admin_folder(
    folder_id: int,
    hidden: bool,
    user_id: int = Depends(get_current_user),
):
    try:
        set_folder_hidden(user_id, folder_id, hidden)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return {"status": "updated"}


class FolderAccessRequest(BaseModel):
    role_ids: List[int]


@router.put('/admin/folders/{folder_id}/access', tags=['admin'])
def put_admin_folder_access(
    folder_id: int,
    req: FolderAccessRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        set_folder_access(user_id, folder_id, req.role_ids)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"status": "updated"}


class KnowledgeFolder(BaseModel):
    id: int
    name: str
    is_hidden: bool
    document_count: int
    roles: List[str]


class KnowledgeDocument(BaseModel):
    id: int
    folder_id: int
    title: str
    source_type: str
    indexing_status: str
    page_count: Optional[int]
    created_at: str


class CreateKnowledgeFolderRequest(BaseModel):
    name: str = Field(..., min_length=1)


class CreateKnowledgeFolderResponse(BaseModel):
    folder_id: int


@router.get(
    '/admin/knowledge/folders',
    response_model=List[KnowledgeFolder],
    tags=['knowledge-base'],
)
def get_knowledge_folders(user_id: int = Depends(get_current_user)):
    try:
        return list_folders(user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))


@router.post(
    '/admin/knowledge/folders',
    response_model=CreateKnowledgeFolderResponse,
    status_code=status.HTTP_201_CREATED,
    tags=['knowledge-base'],
)
def post_knowledge_folder(
    req: CreateKnowledgeFolderRequest,
    user_id: int = Depends(get_current_user),
):
    try:
        folder_id = create_folder(user_id, req.name)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return CreateKnowledgeFolderResponse(folder_id=folder_id)


@router.delete(
    '/admin/knowledge/folders/{folder_id}',
    status_code=status.HTTP_204_NO_CONTENT,
    tags=['knowledge-base'],
)
def delete_knowledge_folder(
    folder_id: int,
    user_id: int = Depends(get_current_user),
):
    try:
        delete_folder(user_id, folder_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.get(
    '/admin/knowledge/folders/{folder_id}/documents',
    response_model=List[KnowledgeDocument],
    tags=['knowledge-base'],
)
def get_knowledge_documents(
    folder_id: int,
    user_id: int = Depends(get_current_user),
):
    try:
        return list_documents(user_id, folder_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.post(
    '/admin/knowledge/folders/{folder_id}/documents',
    response_model=KnowledgeDocument,
    status_code=status.HTTP_201_CREATED,
    tags=['knowledge-base'],
)
async def upload_knowledge_document(
    folder_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    background: bool = False,
    user_id: int = Depends(get_current_user),
):
    try:
        require_admin_access(user_id)
        content = await file.read()
        if background:
            document = await run_in_threadpool(
                create_document_record,
                user_id,
                folder_id,
                file.filename or '',
                content,
            )
            background_tasks.add_task(_index_document_background, int(document['id']))
        else:
            document = await run_in_threadpool(
                add_document,
                user_id,
                folder_id,
                file.filename or '',
                content,
            )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    finally:
        await file.close()
    return KnowledgeDocument(**document)


@router.delete(
    '/admin/knowledge/documents/{document_id}',
    status_code=status.HTTP_204_NO_CONTENT,
    tags=['knowledge-base'],
)
def delete_knowledge_document(
    document_id: int,
    user_id: int = Depends(get_current_user),
):
    try:
        remove_document(user_id, document_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
