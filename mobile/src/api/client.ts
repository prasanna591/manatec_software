import { Platform } from 'react-native';
import { API_BASE } from '../config';

export const IS_WEB = Platform.OS === 'web';
import type {
  AttendanceRegularization,
  AttendanceRow,
  AttendanceSummary,
  ChatConversation,
  ChatMessage,
  CompanyNotice,
  DashboardOverview,
  DirectoryEntry,
  DocumentItem,
  ExpenseClaim,
  GuestVisit,
  HelpdeskTicket,
  Holiday,
  LeaveBalanceItem,
  LeaveRequest,
  LoginResponse,
  MySchedule,
  Notification,
  OvertimeRequest,
  RegularizationsResponse,
  Roster,
  SearchResponse,
  Task,
  TaskAttachment,
  TaskStatus,
  TrainingFeedbackPending,
  TrainingFeedbackResponse,
  TrainingFeedbackSubmitBody,
  UploadFileRef,
  UserProfile,
  Visit,
  VisitCloseBody,
  VisitCreateBody,
  VisitStatus,
  VisitSummary,
} from './types';

/** Stable error codes from backend/app/errors.py (AGENT.md §6). */
export type ApiErrorCode =
  | 'VALIDATION'
  | 'UNAUTH'
  | 'DENIED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SERVER'
  | 'UNAVAILABLE'
  | 'NETWORK'
  | 'TIMEOUT';

const STATUS_CODE_MAP: Record<number, ApiErrorCode> = {
  0: 'NETWORK',
  400: 'VALIDATION',
  401: 'UNAUTH',
  403: 'DENIED',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION',
  429: 'RATE_LIMITED',
  500: 'SERVER',
  503: 'UNAVAILABLE',
};

export class ApiError extends Error {
  status: number;
  code: ApiErrorCode;
  requiredPermission?: string;
  current?: unknown;
  retryable: boolean;

