export interface EmployeeProfile {
  id: number;
  name: string;
  code: string;
}

/**
 * A workflow move the server accepts from the current state (AGENT.md §4).
 * Clients render buttons only from this list and gate them on
 * `required_permission`.
 */
export interface WorkflowTransition {
  action: string;
  label: string;
  target_status: string;
  required_permission: string;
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

export interface DashboardKpis {
  orders: number;
  orders_open: number;
  pending_tasks: number;
  delayed_orders: number;
  as_of: string;
}

export interface DashboardOverview {
  kpis: DashboardKpis;
}

/** Headcount rollup returned by `GET /dashboard/employees`. */
export interface DashboardEmployees {
  total: number;
  by_department: { dept_code: string; dept_name: string; count: number }[];
  by_role: { role_code: string; role_name: string; count: number }[];
  trend: { month: string; headcount: number }[];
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

// ── HR common app (attendance / leave / guests / notices) ────────────────

export type AttendanceStatus =
  | 'absent'
  | 'present'
  | 'checked_out'
  | 'late'
  | 'early_out';

export interface AttendanceRow {
  id: number | null;
  work_date: string;
  shift_id: number | null;
  shift_code: string | null;
  shift_name: string | null;
  scheduled_in: string | null;
  scheduled_out: string | null;
  check_in: string | null;
  check_out: string | null;
  late_minutes: number;
  early_out_minutes: number;
  overtime_minutes: number;
  note: string;
  source: string;
  bio_device_id: string | null;
  minutes: number | null;
  status: AttendanceStatus;
}

export interface AttendanceSummary {
  month: string;
  from_date: string;
  to_date: string;
  working_days: number;
  present_days: number;
  late_days: number;
  early_out_days: number;
  overtime_minutes: number;
  total_minutes: number;
  holidays: { date: string; name: string }[];
}

export type RegularizationStatus = 'pending' | 'approved' | 'rejected';

export interface AttendanceRegularization {
  id: number;
  employee_id: number;
  employee_code: string | null;
  employee_name: string | null;
  department_id: number | null;
  work_date: string;
  requested_in: string | null;
  requested_out: string | null;
  reason: string;
  status: RegularizationStatus;
  status_label: string;
  decided_note: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface RegularizationsResponse {
  can_approve: boolean;
  mine: AttendanceRegularization[];
  approvals: AttendanceRegularization[];
}

export interface Holiday {
  id: number;
  name: string;
  date: string;
  kind: 'public' | 'festival' | 'optional' | string;
  note: string;
}

export interface MyScheduleShift {
  id: number;
  code: string;
  name: string;
  start_time: string;
  end_time: string;
  is_night_shift: boolean;
}

export interface MyScheduleDay {
  date: string;
  weekday: string;
  is_holiday: boolean;
  holiday_name: string | null;
  is_off: boolean;
  shift: MyScheduleShift | null;
  scheduled_in: string | null;
  scheduled_out: string | null;
  attendance: {
    status: string;
    check_in: string | null;
    check_out: string | null;
  } | null;
}

export interface MySchedule {
  from_date: string;
  to_date: string;
  days: MyScheduleDay[];
}

export interface RosterRow {
  employee_id: number;
  code: string;
  name: string;
  attendance: AttendanceRow | null;
}

export interface Roster {
  dept: string | null;
  date: string;
  rows: RosterRow[];
}

export type LeaveStatus = 'pending_dept' | 'pending_hr' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveBalanceItem {
  leave_type: 'casual' | 'sick' | 'earned' | 'other';
  allocated: number;
  used: number;
  available: number;
}

export interface LeaveRequest {
  id: number;
  employee_id: number;
  employee_name: string | null;
  department_id: number | null;
  leave_type: string;
  from_date: string;
  to_date: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  status_label: string;
  decided_note: string | null;
  created_at: string;
}

// ── HR self-service: expenses, overtime, helpdesk, directory ───────────────

export const EXPENSE_CATEGORIES = ['travel', 'food', 'medical', 'office', 'fuel', 'other'] as const;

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

export interface OvertimeRequest {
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
export type HelpdeskPriority = 'low' | 'normal' | 'high' | 'urgent';

export const HELPDESK_CATEGORIES = ['it', 'hr', 'facilities', 'admin', 'other'] as const;
export const HELPDESK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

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
  priority: HelpdeskPriority;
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

export type GuestStatus = 'pending' | 'admitted' | 'checked_out' | 'cancelled';

export interface GuestVisit {
  id: number;
  visit_no: string;
  visitor_name: string;
  phone: string;
  purpose: string;
  host_name: string;
  department_name: string;
  vehicle_no: string;
  check_in: string;
  check_out: string | null;
  status: GuestStatus;
  status_label: string;
  security_approved_at: string | null;
  created_by: number | null;
}

export interface CompanyNotice {
  id: number;
  title: string;
  body: string;
  created_at: string;
}

// ── Department modules (reuse web API shapes) ─────────────────────────────

export const VISIT_TYPES = [
  'customer',
  'buyer',
  'vendor',
  'guest',
  'official',
  'other',
] as const;

export type VisitType = (typeof VISIT_TYPES)[number];

export const VISIT_STATUSES = [
  'created',
  'confirmed',
  'on_the_way',
  'arrived',
  'meeting',
  'follow_up',
  'completed',
  'cancelled',
] as const;

export type VisitStatus = (typeof VISIT_STATUSES)[number];

export const FOOD_OPTIONS = [
  'none',
  'refreshments',
  'lunch',
  'dinner',
  'full_meals',
  'veg_meals',
] as const;

export type FoodArrangement = (typeof FOOD_OPTIONS)[number];

/**
 * Last known position of an en-route visitor. The API sends `location: null`
 * for anyone without `BuyerTracking:view`, so a role that may see the visit
 * still cannot read where the visitor is.
 */
export interface VisitLocation {
  latitude: number | null;
  longitude: number | null;
  note: string;
  eta_minutes: number | null;
  updated_at: string | null;
}

export interface VisitNote {
  id: number;
  body: string;
  author: string;
  created_at: string;
}

export interface Visit {
  id: number;
  visit_no: string;
  visit_type: VisitType;
  visitor_name: string;
  company: string;
  contact: string;
  purpose: string;
  requirement: string;
  host_name: string;
  department_name: string;
  visit_date: string | null;
  expected_time: string;
  food_arrangement: FoodArrangement;
  transport_required: boolean;
  vehicle_no: string;
  location_note: string;
  attachments: { name: string; url?: string }[];
  status: VisitStatus;
  status_label: string;
  /** The moves the API accepts right now — the UI renders exactly these. */
  valid_transitions: WorkflowTransition[];
  /**
   * The visit is in a state that can be closed, so the outcome has to be
   * recorded. The API deliberately refuses a plain `completed` transition.
   */
  can_close: boolean;
  tracking_enabled: boolean;
  location: VisitLocation | null;
  outcome_requirement: boolean;
  outcome_sample: boolean;
  outcome_followup: boolean;
  next_action: string;
  followup_due: string | null;
  notes: string;
  created_at: string;
  confirmed_at: string | null;
  arrived_at: string | null;
  meeting_at: string | null;
  closed_at: string | null;
  is_mine: boolean;
  can_view_all: boolean;
  notes_log?: VisitNote[];
}

export interface VisitSummary {
  today: number;
  open: number;
  awaiting_confirmation: number;
  in_meeting: number;
  followups_due: number;
  on_the_way: number;
  by_type: Record<VisitType, number>;
}

export interface VisitCreateBody {
  visit_type: VisitType;
  visitor_name: string;
  company?: string;
  contact?: string;
  purpose?: string;
  requirement?: string;
  department_id?: number | null;
  host_user_id?: number | null;
  visit_date?: string | null;
  expected_time?: string;
  food_arrangement?: FoodArrangement;
  transport_required?: boolean;
  vehicle_no?: string;
  location_note?: string;
  tracking_enabled?: boolean;
  notes?: string;
}

export interface VisitCloseBody {
  outcome_requirement: boolean;
  outcome_sample: boolean;
  outcome_followup: boolean;
  next_action: string;
  followup_due?: string | null;
  assign_to?: number | null;
  notes?: string;
}

export interface DepartmentStatus {
  code: string;
  name: string;
  open_tasks: number;
  total_tasks: number;
  status: 'attention' | 'normal';
}

export interface Activity {
  at: string;
  actor: string;
  action: string;
  entity_type: string;
  entity_ref: string | null;
}

export interface SearchResult {
  kind: string;
  label: string;
  ref: string;
  page:
    | 'dashboard'
    | 'tasks'
    | 'admin';
}

export interface SearchResponse {
  q: string;
  results: SearchResult[];
}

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


// --- Common-app features: documents vault, chat, task attachments ---

export interface DocumentItem {
  id: number;
  title: string;
  category: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  owner_id: number;
  is_public: boolean;
  created_at: string;
}

export interface ChatUser {
  id: number;
  username: string;
  name: string;
  code: string;
  role: string | null;
}

export interface ChatMessage {
  id: number;
  sender_id: number;
  recipient_id: number;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface ChatConversation {
  user: ChatUser;
  last_message: ChatMessage | null;
  unread_count: number;
}

export interface TaskAttachment {
  id: number;
  task_id: number;
  uploaded_by: number;
  file_name: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
}

export interface UploadFileRef {
  uri: string;
  name: string;
  type: string;
}
