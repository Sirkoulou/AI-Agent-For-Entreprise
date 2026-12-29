import { QueryClient } from '@tanstack/react-query';
import { TEXTS, type TextLocale } from '@/lib/texts';

// API base URL
export const API_BASE_URL = '/api/v1';
export const CONVERSATIONS_UPDATED_EVENT = 'ai-entreprise:conversations-updated';
export const CONVERSATION_DELETED_EVENT = 'ai-entreprise:conversation-deleted';

// Create a query client
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
    },
  },
});

// Type definitions for API responses
export interface User {
  id: number;
  full_name: string;
  email: string;
  role_name?: string;
  approval_status?: string;
  valid_until?: string | null;
  deactivated_at?: string | null;
  deleted_at?: string | null;
  purge_at?: string | null;
  reactivation_deadline?: string | null;
  created_at?: string;
  approved_at?: string;
}

export interface LoginResponse {
  state: 'ok' | 'pending' | 'refused' | 'deleted' | 'deactivated' | 'bad_credentials';
  user_id?: number;
  full_name?: string;
  role_name?: string;
  created_at?: string;
  approved_at?: string;
  valid_until?: string;
  deactivated_at?: string | null;
  deleted_at?: string | null;
  purge_at?: string | null;
  reactivation_deadline?: string | null;
  recovery_codes?: string[] | null;
}

export interface AccountResponse {
  user_id: number;
  full_name: string;
  email: string;
  role_name: string | null;
  is_admin: boolean;
  can_manage_calendar: boolean;
  created_at: string;
  approved_at: string | null;
  valid_until: string | null;
  deactivated_at: string | null;
  deleted_at: string | null;
  purge_at: string | null;
  password_changed_at: string | null;
  recovery_codes_acknowledged_at: string | null;
  has_reactivation_request: boolean;
}

export interface PendingRegistration {
  user_id: number;
  full_name: string;
  email: string;
  created_at: string;
}

export interface KnowledgeFolder {
  id: number;
  name: string;
  is_hidden: boolean;
  document_count: number;
  roles: string[];
}

export interface KnowledgeDocument {
  id: number;
  folder_id: number;
  title: string;
  source_type: 'pdf' | 'docx' | 'txt';
  indexing_status: 'indexing' | 'indexed' | 'failed';
  page_count: number | null;
  created_at: string;
}

export interface AdminUserRecord {
  id: number;
  full_name: string;
  email: string;
  approval_status: string;
  role_id: number | null;
  role_name: string | null;
  is_admin: boolean;
  valid_until: string | null;
  deactivated_at: string | null;
  deleted_at: string | null;
  purge_at: string | null;
}

export interface AdminRoleRecord {
  id: number;
  name: string;
  is_base: boolean;
  is_admin: boolean;
  can_manage_calendar: boolean;
  member_count: number;
  folders?: string[];
  folder_ids?: number[];
  members?: Array<{
    id: number;
    full_name: string;
    email: string;
  }>;
}

export interface EventParticipantRecord {
  id: number;
  full_name: string;
  role_name: string;
  is_organizer: boolean;
}

export interface EventParticipantOption {
  id: number;
  full_name: string;
  role_name: string;
}

export interface EventParticipantGroupOption {
  role_id: number;
  name: string;
  count: number;
}

export interface EventRecord {
  id: number;
  organizer_id: number;
  organizer_name: string;
  title: string;
  description: string | null;
  starts_at: string;
  location: string | null;
  participant_count: number;
  participants?: EventParticipantRecord[];
  reminders?: Array<{
    id: number;
    event_id: number;
    user_id: number | null;
    offset_minutes: number;
    kind: 'global' | 'personal';
    label: string;
  }>;
}

export interface ApiReport {
  id: number;
  conversation_id: number;
  message_id: number | null;
  title: string;
  version: number;
  created_at: string;
  content: {
    title: string;
    summary: string;
    sections: Array<{
      title: string;
      body: string;
      rows: Array<Record<string, string>>;
    }>;
    sources: Array<{
      title: string;
      page: number;
      doc_id: number | null;
    }>;
  };
}

