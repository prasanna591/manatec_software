import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
  type UseQueryOptions,
} from '@tanstack/react-query';

import { api } from './client';
import type {
  Activity,
  DashboardEmployees,
  DashboardOverview,
  DepartmentStatus,
  LoginResponse,
  Notification,
  SearchResponse,
  Task,
  TaskStatus,
  TrainingFeedbackSubmitBody,
  UserProfile,
  VisitStatus,
} from './types';

/**
 * Response types are derived from the client so a client change can never drift
 * from the hook layer. Mutation variables that are already declared in the
 * client are reused the same way via `Parameters<>`.
 */
type Result<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;
type Vars<T extends (...args: never[]) => unknown> = Parameters<T>;

/** Caller-supplied query options. `queryKey`/`queryFn` are owned by each hook. */
type QueryOptions<TData> = Omit<UseQueryOptions<TData, Error>, 'queryKey' | 'queryFn'>;

/**
 * Central query key registry. Screens must invalidate through these keys rather
 * than hand-writing arrays, otherwise a typo silently leaves a list stale.
 */
export const queryKeys = {
  auth: { me: ['auth', 'me'] },
  dashboard: {
    overview: ['dashboard', 'overview'],
    departments: ['dashboard', 'departments'],
    activities: ['dashboard', 'activities'],
    employees: ['dashboard', 'employees'],
  },
  tasks: { my: ['tasks', 'my'] },
  notifications: {
    list: (unreadOnly: boolean) => ['notifications', 'list', unreadOnly],
    unreadCount: ['notifications', 'unreadCount'],
  },
  attendance: {
    today: ['attendance', 'today'],
    me: ['attendance', 'me'],
    summary: (month?: string) => ['attendance', 'summary', month],
    roster: (date?: string) => ['attendance', 'roster', date],
    regularizations: ['attendance', 'regularizations'],
  },
  shifts: {
    me: (days: number) => ['shifts', 'me', days],
  },
  holidays: {
    list: (year?: number) => ['holidays', 'list', year],
  },
  expenses: {
    me: ['expenses', 'me'],
    approvals: ['expenses', 'approvals'],
  },
  overtime: {
    me: ['overtime', 'me'],
    approvals: ['overtime', 'approvals'],
  },
  helpdesk: {
    me: ['helpdesk', 'me'],
    queue: ['helpdesk', 'queue'],
  },
  directory: {
    list: (q?: string, departmentId?: number | null) =>
      ['directory', 'list', q, departmentId],
  },
  leave: {
    balances: ['leave', 'balances'],
    my: ['leave', 'my'],
    approvals: ['leave', 'approvals'],
  },
  visits: {
    list: (params: Vars<typeof api.visits>[0]) => ['visits', 'list', params],
    summary: ['visits', 'summary'],
    buyers: ['visits', 'buyers'],
  },
  guests: { list: (status?: string) => ['guests', 'list', status] },
  notices: { list: ['notices', 'list'] },
  search: { global: (q: string) => ['search', 'global', q] },
  training: {
    sessions: ['training', 'sessions'],
    session: (id: number) => ['training', 'session', id],
    feedbackForms: (session_id?: number) => ['training', 'feedbackForms', session_id],
    pending: ['training', 'feedback', 'pending'],
    responses: (session_id?: number, form_id?: number) =>
      ['training', 'feedback', 'responses', session_id, form_id],
  },
} as const;

// ── Auth ────────────────────────────────────────────────────────────────────

export function useLogin(
  options?: UseMutationOptions<LoginResponse, Error, { username: string; password: string }>,
) {
  return useMutation({
    mutationFn: ({ username, password }: { username: string; password: string }) =>
      api.login(username, password),
    ...options,
  });
}

export function useMe(options?: QueryOptions<UserProfile>) {
  return useQuery({ queryKey: queryKeys.auth.me, queryFn: api.me, ...options });
}

// ── Dashboard ───────────────────────────────────────────────────────────────

export function useDashboardOverview(options?: QueryOptions<DashboardOverview>) {
  return useQuery({ queryKey: queryKeys.dashboard.overview, queryFn: api.dashboardOverview, ...options });
}

