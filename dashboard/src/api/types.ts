export interface EmployeeProfile {
  id: number;
  name: string;
  code: string;
}

export interface UserProfile {
  id: number;
  username: string;
  role: string;
  employee: EmployeeProfile | null;
  department_id: number | null;
  permissions: string[];
}

export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: UserProfile;
}

/** A device/session row from `GET /auth/sessions` (AGENT.md §3). */
export interface DashboardKpis {
  orders: number;
  orders_open: number;
  pending_tasks: number;
  delayed_orders: number;
  as_of: string;
}

export interface DepartmentStatus {
  code: string;
  name: string;
  open_tasks: number;
  total_tasks: number;
  status: 'attention' | 'normal';
}

export interface EmployeeDashboardStats {
  total: number;
  by_department: { dept_code: string; dept_name: string; count: number }[];
  by_role: { role_code: string; role_name: string; count: number }[];
  trend: { month: string; headcount: number }[];
}

export interface Activity {
  at: string;
  actor: string;
  action: string;
  entity_type: string;
  entity_ref: string | null;
}

export type TaskStatus = 'open' | 'in_progress' | 'done' | 'cancelled';

export interface Task {
  id: number;
  type: string;
  title: string;
  description: string | null;
  source_ref: string | null;
  priority: string;
  status: TaskStatus;
  due_date: string | null;
  assigned_to: number | null;
  department_id: number | null;
}

export interface Notification {
  id: number;
  title: string;
  body: string | null;
  priority: string;
  entity_type: string | null;
  entity_ref: string | null;
  read: boolean;
  created_at: string;
}

export interface Department {
  id: number;
  code: string;
  name: string;
  active: boolean;
}

export interface Employee {
  id: number;
  code: string;
  name: string;
  department_id: number | null;
  active: boolean;
}

export type EmployeeImportStatus = 'created' | 'updated' | 'failed';

export interface EmployeeImportRow {
  row: number;
  employee_code: string;
  status: EmployeeImportStatus;
  detail: string;
  /** Present only when the row also provisioned a mobile login. */
  username?: string;
  password?: string;
  role_code?: string;
}

export interface EmployeeImportResult {
  ok: boolean;
  rows: number;
  employees_created: number;
  employees_updated: number;
  accounts_created: number;
  failed: number;
  /** Credentials are returned exactly once -- the server never stores them in clear. */
  accounts: EmployeeImportRow[];
  results: EmployeeImportRow[];
}

export interface Role {
  id: number;
  code: string;
  name: string;
}

export interface RolePermissions {
  role: string;
  permissions: string[];
}

export interface CreatedUser {
  id: number;
  username: string;
  employee_id: number | null;
  role_id: number;
  active: boolean;
}

export interface User {
  id: number;
  username: string;
  employee_id: number | null;
  role_code: string;
  active: boolean;
}

export interface AuditEntry {
  at: string;
  actor: string;
  action: string;
  entity_type: string;
  entity_ref: string | null;
  before: string | null;
  after: string | null;
  ip: string | null;
}

export interface SearchResult {
  kind: string;
  label: string;
  ref: string;
  page:
    | 'dashboard'
    | 'tasks'
    | 'admin'
    | 'admin';
}

export interface SearchResponse {
  q: string;
  results: SearchResult[];
}

// ── Manufacturing spine (ported from manatec) ──────────────────────────────

export type ExpenseStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export interface ExpenseClaim {
  id: number;
  claim_no: string;
  employee_id: number;
  employee_code: string | null;
  employee_name: string | null;
  department_id: number | null;
  category: string;
  amount: number;
  currency: string;
  expense_date: string;
  description: string;
  receipt_note: string;
  status: ExpenseStatus;
  status_label: string;
  decided_note: string;
  created_at: string;
  decided_at: string | null;
}

export type OvertimeStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export interface OvertimeRequestRow {
  id: number;
  req_no: string;
  employee_id: number;
  employee_code: string | null;
  employee_name: string | null;
  department_id: number | null;
  work_date: string;
  minutes: number;
  reason: string;
  status: OvertimeStatus;
  status_label: string;
  decided_note: string;
  created_at: string;
  decided_at: string | null;
}

export type HelpdeskStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export interface HelpdeskTicket {
  id: number;
  ticket_no: string;
  employee_id: number;
  employee_code: string | null;
  employee_name: string | null;
  department_name: string | null;
  category: string;
  subject: string;
  description: string;
  priority: string;
  status: HelpdeskStatus;
  status_label: string;
  assigned_to: number | null;
  assigned_name: string | null;
  resolution: string;
  created_at: string;
  updated_at: string | null;
  resolved_at: string | null;
}

export interface DirectoryEntry {
  employee_id: number;
  code: string;
  name: string;
  department_id: number | null;
  department_name: string | null;
  email: string | null;
  phone: string | null;
  username: string | null;
  role: string | null;
}

// ── TRAINING & FEEDBACK ──────────────────────────────────────────────────

export interface FeedbackQuestion {
  id: string;
  question: string;
  type: 'rating' | 'text' | 'choice' | 'boolean';
  required: boolean;
  options: string[];
}

export interface TrainingSession {
  id: number;
  title: string;
  topic: string;
  trainer_name: string;
  scheduled_at: string;
  duration_minutes: number;
  location: string;
  attendee_codes: string[];
  status: string;
  notes: string;
  created_by: number | null;
  created_at: string;
  version: number;
}

export interface TrainingFeedbackForm {
  id: number;
  session_id: number;
  title: string;
  instructions: string;
  questions: FeedbackQuestion[];
  is_published: boolean;
  created_by: number | null;
  created_at: string;
  published_at: string | null;
}

export interface TrainingFeedbackPending {
  form_id: number;
  session_id: number;
  title: string;
  instructions: string;
  questions: FeedbackQuestion[];
  session_title: string;
  session_topic: string;
  scheduled_at: string;
}

export interface TrainingFeedbackSubmitBody {
  form_id: number;
  session_id: number;
  answers: Record<string, string | number | boolean>;
}

export interface TrainingFeedbackResponse {
  id: number;
  form_id: number;
  session_id: number;
  employee_id: number;
  answers: Record<string, string | number | boolean>;
  submitted_at: string;
  version: number;
}