export interface Conversation {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  is_read_only: boolean;
  is_archived: boolean;
  imported_from_id?: number | null;
  token_count: number;
  messages?: Message[];
  context_cache?: unknown;
}

export interface ConversationSummary {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  is_read_only: boolean;
  is_archived: boolean;
  imported_from_id: number | null;
  token_count: number | null;
}

export interface ConversationMessage {
  id: number;
  author: 'user' | 'assistant';
  kind: string;
  content: string;
  cited_sources: Array<{
    title?: string;
    page?: number;
    page_end?: number;
    doc_id?: number | null;
    file_id?: number | null;
  }>;
  created_at: string;
  report?: ApiReport;
}

export interface OpenConversation extends ConversationSummary {
  messages: ConversationMessage[];
  context_cache: unknown;
}

export interface ChatAskResponse {
  conversation_id: number;
  message_id: number;
  status: string;
  content: string;
  sources: Array<{
    title?: string;
    page?: number;
    page_end?: number;
    doc_id?: number | null;
    file_id?: number | null;
  }>;
  is_read_only: boolean;
  report?: ApiReport | null;
}

function isChatAskResponse(value: unknown): value is ChatAskResponse {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'conversation_id' in value &&
    typeof value.conversation_id === 'number' &&
    'message_id' in value &&
    typeof value.message_id === 'number' &&
    'status' in value &&
    typeof value.status === 'string' &&
    'content' in value &&
    typeof value.content === 'string' &&
    'sources' in value &&
    Array.isArray(value.sources) &&
    'is_read_only' in value &&
    typeof value.is_read_only === 'boolean'
  );
}

export interface Message {
  id: number;
  conversation_id: number;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  sources?: unknown[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function apiResponse(
  endpoint: string,
  options: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  const isFormData =
    typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    credentials: 'include',
    headers,
  });

  if (!response.ok) {
    let errorBody: unknown = null;
    try {
      errorBody = await response.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    const detail =
      typeof errorBody === 'object' &&
      errorBody !== null &&
      'detail' in errorBody &&
      typeof errorBody.detail === 'string'
        ? errorBody.detail
        : 'Erreur serveur';
    throw new ApiError(detail, response.status);
  }

  return response;
}

// Helper for fetching with credentials (cookies)
export async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await apiResponse(endpoint, options);
  return response.json();
}

export async function apiFetchNoContent(
  endpoint: string,
  options: RequestInit = {},
): Promise<void> {
  await apiResponse(endpoint, options);
}

export function getCurrentAccount(): Promise<AccountResponse> {
  return apiFetch<AccountResponse>('/accounts/me');
}

export function loginAccount(
  email: string,
  password: string,
): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/accounts/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function logoutAccount(): Promise<{ status: string }> {
  return apiFetch<{ status: string }>('/accounts/logout', { method: 'POST' });
}

export function acknowledgeRecoveryCodes(): Promise<{ status: string }> {
  return apiFetch<{ status: string }>('/accounts/recovery-codes/acknowledge', {
    method: 'POST',
  });
}

export function getRecoveryCodes(): Promise<{ recovery_codes: string[] }> {
  return apiFetch<{ recovery_codes: string[] }>('/accounts/recovery-codes');
}

export function registerAccount(
  full_name: string,
  email: string,
  password: string,
  confirmation?: string,
): Promise<{ user_id: number }> {
  return apiFetch<{ user_id: number }>('/accounts/register', {
    method: 'POST',
    body: JSON.stringify({ full_name, email, password, confirmation }),
  });
}

export function askQuestion(
  question: string,
  conversation_id: number | null,
  locale: TextLocale = 'fr',
): Promise<ChatAskResponse> {
  return apiFetch<ChatAskResponse>('/chat/ask', {
    method: 'POST',
    body: JSON.stringify({ question, conversation_id, locale }),
  });
}