export function useDashboardDepartments(options?: QueryOptions<DepartmentStatus[]>) {
  return useQuery({
    queryKey: queryKeys.dashboard.departments,
    queryFn: api.dashboardDepartments,
    ...options,
  });
}

export function useDashboardActivities(options?: QueryOptions<Activity[]>) {
  return useQuery({
    queryKey: queryKeys.dashboard.activities,
    queryFn: api.dashboardActivities,
    ...options,
  });
}

export function useDashboardEmployees(options?: QueryOptions<DashboardEmployees>) {
  return useQuery({
    queryKey: queryKeys.dashboard.employees,
    queryFn: api.dashboardEmployees,
    ...options,
  });
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export function useMyTasks(options?: QueryOptions<Task[]>) {
  return useQuery({ queryKey: queryKeys.tasks.my, queryFn: api.myTasks, ...options });
}

export function useSetTaskStatus(
  options?: UseMutationOptions<Task, Error, { id: number; status: TaskStatus }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: TaskStatus }) => api.setTaskStatus(id, status),
    onSuccess: (task) => {
      queryClient.setQueryData<Task[]>(queryKeys.tasks.my, (prev) =>
        prev?.map((t) => (t.id === task.id ? task : t)),
      );
    },
    ...options,
  });
}

// ── Notifications ───────────────────────────────────────────────────────────

export function useNotifications(unreadOnly = false, options?: QueryOptions<Notification[]>) {
  return useQuery({
    queryKey: queryKeys.notifications.list(unreadOnly),
    queryFn: () => api.notifications(unreadOnly),
    ...options,
  });
}

export function useUnreadCount(options?: QueryOptions<Result<typeof api.unreadCount>>) {
  return useQuery({
    queryKey: queryKeys.notifications.unreadCount,
    queryFn: api.unreadCount,
    ...options,
  });
}

export function useMarkRead(options?: UseMutationOptions<Result<typeof api.markRead>, Error, number>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.markRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications.list(false) });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications.list(true) });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications.unreadCount });
    },
    ...options,
  });
}

// ── Attendance ──────────────────────────────────────────────────────────────

export function useAttendanceToday(
  options?: QueryOptions<Result<typeof api.attendanceToday>>,
) {
  return useQuery({
    queryKey: queryKeys.attendance.today,
    queryFn: api.attendanceToday,
    ...options,
  });
}

export function useAttendanceMe(options?: QueryOptions<Result<typeof api.attendanceMe>>) {
  return useQuery({ queryKey: queryKeys.attendance.me, queryFn: api.attendanceMe, ...options });
}

export function useAttendanceSummary(
  month?: string,
  options?: QueryOptions<Result<typeof api.attendanceSummary>>,
) {
  return useQuery({
    queryKey: queryKeys.attendance.summary(month),
    queryFn: () => api.attendanceSummary(month),
    ...options,
  });
}

export function useAttendanceRoster(
  date?: string,
  options?: QueryOptions<Result<typeof api.attendanceRoster>>,
) {
  return useQuery({
    queryKey: queryKeys.attendance.roster(date),
    queryFn: () => api.attendanceRoster(date),
    ...options,
  });
}

export function useAttendanceCheckIn(
  options?: UseMutationOptions<Result<typeof api.attendanceCheckIn>, Error, void>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.attendanceCheckIn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.today });
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.me });
      queryClient.invalidateQueries({ queryKey: ['attendance', 'summary'] });
      queryClient.invalidateQueries({ queryKey: ['shifts', 'me'] });
    },
    ...options,
  });
}

export function useAttendanceCheckOut(
  options?: UseMutationOptions<Result<typeof api.attendanceCheckOut>, Error, void>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.attendanceCheckOut,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.today });
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.me });
      queryClient.invalidateQueries({ queryKey: ['attendance', 'summary'] });
      queryClient.invalidateQueries({ queryKey: ['shifts', 'me'] });
    },
    ...options,
  });
}

// ── Regularization, holidays, my schedule ───────────────────────────────────

export function useRegularizations(
  options?: QueryOptions<Result<typeof api.attendanceRegularizations>>,
) {
  return useQuery({
    queryKey: queryKeys.attendance.regularizations,
    queryFn: api.attendanceRegularizations,
    ...options,
  });
}