  constructor(
    status: number,
    message: string,
    options: { code?: string; requiredPermission?: string; current?: unknown; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = (options.code as ApiErrorCode) ?? STATUS_CODE_MAP[status] ?? 'SERVER';
    this.requiredPermission = options.requiredPermission;
    this.current = options.current;
    this.retryable = options.retryable ?? false;
  }
}

const REQUEST_TIMEOUT_MS = 8000;

async function fetchWithTimeout(path: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, signal: controller.signal });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new ApiError(0, `Server timed out at ${API_BASE}`, { code: 'TIMEOUT' });
    }
    throw new ApiError(0, `Cannot reach the server at ${API_BASE}`, { code: 'NETWORK' });
  } finally {
    clearTimeout(timer);
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
let onTokensRefreshed: ((access: string, refresh: string) => void) | null = null;
let refreshInFlight: Promise<boolean> | null = null;

/**
 * Why the last refresh attempt failed, so the auth shell can tell a transient
 * network drop (serve the cached session) from a dead token (sign out). `null`
 * after a success.
 */
let lastRefreshFailure: 'network' | 'auth' | null = null;

export function getLastRefreshFailure(): 'network' | 'auth' | null {
  return lastRefreshFailure;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function setRefreshToken(token: string | null): void {
  refreshToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

/** Registered by AuthProvider so any 401 drops the session exactly once. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

/** Registered by AuthProvider so a refreshed access token reaches SecureStore. */
export function setTokenRefreshHandler(
  handler: ((access: string, refresh: string) => void) | null,
): void {
  onTokensRefreshed = handler;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Dependency-free base64 decode (Hermes has no atob on every platform). */
function base64Decode(input: string): string {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/');
  let bits = 0;
  let byte = 0;
  let out = '';
  for (const ch of clean) {
    const idx = B64.indexOf(ch);
    if (idx === -1) continue;
    byte = (byte << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((byte >> bits) & 0xff);
    }
  }
  return out;
}

/** Seconds until the access token expires; Infinity when unknown. */
function secondsUntilExpiry(token: string): number {
  const parts = token.split('.');
  if (parts.length !== 3) return Infinity;
  try {
    const claims = JSON.parse(base64Decode(parts[1]));
    if (typeof claims?.exp !== 'number') return Infinity;
    return claims.exp - Math.floor(Date.now() / 1000);
  } catch {
    return Infinity;
  }
}

/**
 * Swap the short-lived access token for a fresh pair using the refresh token
 * (backend `POST /auth/refresh`). The server **rotates** the refresh token on
 * every call, so the new one must be persisted or the next refresh presents a
 * retired token and trips reuse detection. Concurrent callers share one
 * request, and a failure is not retried, so a dead refresh token cannot loop.
 */
async function refreshAccessToken(): Promise<boolean> {
  if (!refreshToken) {
    lastRefreshFailure = 'auth';
    return false;
  }
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetchWithTimeout('/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        if (!res.ok) {
          // 5xx/503 is the server being unreachable-ish; anything else (401)
          // means the refresh token itself is no longer valid.
          lastRefreshFailure = res.status >= 500 ? 'network' : 'auth';
          return false;
        }
        const body = (await res.json()) as { access_token?: string; refresh_token?: string };
        if (!body.access_token) {
          lastRefreshFailure = 'auth';
          return false;
        }
        accessToken = body.access_token;
        if (body.refresh_token) refreshToken = body.refresh_token;
        onTokensRefreshed?.(body.access_token, refreshToken as string);
        lastRefreshFailure = null;
        return true;
      } catch {
        // fetch threw: DNS/timeout/connection refused — treat as offline.
        lastRefreshFailure = 'network';
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

type ErrorEnvelope = {
  detail?: string | Array<{ msg?: string }>;
  error?: {
    code?: string;
    message?: string;
    required_permission?: string;
    current?: unknown;
    retryable?: boolean;
  };
};

/**
 * Read the standard API error envelope (AGENT.md §6) with graceful fallback
 * to the legacy `{detail}` string shape used by older endpoints.
 */
async function parseError(res: Response): Promise<ApiError> {
  let body: ErrorEnvelope | undefined;
  try {
    body = (await res.json()) as ErrorEnvelope;
  } catch {
    body = undefined;
  }
  const message =
    typeof body?.error?.message === 'string' && body.error.message
      ? body.error.message
      : typeof body?.detail === 'string'
        ? body.detail
        : Array.isArray(body?.detail) && body.detail[0]?.msg
          ? body.detail[0].msg
          : res.statusText || `HTTP ${res.status}`;
  return new ApiError(res.status, message, {
    code: body?.error?.code,
    requiredPermission: body?.error?.required_permission,
    current: body?.error?.current,
    retryable: body?.error?.retryable,
  });
}

/** Refresh this far ahead of the real expiry so a request never races the clock. */
const REFRESH_LEEWAY_SECONDS = 120;

function newIdempotencyKey(): string {
  const c: any = (globalThis as any).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function request<T>(path: string, init: RequestInit = {}, isRetry = false, idemKey?: string): Promise<T> {
  // Proactive: renew before the token dies rather than after a 401.
  if (!isRetry && accessToken && secondsUntilExpiry(accessToken) <= REFRESH_LEEWAY_SECONDS) {
    await refreshAccessToken();
  }

  const method = (init.method ?? 'GET').toUpperCase();
  const key = idemKey ?? (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !isRetry ? newIdempotencyKey() : undefined);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  // FormData bodies must keep the runtime-generated multipart boundary.
  if (init.body && typeof init.body === 'string') headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (key) headers['Idempotency-Key'] = key;

  const res: Response = await fetchWithTimeout(path, { ...init, headers });

  // Reactive fallback for a token revoked server-side before its exp.
  let refreshFailure: 'network' | 'auth' | null = null;
  if (res.status === 401 && !isRetry && refreshToken) {
    if (await refreshAccessToken()) return request<T>(path, init, true, key);
    refreshFailure = lastRefreshFailure;
  }

  if (!res.ok) {
    // A dead token drops the session to the login screen. A refresh that
    // failed because the API is unreachable must keep the offline session.
    if (res.status === 401 && onUnauthorized && refreshFailure !== 'network') {
      onUnauthorized();
    }
    throw await parseError(res);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  async login(username: string, password: string): Promise<LoginResponse> {
    const body = new URLSearchParams({ username, password, grant_type: 'password' });
    const res = await fetchWithTimeout('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as LoginResponse;
  },

  /** Exposed for tests/debug; `request()` already refreshes transparently. */
  refresh: () => refreshAccessToken(),

  /**
   * Guarantee a usable access token, refreshing from the stored refresh token
   * when the access one is missing or within the expiry leeway.
   */
  async ensureAccessToken(): Promise<boolean> {
    if (accessToken && secondsUntilExpiry(accessToken) > REFRESH_LEEWAY_SECONDS) return true;
    return refreshAccessToken();
  },

  me: () => request<UserProfile>('/auth/me'),

  /**
   * Revoke the current session server-side, then the caller clears local
   * tokens. Best-effort: a network failure must never block sign-out.
   */
  async logout(refresh?: string | null): Promise<void> {
    try {
      await fetchWithTimeout('/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ refresh_token: refresh ?? refreshToken ?? '' }),
      });
    } catch {
      // ignore — local session is cleared regardless
    }
  },

  /** Revoke every session for this user on all devices (AGENT.md §3). */
  logoutAll: () => request<{ ok: boolean; revoked: number }>('/auth/logout-all', { method: 'POST' }),

  dashboardOverview: () => request<DashboardOverview>('/dashboard/overview'),

  myTasks: () => request<Task[]>('/tasks/my'),

  setTaskStatus: (id: number, status: TaskStatus) =>
    request<Task>(`/tasks/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),

  notifications: (unreadOnly = false) =>
    request<Notification[]>(`/notifications/my?unread_only=${unreadOnly}`),

  unreadCount: () => request<{ unread: number }>('/notifications/unread-count'),

  markRead: (id: number) =>
    request<{ ok: boolean }>(`/notifications/${id}/read`, { method: 'POST' }),

  // ── HR common app ────────────────────────────────────────────────────────
  attendanceToday: () => request<AttendanceRow>('/attendance/today'),
  attendanceMe: () => request<AttendanceRow[]>('/attendance/me'),
  attendanceSummary: (month?: string) =>
    request<AttendanceSummary>(`/attendance/summary${month ? `?month=${month}` : ''}`),
  attendanceRoster: (date?: string) =>
    request<Roster>(`/attendance/roster${date ? `?for_date=${date}` : ''}`),
  attendanceCheckIn: () => request<AttendanceRow>('/attendance/check-in', { method: 'POST' }),
  attendanceCheckOut: () => request<AttendanceRow>('/attendance/check-out', { method: 'POST' }),
  attendanceRegularizations: () =>
    request<RegularizationsResponse>('/attendance/regularizations'),
  attendanceRegularize: (body: {
    work_date: string;
    check_in?: string | null;
    check_out?: string | null;
    reason: string;
  }) =>
    request<AttendanceRegularization>('/attendance/regularize', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  attendanceRegularizationApprove: (id: number, note = '') =>
    request<AttendanceRegularization>(`/attendance/regularizations/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  attendanceRegularizationReject: (id: number, note = '') =>
    request<AttendanceRegularization>(`/attendance/regularizations/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),

  holidays: (year?: number) =>
    request<Holiday[]>(`/holidays${year ? `?year=${year}` : ''}`),
  holidayCreate: (body: { name: string; date: string; kind?: string; note?: string }) =>
    request<Holiday>('/holidays', { method: 'POST', body: JSON.stringify(body) }),
  holidayDelete: (id: number) =>
    request<void>(`/holidays/${id}`, { method: 'DELETE' }),

  mySchedule: (days = 14) => request<MySchedule>(`/shifts/me?days=${days}`),

  leaveBalances: () => request<{ year: number; items: LeaveBalanceItem[] }>('/leave/balances'),
  leaveMy: () => request<LeaveRequest[]>('/leave/me'),
  leaveApprovals: () => request<LeaveRequest[]>('/leave/approvals'),
  leaveApply: (body: { leave_type: string; from_date: string; to_date: string; reason?: string }) =>
    request<LeaveRequest>('/leave/apply', { method: 'POST', body: JSON.stringify(body) }),
  leaveCancel: (id: number) =>
    request<LeaveRequest>(`/leave/${id}/cancel`, { method: 'POST' }),
  leaveApprove: (id: number, note = '') =>
    request<LeaveRequest>(`/leave/${id}/approve`, { method: 'POST', body: JSON.stringify({ note }) }),
  leaveReject: (id: number, note = '') =>
    request<LeaveRequest>(`/leave/${id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }),

  expensesMe: () => request<ExpenseClaim[]>('/expenses/me'),
  expensesApprovals: () => request<ExpenseClaim[]>('/expenses/approvals'),
  expenseCreate: (body: {
    category: string;
    amount: number;
    expense_date: string;
    description: string;
    receipt_note?: string;
  }) => request<ExpenseClaim>('/expenses', { method: 'POST', body: JSON.stringify(body) }),
  expenseApprove: (id: number, note = '') =>
    request<ExpenseClaim>(`/expenses/${id}/approve`, { method: 'POST', body: JSON.stringify({ note }) }),
  expenseReject: (id: number, note = '') =>
    request<ExpenseClaim>(`/expenses/${id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }),
  expenseCancel: (id: number) =>
    request<ExpenseClaim>(`/expenses/${id}/cancel`, { method: 'POST' }),

  overtimeMe: () => request<OvertimeRequest[]>('/overtime/me'),
  overtimeApprovals: () => request<OvertimeRequest[]>('/overtime/approvals'),
  overtimeCreate: (body: { work_date: string; minutes: number; reason: string }) =>
    request<OvertimeRequest>('/overtime', { method: 'POST', body: JSON.stringify(body) }),
  overtimeApprove: (id: number, note = '') =>
    request<OvertimeRequest>(`/overtime/${id}/approve`, { method: 'POST', body: JSON.stringify({ note }) }),
  overtimeReject: (id: number, note = '') =>
    request<OvertimeRequest>(`/overtime/${id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }),
  overtimeCancel: (id: number) =>
    request<OvertimeRequest>(`/overtime/${id}/cancel`, { method: 'POST' }),

  helpdeskMe: () => request<HelpdeskTicket[]>('/helpdesk/me'),
  helpdeskQueue: () => request<HelpdeskTicket[]>('/helpdesk/queue'),
  helpdeskCreate: (body: {
    category: string;
    subject: string;
    description: string;
    priority: string;
  }) => request<HelpdeskTicket>('/helpdesk', { method: 'POST', body: JSON.stringify(body) }),
  helpdeskStart: (id: number) =>
    request<HelpdeskTicket>(`/helpdesk/${id}/start`, { method: 'POST' }),
  helpdeskResolve: (id: number, resolution: string) =>
    request<HelpdeskTicket>(`/helpdesk/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution }),
    }),
  helpdeskClose: (id: number) =>
    request<HelpdeskTicket>(`/helpdesk/${id}/close`, { method: 'POST' }),

  directory: (q = '', departmentId?: number | null) => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (departmentId != null) qs.set('department_id', String(departmentId));
    const suffix = qs.toString();
    return request<DirectoryEntry[]>(`/directory${suffix ? `?${suffix}` : ''}`);
  },

  guests: (status?: string) => request<GuestVisit[]>(`/guests${status ? `?status_filter=${status}` : ''}`),
  guestRegister: (body: {
    visitor_name: string;
    phone?: string;
    purpose?: string;
    host_name?: string;
    department_name?: string;
    vehicle_no?: string;
  }) => request<GuestVisit>('/guests', { method: 'POST', body: JSON.stringify(body) }),
  guestAdmit: (id: number) => request<GuestVisit>(`/guests/${id}/admit`, { method: 'POST' }),
  guestCheckout: (id: number) => request<GuestVisit>(`/guests/${id}/checkout`, { method: 'POST' }),

  notices: () => request<CompanyNotice[]>('/announcements'),
  postNotice: (body: { title: string; body: string }) =>
    request<CompanyNotice>('/announcements', { method: 'POST', body: JSON.stringify(body) }),



  // ── COMMON · visits (any employee may raise one) ──────────────────────
  visits: (params: { status?: string; visit_type?: string; scope?: 'open' | 'mine' | 'all' } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status_filter', params.status);
    if (params.visit_type) qs.set('visit_type', params.visit_type);
    if (params.scope) qs.set('scope', params.scope);
    const s = qs.toString();
    return request<Visit[]>(`/visits${s ? `?${s}` : ''}`);
  },

  visitSummary: () => request<VisitSummary>('/visits/summary'),

  visit: (id: number) => request<Visit>(`/visits/${id}`),

  createVisit: (body: VisitCreateBody) =>
    request<Visit>('/visits', { method: 'POST', body: JSON.stringify(body) }),

  /** `to` must be one of the visit's `valid_transitions`; the API rejects anything else. */
  moveVisit: (id: number, to: VisitStatus, note = '') =>
    request<Visit>(`/visits/${id}/status`, { method: 'POST', body: JSON.stringify({ status: to, note }) }),

  addVisitNote: (id: number, body: string) =>
    request<{ id: number; body: string; created_at: string }>(`/visits/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),

  closeVisit: (id: number, body: VisitCloseBody) =>
    request<Visit>(`/visits/${id}/close`, { method: 'POST', body: JSON.stringify(body) }),

  /** Buyer/visitor tracking. 403 without the `BuyerTracking` module. */
  buyerTracking: () => request<Visit[]>('/visits/buyers/tracking'),

  search: (query: string) => {
    const q = new URLSearchParams({ q: query });
    return request<SearchResponse>(`/search?${q.toString()}`);
  },

  // ── TRAINING & FEEDBACK ────────────────────────────────────────────────
  pendingTrainingFeedback: () => request<TrainingFeedbackPending[]>('/training/feedback/pending'),
  submitTrainingFeedback: (body: TrainingFeedbackSubmitBody) =>
    request<TrainingFeedbackResponse>('/training/feedback/submit', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // ── PUSH / DOCUMENTS / CHAT / TASK ATTACHMENTS ─────────────────────────
  registerPushToken: (token: string, platform?: string) =>
    request<{ ok: boolean }>('/push/token', {
      method: 'POST',
      body: JSON.stringify({ token, platform: platform ?? null }),
    }),
  unregisterPushToken: (token: string) =>
    request<{ ok: boolean }>('/push/token', {
      method: 'DELETE',
      body: JSON.stringify({ token }),
    }),

  documents: (category?: string) =>
    request<DocumentItem[]>(`/documents${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  uploadDocument: (file: UploadFileRef, opts: { title?: string; category?: string; isPublic?: boolean } = {}) => {
    const form = new FormData();
    form.append('file', file as unknown as Blob);
    if (opts.title) form.append('title', opts.title);
    if (opts.category) form.append('category', opts.category);
    form.append('is_public', String(!!opts.isPublic));
    return request<DocumentItem>('/documents', { method: 'POST', body: form });
  },
  deleteDocument: (id: number) => request<{ ok: boolean }>(`/documents/${id}`, { method: 'DELETE' }),
  documentDownloadPath: (id: number) => `/documents/${id}/download`,

  chatConversations: () => request<ChatConversation[]>('/chat/conversations'),
  chatThread: (userId: number) => request<ChatMessage[]>(`/chat/conversations/${userId}/messages`),
  sendChatMessage: (recipientId: number, body: string) =>
    request<ChatMessage>('/chat/messages', {
      method: 'POST',
      body: JSON.stringify({ recipient_id: recipientId, body }),
    }),

  taskAttachments: (taskId: number) => request<TaskAttachment[]>(`/tasks/${taskId}/attachments`),
  uploadTaskAttachment: (taskId: number, file: UploadFileRef) => {
    const form = new FormData();
    form.append('file', file as unknown as Blob);
    return request<TaskAttachment>(`/tasks/${taskId}/attachments`, { method: 'POST', body: form });
  },
  deleteTaskAttachment: (taskId: number, attachmentId: number) =>
    request<{ ok: boolean }>(`/tasks/${taskId}/attachments/${attachmentId}`, { method: 'DELETE' }),
  taskAttachmentDownloadPath: (taskId: number, attachmentId: number) =>
    `/tasks/${taskId}/attachments/${attachmentId}/download`,
};