export async function askQuestionStream(
  question: string,
  conversation_id: number | null,
  onToken: (token: string) => void,
  signal?: AbortSignal,
  locale: TextLocale = 'fr',
): Promise<ChatAskResponse> {
  const response = await apiResponse('/chat/ask/stream', {
    method: 'POST',
    body: JSON.stringify({ question, conversation_id, locale }),
    signal,
  });
  if (!response.body) {
    throw new ApiError(TEXTS.chat.streamUnavailableError, response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let result: ChatAskResponse | null = null;

  const consumeLine = (line: string) => {
    if (!line.trim()) return;

    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new ApiError(TEXTS.chat.streamInvalidError, response.status);
      }
      throw error;
    }

    if (typeof event !== 'object' || event === null || !('type' in event)) {
      throw new ApiError(TEXTS.chat.streamInvalidError, response.status);
    }

    if (event.type === 'token' && 'content' in event && typeof event.content === 'string') {
      onToken(event.content);
    } else if (
      event.type === 'done' &&
      'response' in event &&
      isChatAskResponse(event.response)
    ) {
      result = event.response;
    } else if (event.type === 'error' && 'message' in event && typeof event.message === 'string') {
      throw new ApiError(event.message, response.status);
    } else {
      throw new ApiError(TEXTS.chat.streamInvalidError, response.status);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      lines.forEach(consumeLine);
    }
    pending += decoder.decode();
    if (pending.trim()) consumeLine(pending);
  } finally {
    reader.releaseLock();
  }

  if (!result) {
    throw new ApiError(TEXTS.chat.streamInterruptedError, response.status);
  }
  return result;
}

export function listConversations(): Promise<ConversationSummary[]> {
  return apiFetch<ConversationSummary[]>('/chat/conversations');
}

export function openConversation(id: number): Promise<OpenConversation> {
  return apiFetch<OpenConversation>(`/chat/conversations/${id}`);
}

export function deleteConversation(id: number): Promise<void> {
  return apiFetchNoContent(`/chat/conversations/${id}`, { method: 'DELETE' });
}

export function listPendingRegistrations(): Promise<{
  registrations: PendingRegistration[];
}> {
  return apiFetch<{ registrations: PendingRegistration[] }>(
    '/admin/pending-registrations',
  );
}

export function decideRegistration(
  userId: number,
  decision: 'approve' | 'refuse',
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(`/accounts/${decision}`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });
}

export function listKnowledgeFolders(): Promise<KnowledgeFolder[]> {
  return apiFetch<KnowledgeFolder[]>('/admin/knowledge/folders');
}