export function useRegularize(
  options?: UseMutationOptions<
    Result<typeof api.attendanceRegularize>,
    Error,
    Vars<typeof api.attendanceRegularize>[0]
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: api.attendanceRegularize,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.regularizations });
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.me });
      options?.onSuccess?.(...args);
    },
  });
}

export function useRegularizationDecide(
  approve: boolean,
  options?: UseMutationOptions<
    Result<typeof api.attendanceRegularizationApprove>,
    Error,
    { id: number; note?: string }
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note?: string }) =>
      approve
        ? api.attendanceRegularizationApprove(id, note)
        : api.attendanceRegularizationReject(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.regularizations });
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.today });
      queryClient.invalidateQueries({ queryKey: ['attendance', 'summary'] });
      queryClient.invalidateQueries({ queryKey: ['shifts', 'me'] });
    },
    ...options,
  });
}

export function useHolidays(
  year?: number,
  options?: QueryOptions<Result<typeof api.holidays>>,
) {
  return useQuery({
    queryKey: queryKeys.holidays.list(year),
    queryFn: () => api.holidays(year),
    ...options,
  });
}

export function useHolidayCreate(
  options?: UseMutationOptions<
    Result<typeof api.holidayCreate>,
    Error,
    Vars<typeof api.holidayCreate>[0]
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: api.holidayCreate,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: ['holidays'] });
      queryClient.invalidateQueries({ queryKey: ['attendance', 'summary'] });
      queryClient.invalidateQueries({ queryKey: ['shifts', 'me'] });
      options?.onSuccess?.(...args);
    },
  });
}

export function useHolidayDelete(
  options?: UseMutationOptions<Result<typeof api.holidayDelete>, Error, number>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.holidayDelete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['holidays'] });
      queryClient.invalidateQueries({ queryKey: ['attendance', 'summary'] });
      queryClient.invalidateQueries({ queryKey: ['shifts', 'me'] });
    },
    ...options,
  });
}

export function useMySchedule(
  days = 14,
  options?: QueryOptions<Result<typeof api.mySchedule>>,
) {
  return useQuery({
    queryKey: queryKeys.shifts.me(days),
    queryFn: () => api.mySchedule(days),
    ...options,
  });
}

// ── HR self-service: expenses, overtime, helpdesk, directory ────────────────

export function useExpensesMe(options?: QueryOptions<Result<typeof api.expensesMe>>) {
  return useQuery({ queryKey: queryKeys.expenses.me, queryFn: api.expensesMe, ...options });
}

export function useExpenseApprovals(options?: QueryOptions<Result<typeof api.expensesApprovals>>) {
  return useQuery({
    queryKey: queryKeys.expenses.approvals,
    queryFn: api.expensesApprovals,
    ...options,
  });
}

export function useExpenseCreate(
  options?: UseMutationOptions<
    Result<typeof api.expenseCreate>,
    Error,
    Vars<typeof api.expenseCreate>[0]
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: api.expenseCreate,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.approvals });
      options?.onSuccess?.(...args);
    },
  });
}

export function useExpenseDecide(
  approve: boolean,
  options?: UseMutationOptions<
    Result<typeof api.expenseApprove>,
    Error,
    { id: number; note?: string }
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note?: string }) =>
      approve ? api.expenseApprove(id, note) : api.expenseReject(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.approvals });
    },
    ...options,
  });
}

export function useExpenseCancel(
  options?: UseMutationOptions<Result<typeof api.expenseCancel>, Error, number>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.expenseCancel,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.approvals });
    },
    ...options,
  });
}

export function useOvertimeMe(options?: QueryOptions<Result<typeof api.overtimeMe>>) {
  return useQuery({ queryKey: queryKeys.overtime.me, queryFn: api.overtimeMe, ...options });
}

export function useOvertimeApprovals(
  options?: QueryOptions<Result<typeof api.overtimeApprovals>>,
) {
  return useQuery({
    queryKey: queryKeys.overtime.approvals,
    queryFn: api.overtimeApprovals,
    ...options,
  });
}

export function useOvertimeCreate(
  options?: UseMutationOptions<
    Result<typeof api.overtimeCreate>,
    Error,
    Vars<typeof api.overtimeCreate>[0]
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: api.overtimeCreate,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.overtime.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.overtime.approvals });
      options?.onSuccess?.(...args);
    },
  });
}

export function useOvertimeDecide(
  approve: boolean,
  options?: UseMutationOptions<
    Result<typeof api.overtimeApprove>,
    Error,
    { id: number; note?: string }
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note?: string }) =>
      approve ? api.overtimeApprove(id, note) : api.overtimeReject(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.overtime.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.overtime.approvals });
      queryClient.invalidateQueries({ queryKey: ['attendance', 'summary'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance.me });
    },
    ...options,
  });
}

export function useOvertimeCancel(
  options?: UseMutationOptions<Result<typeof api.overtimeCancel>, Error, number>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.overtimeCancel,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.overtime.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.overtime.approvals });
    },
    ...options,
  });
}

export function useHelpdeskMe(options?: QueryOptions<Result<typeof api.helpdeskMe>>) {
  return useQuery({ queryKey: queryKeys.helpdesk.me, queryFn: api.helpdeskMe, ...options });
}

export function useHelpdeskQueue(options?: QueryOptions<Result<typeof api.helpdeskQueue>>) {
  return useQuery({
    queryKey: queryKeys.helpdesk.queue,
    queryFn: api.helpdeskQueue,
    ...options,
  });
}

export function useHelpdeskCreate(
  options?: UseMutationOptions<
    Result<typeof api.helpdeskCreate>,
    Error,
    Vars<typeof api.helpdeskCreate>[0]
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: api.helpdeskCreate,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.helpdesk.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.helpdesk.queue });
      options?.onSuccess?.(...args);
    },
  });
}

export function useHelpdeskAction(
  action: 'start' | 'resolve' | 'close',
  options?: UseMutationOptions<
    Result<typeof api.helpdeskStart>,
    Error,
    { id: number; resolution?: string }
  >,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: ({ id, resolution }: { id: number; resolution?: string }) => {
      if (action === 'start') return api.helpdeskStart(id);
      if (action === 'resolve') return api.helpdeskResolve(id, resolution ?? '');
      return api.helpdeskClose(id);
    },
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.helpdesk.me });
      queryClient.invalidateQueries({ queryKey: queryKeys.helpdesk.queue });
      options?.onSuccess?.(...args);
    },
  });
}

export function useDirectory(
  q = '',
  departmentId: number | null = null,
  options?: QueryOptions<Result<typeof api.directory>>,
) {
  return useQuery({
    queryKey: queryKeys.directory.list(q, departmentId),
    queryFn: () => api.directory(q, departmentId),
    ...options,
  });
}

// ── Leave ───────────────────────────────────────────────────────────────────
export function useLeaveBalances(options?: QueryOptions<Result<typeof api.leaveBalances>>) {
  return useQuery({ queryKey: queryKeys.leave.balances, queryFn: api.leaveBalances, ...options });
}

export function useLeaveMy(options?: QueryOptions<Result<typeof api.leaveMy>>) {
  return useQuery({ queryKey: queryKeys.leave.my, queryFn: api.leaveMy, ...options });
}

export function useLeaveApprovals(options?: QueryOptions<Result<typeof api.leaveApprovals>>) {
  return useQuery({ queryKey: queryKeys.leave.approvals, queryFn: api.leaveApprovals, ...options });
}

export function useLeaveApply(
  options?: UseMutationOptions<Result<typeof api.leaveApply>, Error, Vars<typeof api.leaveApply>[0]>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: api.leaveApply,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.my });
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.balances });
      options?.onSuccess?.(...args);
    },
  });
}

export function useLeaveCancel(
  options?: UseMutationOptions<Result<typeof api.leaveCancel>, Error, number>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.leaveCancel,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.my });
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.approvals });
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.balances });
    },
    ...options,
  });
}

export function useLeaveApprove(
  options?: UseMutationOptions<Result<typeof api.leaveApprove>, Error, { id: number; note?: string }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note?: string }) => api.leaveApprove(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.approvals });
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.my });
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.balances });
    },
    ...options,
  });
}