export function createKnowledgeFolder(name: string): Promise<{ folder_id: number }> {
  return apiFetch<{ folder_id: number }>('/admin/knowledge/folders', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function deleteKnowledgeFolder(folderId: number): Promise<void> {
  return apiFetchNoContent(`/admin/knowledge/folders/${folderId}`, {
    method: 'DELETE',
  });
}

export function listKnowledgeDocuments(
  folderId: number,
): Promise<KnowledgeDocument[]> {
  return apiFetch<KnowledgeDocument[]>(
    `/admin/knowledge/folders/${folderId}/documents`,
  );
}

export function uploadKnowledgeDocument(
  folderId: number,
  file: File,
  options?: { background?: boolean },
): Promise<KnowledgeDocument> {
  const body = new FormData();
  body.append('file', file);
  const query = options?.background ? '?background=true' : '';
  return apiFetch<KnowledgeDocument>(
    `/admin/knowledge/folders/${folderId}/documents${query}`,
    {
      method: 'POST',
      body,
    },
  );
}

export function removeKnowledgeDocument(documentId: number): Promise<void> {
  return apiFetchNoContent(`/admin/knowledge/documents/${documentId}`, {
    method: 'DELETE',
  });
}

export function saveAdminFolderAccess(
  folderId: number,
  roleIds: number[],
): Promise<void> {
  return apiFetch(`/admin/folders/${folderId}/access`, {
    method: 'PUT',
    body: JSON.stringify({ role_ids: roleIds }),
  });
}

export function listEvents(): Promise<{ events: EventRecord[] }> {
  return apiFetch<{ events: EventRecord[] }>('/events');
}

export function getEvent(eventId: number): Promise<EventRecord> {
  return apiFetch<EventRecord>(`/events/${eventId}`);
}

export function listCreationEventParticipantGroups(): Promise<{
  groups: EventParticipantGroupOption[];
}> {
  return apiFetch('/events/participant-groups');
}

export function searchCreationEventParticipants(
  query: string,
): Promise<{ participants: EventParticipantOption[] }> {
  return apiFetch(
    `/events/participants/search?query=${encodeURIComponent(query)}`,
  );
}

export function createEvent(input: {
  title: string;
  description: string;
  starts_at: string;
  location: string;
  participant_ids: number[];
  participant_role_ids: number[];
}): Promise<EventRecord> {
  return apiFetch<EventRecord>('/events', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateEvent(
  eventId: number,
  input: {
    title: string;
    description: string;
    starts_at: string;
    location: string;
  },
): Promise<EventRecord> {
  return apiFetch<EventRecord>(`/events/${eventId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function deleteEvent(eventId: number): Promise<void> {
  return apiFetchNoContent(`/events/${eventId}`, { method: 'DELETE' });
}

export function searchEventParticipants(
  eventId: number,
  query: string,
): Promise<{ participants: Array<{ id: number; full_name: string; role_name: string }> }> {
  return apiFetch(
    `/events/${eventId}/participants/search?query=${encodeURIComponent(query)}`,
  );
}

export function addEventParticipants(
  eventId: number,
  userIds: number[],
): Promise<{ added_user_ids: number[]; event: EventRecord }> {
  return apiFetch(`/events/${eventId}/participants`, {
    method: 'POST',
    body: JSON.stringify({ user_ids: userIds }),
  });
}

export function removeEventParticipant(
  eventId: number,
  participantId: number,
): Promise<void> {
  return apiFetchNoContent(
    `/events/${eventId}/participants/${participantId}`,
    { method: 'DELETE' },
  );
}

export function addEventReminder(
  eventId: number,
  offsetMinutes: number,
): Promise<{ reminder_id: number; reminders: NonNullable<EventRecord['reminders']> }> {
  return apiFetch(`/events/${eventId}/reminders`, {
    method: 'POST',
    body: JSON.stringify({ offset_minutes: offsetMinutes }),
  });
}

export function removeEventReminder(
  eventId: number,
  reminderId: number,
): Promise<void> {
  return apiFetchNoContent(`/events/${eventId}/reminders/${reminderId}`, {
    method: 'DELETE',
  });
}

export function listNotifications(): Promise<{
  notifications: Array<{
    id: number;
    type: string;
    title: string;
    body: string | null;
    target: string | null;
    is_read: boolean;
    created_at: string;
    event_starts_at: string | null;
  }>;
}> {
  return apiFetch('/notifications');
}

export function getNotificationConfig(): Promise<{
  toast_repeat_minutes: number;
}> {
  return apiFetch('/notifications/config');
}

export function markNotificationRead(notificationId: number): Promise<void> {
  return apiFetchNoContent(`/notifications/${notificationId}/read`, {
    method: 'PATCH',
  });
}

export function markAllNotificationsRead(): Promise<void> {
  return apiFetchNoContent('/notifications/read-all', { method: 'PATCH' });
}

export function deleteNotification(notificationId: number): Promise<void> {
  return apiFetchNoContent(`/notifications/${notificationId}`, { method: 'DELETE' });
}

export function requestAccountReactivation(message: string): Promise<{ request_id: number }> {
  return apiFetch('/accounts/reactivation-request', {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}

export function changeAccountPassword(input: {
  current_password: string;
  new_password: string;
  confirmation: string;
}): Promise<{ status: string }> {
  return apiFetch('/accounts/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function resetPassword(input: {
  code: string;
  new_password: string;
  confirmation: string;
}): Promise<{ status: string }> {
  return apiFetch('/accounts/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listAdminUsers(search = ''): Promise<AdminUserRecord[]> {
  return apiFetch(`/admin/users?search=${encodeURIComponent(search)}`);
}

export function assignAdminUserRole(userId: number, roleId: number): Promise<void> {
  return apiFetch(`/admin/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role_id: roleId }),
  });
}

export function deleteAdminUser(userId: number): Promise<void> {
  return apiFetchNoContent(`/admin/users/${userId}`, { method: 'DELETE' });
}

export function restoreAdminUser(userId: number): Promise<void> {
  return apiFetch(`/admin/users/${userId}/restore`, { method: 'POST' });
}

export function reactivateAdminUser(userId: number): Promise<void> {
  return apiFetch(`/admin/users/${userId}/reactivate`, { method: 'POST' });
}

export function listAdminReactivations(): Promise<Array<{
  user_id: number;
  full_name: string;
  email: string;
  deactivated_at: string | null;
  request_id: number | null;
  message: string | null;
  requested_at: string | null;
}>> {
  return apiFetch('/admin/reactivations');
}

export function decideAdminReactivation(
  requestId: number,
  approve: boolean,
): Promise<void> {
  return apiFetch(`/admin/reactivations/${requestId}/decision`, {
    method: 'POST',
    body: JSON.stringify({ approve }),
  });
}

export function listAdminRoles(): Promise<AdminRoleRecord[]> {
  return apiFetch('/admin/roles');
}

export function getAdminRole(roleId: number): Promise<AdminRoleRecord> {
  return apiFetch(`/admin/roles/${roleId}`);
}

export function createAdminRole(input: {
  name: string;
  can_manage_calendar: boolean;
  folder_ids: number[];
}): Promise<{ role_id: number }> {
  return apiFetch('/admin/roles', { method: 'POST', body: JSON.stringify(input) });
}

export function updateAdminRole(
  roleId: number,
  input: { name: string; can_manage_calendar: boolean; folder_ids: number[] },
): Promise<void> {
  return apiFetch(`/admin/roles/${roleId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function deleteAdminRole(roleId: number): Promise<void> {
  return apiFetchNoContent(`/admin/roles/${roleId}`, { method: 'DELETE' });
}

export function getAdminAccountPolicy(): Promise<{
  validity_value: number;
  validity_unit: 'days' | 'weeks' | 'months';
  auto_deactivate: boolean;
}> {
  return apiFetch('/admin/account-policy');
}

export function saveAdminAccountPolicy(input: {
  validity_value: number;
  validity_unit: 'days' | 'weeks' | 'months';
  auto_deactivate: boolean;
}): Promise<void> {
  return apiFetch('/admin/account-policy', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function getAdminModelConfig(): Promise<{
  model_name: string;
  temperature: number;
  top_p: number;
  repeat_penalty: number;
  max_tokens: number;
  confidence_threshold: number;
}> {
  return apiFetch('/admin/model-config');
}

export function saveAdminModelConfig(input: {
  model_name: string;
  temperature: number;
  top_p: number;
  repeat_penalty: number;
  max_tokens: number;
  confidence_threshold: number;
}): Promise<void> {
  return apiFetch('/admin/model-config', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function getAdminFaq(): Promise<{ questions: string[] }> {
  return apiFetch('/admin/faq');
}

export function saveAdminFaq(questions: string[]): Promise<void> {
  return apiFetch('/admin/faq', {
    method: 'PUT',
    body: JSON.stringify({ questions }),
  });
}

export function getChatFaq(): Promise<string[]> {
  return apiFetch<string[]>('/chat/faq');
}

export function getReport(reportId: number): Promise<ApiReport> {
  return apiFetch<ApiReport>(`/reports/${reportId}`);
}

export function reviseReport(
  reportId: number,
  instruction: string,
): Promise<ApiReport> {
  return apiFetch<ApiReport>(`/reports/${reportId}/revise`, {
    method: 'POST',
    body: JSON.stringify({ instruction }),
  });
}

export async function downloadReport(
  reportId: number,
  format: 'PDF' | 'Excel',
): Promise<void> {
  const response = await apiResponse(
    `/reports/${reportId}/export?format=${encodeURIComponent(format)}`,
  );
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${reportId}.${format === 'PDF' ? 'pdf' : 'xlsx'}`;
  link.click();
  URL.revokeObjectURL(url);
}

// Private file management (file analysis)
export interface PrivateFile {
  file_id: number;
  conversation_id: number | null;
  filename: string;
  size_bytes: number;
  page_count: number | null;
  uploaded_at: string;
}

export interface ListFilesResponse {
  files: PrivateFile[];
}

export interface FileAnalysisRequest {
  action: 'summarize' | 'key_points' | 'question' | 'report';
  instruction: string;
  conversation_id?: number;
}

export interface FileAnalysisResult {
  conversation_id: number;
  file_id: number;
  message_id: number;
  name: string;
  question: string;
  generated_answer: string;
  answer: string;
  sources: Array<{
    title?: string;
    page?: number;
    doc_id?: number | null;
    file_id?: number | null;
  }>;
  status: string;
  report?: ApiReport | null;
}

export function listPrivateFiles(conversationId?: number): Promise<ListFilesResponse> {
  const params = conversationId ? `conversation_id=${conversationId}` : '';
  return apiFetch<ListFilesResponse>(`/files?${params}`);
}

export function uploadPrivateFile(
  file: File,
  conversationId?: number,
): Promise<{ file_id: number; status: string; filename: string; size_bytes: number; conversation_id?: number }> {
  const body = new FormData();
  body.append('file', file);
  if (conversationId !== undefined) {
    body.append('conversation_id', String(conversationId));
  }
  return apiFetch<{ file_id: number; status: string; filename: string; size_bytes: number; conversation_id?: number }>(
    '/files/upload',
    { method: 'POST', body },
  );
}

export function deletePrivateFile(fileId: number): Promise<void> {
  return apiFetchNoContent(`/files/${fileId}`, { method: 'DELETE' });
}

function filenameFromContentDisposition(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback;
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // fall through to quoted filename
    }
  }
  const plainMatch = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(
    header,
  );
  const raw = (plainMatch?.[1] ?? plainMatch?.[2] ?? '').trim();
  return raw || fallback;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function downloadRoleDocument(
  documentId: number,
  fallbackFilename?: string,
): Promise<void> {
  const response = await apiResponse(`/documents/${documentId}/download`);
  const blob = await response.blob();
  const filename = filenameFromContentDisposition(
    response.headers.get('Content-Disposition'),
    fallbackFilename || `document-${documentId}`,
  );
  triggerBrowserDownload(blob, filename);
}

export function downloadPrivateFile(fileId: number): Promise<{ filename: string; content: Blob }> {
  return apiFetch<{ filename: string; content: string }>(`/files/${fileId}/download`, { method: 'GET' })
    .then(response => {
      const binary = atob(response.content);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      return {
        filename: response.filename,
        content: new Blob([bytes], { type: 'application/octet-stream' }),
      };
    });
}

export async function triggerPrivateFileDownload(
  fileId: number,
  fallbackFilename?: string,
): Promise<void> {
  const { filename, content } = await downloadPrivateFile(fileId);
  triggerBrowserDownload(content, filename || fallbackFilename || `fichier-${fileId}`);
}

export function analyzePrivateFile(
  fileId: number,
  req: FileAnalysisRequest,
): Promise<FileAnalysisResult> {
  return apiFetch<FileAnalysisResult>(`/files/${fileId}/analyze`, {
    method: 'POST',
    body: JSON.stringify(req),
  });
}