export function useLeaveReject(
  options?: UseMutationOptions<Result<typeof api.leaveReject>, Error, { id: number; note?: string }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: number; note?: string }) => api.leaveReject(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.approvals });
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.my });
      queryClient.invalidateQueries({ queryKey: queryKeys.leave.balances });
    },
    ...options,
  });
}

// ── Visits ──────────────────────────────────────────────────────────────────

export function useVisits(
  params: Vars<typeof api.visits>[0] = {},
  options?: QueryOptions<Result<typeof api.visits>>,
) {
  return useQuery({
    queryKey: queryKeys.visits.list(params),
    queryFn: () => api.visits(params),
    ...options,
  });
}

export function useVisitSummary(options?: QueryOptions<Result<typeof api.visitSummary>>) {
  return useQuery({ queryKey: queryKeys.visits.summary, queryFn: api.visitSummary, ...options });
}

export function useBuyerTracking(options?: QueryOptions<Result<typeof api.buyerTracking>>) {
  return useQuery({ queryKey: queryKeys.visits.buyers, queryFn: api.buyerTracking, ...options });
}

export function useCreateVisit(
  options?: UseMutationOptions<Result<typeof api.createVisit>, Error, Vars<typeof api.createVisit>[0]>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.createVisit,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['visits'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.visits.summary });
    },
    ...options,
  });
}

export function useMoveVisit(
  options?: UseMutationOptions<Result<typeof api.moveVisit>, Error, { id: number; to: VisitStatus; note?: string }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, to, note }: { id: number; to: VisitStatus; note?: string }) =>
      api.moveVisit(id, to, note),
    onSuccess: (visit) => {
      queryClient.setQueriesData<Result<typeof api.visits>>({ queryKey: ['visits', 'list'] }, (prev) =>
        prev?.map((v) => (v.id === visit.id ? visit : v)),
      );
      queryClient.invalidateQueries({ queryKey: ['visits', 'list'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.visits.summary });
    },
    ...options,
  });
}

export function useAddVisitNote(
  options?: UseMutationOptions<Result<typeof api.addVisitNote>, Error, { id: number; body: string }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) => api.addVisitNote(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['visits'] });
    },
    ...options,
  });
}

export function useCloseVisit(
  options?: UseMutationOptions<Result<typeof api.closeVisit>, Error, { id: number; body: Vars<typeof api.closeVisit>[1] }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: Vars<typeof api.closeVisit>[1] }) =>
      api.closeVisit(id, body),
    onSuccess: (visit) => {
      queryClient.setQueriesData<Result<typeof api.visits>>({ queryKey: ['visits', 'list'] }, (prev) =>
        prev?.map((v) => (v.id === visit.id ? visit : v)),
      );
      queryClient.invalidateQueries({ queryKey: ['visits', 'list'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.visits.summary });
    },
    ...options,
  });
}

export function usePingVisitLocation(
  options?: UseMutationOptions<Result<typeof api.pingVisitLocation>, Error, { id: number; body: Vars<typeof api.pingVisitLocation>[1] }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: Vars<typeof api.pingVisitLocation>[1] }) =>
      api.pingVisitLocation(id, body),
    onSuccess: (visit) => {
      queryClient.setQueriesData<Result<typeof api.visits>>({ queryKey: ['visits', 'list'] }, (prev) =>
        prev?.map((v) => (v.id === visit.id ? visit : v)),
      );
      queryClient.invalidateQueries({ queryKey: ['visits', 'list'] });
    },
    ...options,
  });
}

// ── Guests ──────────────────────────────────────────────────────────────────

export function useGuests(status?: string, options?: QueryOptions<Result<typeof api.guests>>) {
  return useQuery({
    queryKey: queryKeys.guests.list(status),
    queryFn: () => api.guests(status),
    ...options,
  });
}

export function useGuestRegister(
  options?: UseMutationOptions<Result<typeof api.guestRegister>, Error, Vars<typeof api.guestRegister>[0]>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.guestRegister,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guests', 'list'] });
    },
    ...options,
  });
}

export function useGuestAdmit(
  options?: UseMutationOptions<Result<typeof api.guestAdmit>, Error, number>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.guestAdmit,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guests', 'list'] });
    },
    ...options,
  });
}

export function useGuestCheckout(
  options?: UseMutationOptions<Result<typeof api.guestCheckout>, Error, number>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.guestCheckout,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guests', 'list'] });
    },
    ...options,
  });
}

// ── Notices ─────────────────────────────────────────────────────────────────

export function useNotices(options?: QueryOptions<Result<typeof api.notices>>) {
  return useQuery({ queryKey: queryKeys.notices.list, queryFn: api.notices, ...options });
}

export function usePostNotice(
  options?: UseMutationOptions<Result<typeof api.postNotice>, Error, Vars<typeof api.postNotice>[0]>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: api.postNotice,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notices.list });
      options?.onSuccess?.(...args);
    },
  });
}



// ── Search ──────────────────────────────────────────────────────────────────

export function useGlobalSearch(q: string, options?: QueryOptions<SearchResponse>) {
  return useQuery({
    queryKey: queryKeys.search.global(q),
    queryFn: () => api.search(q),
    enabled: q.length >= 2,
    ...options,
  });
}

// ── TRAINING & FEEDBACK ──────────────────────────────────────────────────

export function useTrainingSessions(options?: QueryOptions<Result<typeof api.trainingSessions>>) {
  return useQuery({ queryKey: queryKeys.training.sessions, queryFn: api.trainingSessions, ...options });
}

export function useTrainingSession(
  id: number,
  options?: QueryOptions<Result<typeof api.trainingSession>>,
) {
  return useQuery({
    queryKey: queryKeys.training.session(id),
    queryFn: () => api.trainingSession(id),
    enabled: id > 0,
    ...options,
  });
}

export function useCreateTrainingSession(
  options?: UseMutationOptions<Result<typeof api.createTrainingSession>, Error, Parameters<typeof api.createTrainingSession>[0]>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.createTrainingSession,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.training.sessions });
    },
    ...options,
  });
}

export function useSetTrainingSessionStatus(
  options?: UseMutationOptions<Result<typeof api.setTrainingSessionStatus>, Error, { id: number; status: string }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      api.setTrainingSessionStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.training.sessions });
    },
    ...options,
  });
}

export function useTrainingFeedbackForms(
  session_id?: number,
  options?: QueryOptions<Result<typeof api.trainingFeedbackForms>>,
) {
  return useQuery({
    queryKey: queryKeys.training.feedbackForms(session_id),
    queryFn: () => api.trainingFeedbackForms(session_id),
    ...options,
  });
}

export function useCreateTrainingFeedbackForm(
  options?: UseMutationOptions<Result<typeof api.createTrainingFeedbackForm>, Error, Parameters<typeof api.createTrainingFeedbackForm>[0]>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.createTrainingFeedbackForm,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['training', 'feedbackForms'] });
    },
    ...options,
  });
}

export function usePublishTrainingFeedbackForm(
  options?: UseMutationOptions<Result<typeof api.publishTrainingFeedbackForm>, Error, { form_id: number; is_published: boolean }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ form_id, is_published }: { form_id: number; is_published: boolean }) =>
      api.publishTrainingFeedbackForm(form_id, is_published),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['training', 'feedbackForms'] });
    },
    ...options,
  });
}

export function usePendingTrainingFeedback(options?: QueryOptions<Result<typeof api.pendingTrainingFeedback>>) {
  return useQuery({ queryKey: queryKeys.training.pending, queryFn: api.pendingTrainingFeedback, ...options });
}

export function useSubmitTrainingFeedback(
  options?: UseMutationOptions<Result<typeof api.submitTrainingFeedback>, Error, TrainingFeedbackSubmitBody>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.submitTrainingFeedback,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.training.pending });
    },
    ...options,
  });
}

export function useTrainingFeedbackResponses(
  session_id?: number,
  form_id?: number,
  options?: QueryOptions<Result<typeof api.trainingFeedbackResponses>>,
) {
  return useQuery({
    queryKey: queryKeys.training.responses(session_id, form_id),
    queryFn: () => api.trainingFeedbackResponses(session_id, form_id),
    ...options,
  });
}