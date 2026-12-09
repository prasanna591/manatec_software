import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import {
  useHolidays,
  useLeaveApply,
  useLeaveApprovals,
  useLeaveApprove,
  useLeaveBalances,
  useLeaveCancel,
  useLeaveMy,
  useLeaveReject,
} from '../api/hooks';
import type { LeaveRequest } from '../api/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Chip,
  ScreenSkeleton,
  SectionHeader,
  TextField,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, spacing, typography } from '../theme';

const TYPES = [
  { type: 'casual', label: 'Casual' },
  { type: 'sick', label: 'Sick' },
  { type: 'earned', label: 'Earned' },
  { type: 'other', label: 'Other' },
];

const STATUS_COLOR: Record<string, string> = {
  pending_dept: colors.warn,
  pending_hr: colors.warn,
  approved: colors.ok,
  rejected: colors.danger,
  cancelled: colors.muted,
};

const STATUS_LABEL: Record<string, string> = {
  pending_dept: 'PENDING DEPT',
  pending_hr: 'PENDING HR',
  approved: 'APPROVED',
  rejected: 'REJECTED',
  cancelled: 'CANCELLED',
};

const PENDING = new Set(['pending_dept', 'pending_hr']);

interface Form {
  type: string;
  from: string;
  to: string;
  reason: string;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * Working-day count net of Sundays and plant holidays (matches the backend's
 * leave day calculation). Saturdays are working days on the shop floor.
 */
function workingDaysBetween(
  from: string,
  to: string,
  holidays: Set<string>,
): { days: number; skipped: number } | null {
  const f = new Date(`${from}T00:00:00`);
  const t = new Date(`${to}T00:00:00`);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || t < f) return null;
  let days = 0;
  let skipped = 0;
  const cur = new Date(f);
  while (cur <= t) {
    const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    if (cur.getDay() === 0 || holidays.has(iso)) skipped += 1;
    else days += 1;
    cur.setDate(cur.getDate() + 1);
  }
  return { days, skipped };
}

export default function LeaveScreen() {
  const balancesQuery = useLeaveBalances();
  const mineQuery = useLeaveMy();
  const approvalsQuery = useLeaveApprovals();
  const year = new Date().getFullYear();
  const holidaysQuery = useHolidays(year);

  const applyLeave = useLeaveApply();
  const approveLeave = useLeaveApprove();
  const rejectLeave = useLeaveReject();
  const cancelLeave = useLeaveCancel();

  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const balances = balancesQuery.data?.items ?? [];
  const mine = mineQuery.data ?? [];
  const approvals = approvalsQuery.data ?? [];
  const holidays = holidaysQuery.data ?? [];

  const holidaySet = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays]);
  const upcomingHolidays = useMemo(() => {
    const today = todayIso();
    return holidays.filter((h) => h.date >= today).slice(0, 3);
  }, [holidays]);

  const loading = balancesQuery.isLoading || mineQuery.isLoading || approvalsQuery.isLoading;
  const refreshing =
    !loading &&
    (balancesQuery.isFetching ||
      mineQuery.isFetching ||
      approvalsQuery.isFetching ||
      holidaysQuery.isFetching);

  const refresh = useCallback(() => {
    void Promise.all([
      balancesQuery.refetch(),
      mineQuery.refetch(),
      approvalsQuery.refetch(),
      holidaysQuery.refetch(),
    ]);
  }, [
    balancesQuery.refetch,
    mineQuery.refetch,
    approvalsQuery.refetch,
    holidaysQuery.refetch,
  ]);

  useRefreshOnFocus(refresh);

  const busy =
    applyLeave.isPending ||
    approveLeave.isPending ||
    rejectLeave.isPending ||
    cancelLeave.isPending;

  const decide = useCallback(
    (id: number, approve: boolean) => {
      setFormError(null);
      if (approve) approveLeave.mutate({ id });
      else rejectLeave.mutate({ id });
    },
    [approveLeave, rejectLeave],
  );

  const preview = useMemo(
    () => (form ? workingDaysBetween(form.from, form.to, holidaySet) : null),
    [form, holidaySet],
  );

  const apply = useCallback(() => {
    if (!form) return;
    if (!form.type || !preview || preview.days < 1) {
      setFormError('Pick a from–to range with at least one working day.');
      return;
    }
    setFormError(null);
    applyLeave.mutate(
      {
        leave_type: form.type,
        from_date: form.from,
        to_date: form.to,
        reason: form.reason,
      },
      { onSuccess: () => setForm(null) },
    );
  }, [form, preview, applyLeave]);

  const error =
    formError ??
    balancesQuery.error?.message ??
    mineQuery.error?.message ??
    approvalsQuery.error?.message ??
    applyLeave.error?.message ??
    approveLeave.error?.message ??
    rejectLeave.error?.message ??
    cancelLeave.error?.message ??
    null;

  if (loading) return <ScreenSkeleton label="Loading leave" tiles={3} rows={4} />;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
    >
      {error ? <ErrorBanner message={error} onRetry={refresh} /> : null}

      <SectionHeader label={`Leave balance · ${balancesQuery.data?.year ?? year}`} />
      <View style={styles.balRow}>
        {balances.map((b) => (
          <Card key={b.leave_type} style={styles.balBox} level={1}>
            <Text style={[styles.balValue, b.available <= 0 && styles.balEmpty]}>{b.available}</Text>
            <Text style={styles.balLabel}>{b.leave_type}</Text>
            <Text style={styles.balMeta}>
              used {b.used} of {b.allocated}
            </Text>
          </Card>
        ))}
      </View>

      {upcomingHolidays.length > 0 ? (
        <Card style={styles.holidayCard} level={1}>
          <Text style={styles.holidayTitle}>
            <Ionicons name="sparkles-outline" size={13} color={colors.primary} /> Upcoming holidays
          </Text>
          {upcomingHolidays.map((h) => (
            <View key={h.id} style={styles.holidayRow}>
              <Text style={styles.holidayName}>{h.name}</Text>
              <Text style={styles.holidayDate}>{shortDate(h.date)}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Button
        label={form ? 'Cancel request' : '+ Apply for leave'}
        variant={form ? 'secondary' : 'primary'}
        icon={
          <Ionicons
            name={form ? 'close' : 'calendar'}
            size={17}
            color={form ? colors.text : '#ffffff'}
          />
        }
        onPress={() => {
          setFormError(null);
          setForm(
            form
              ? null
              : { type: 'casual', from: todayIso(), to: todayIso(), reason: '' },
          );
        }}
        style={styles.cta}
      />

      {form ? (
        <Card level={2} style={styles.form}>
          <SectionHeader label="Leave type" />
          <View style={styles.chipRow}>
            {TYPES.map((t) => (
              <Chip
                key={t.type}
                label={t.label}
                active={form.type === t.type}
                onPress={() => setForm({ ...form, type: t.type })}
              />
            ))}
          </View>

          <SectionHeader label="Dates" />
          <View style={styles.dateRow}>
            <TextField
              label="From"
              required
              hint="YYYY-MM-DD"
              containerStyle={styles.dateField}
              value={form.from}
              onChangeText={(v) => setForm({ ...form, from: v })}
              placeholder="YYYY-MM-DD"
              keyboardType="numbers-and-punctuation"
            />
            <TextField
              label="To"
              required
              hint="Last day off"
              containerStyle={styles.dateField}
              value={form.to}
              onChangeText={(v) => setForm({ ...form, to: v })}
              placeholder="YYYY-MM-DD"
              keyboardType="numbers-and-punctuation"
            />
          </View>

          <SectionHeader label="Reason" />
          <TextField
            label="Reason for leave"
            hint="Your approver sees this with the request."
            containerStyle={styles.fieldBlock}
            style={styles.reasonInput}
            value={form.reason}
            onChangeText={(v) => setForm({ ...form, reason: v })}
            placeholder="Why do you need this leave?"
            multiline
          />

          <Text style={styles.rangeNote}>
            {form.from} → {form.to}
            {preview
              ? ` · ${preview.days} working day${preview.days === 1 ? '' : 's'}`
              : ''}
          </Text>
          {preview && preview.skipped > 0 ? (
            <Text style={styles.rangeHint}>
              {preview.skipped} Sunday/holiday day{preview.skipped === 1 ? '' : 's'} excluded
            </Text>
          ) : null}
          <Button
            label="Submit for approval"
            onPress={apply}
            loading={busy}
            disabled={!preview || preview.days < 1}
          />
        </Card>
      ) : null}

      {approvals.length > 0 ? (
        <>
          <SectionHeader label={`Awaiting your approval (${approvals.length})`} />
          {approvals.map((r) => (
            <LeaveCard key={r.id} request={r}>
              <View style={styles.btnRow}>
                <Button
                  label="Reject"
                  variant="danger"
                  compact
                  style={styles.flex}
                  disabled={busy}
                  onPress={() => void decide(r.id, false)}
                />
                <Button
                  label="Approve"
                  variant="success"
                  compact
                  style={styles.flex}
                  disabled={busy}
                  onPress={() => void decide(r.id, true)}
                />
              </View>
            </LeaveCard>
          ))}
        </>
      ) : null}

      <SectionHeader label={approvals.length > 0 ? 'My requests' : 'My requests & approvals'} />
      {mine.length === 0 ? (
        <EmptyState title="No leave requests" hint="Apply above to book time off." />
      ) : (
        mine.map((r) => (
          <LeaveCard key={r.id} request={r}>
            {PENDING.has(r.status) ? (
              <Button
                label="Withdraw request"
                variant="secondary"
                compact
                style={styles.withdraw}
                disabled={busy}
                onPress={() => cancelLeave.mutate(r.id)}
              />
            ) : null}
          </LeaveCard>
        ))
      )}
    </ScrollView>
  );
}

function LeaveCard({ request, children }: { request: LeaveRequest; children?: React.ReactNode }) {
  const tone = STATUS_COLOR[request.status] ?? colors.muted;
  return (
    <Card style={styles.card}>
      <View style={styles.rowTop}>
        <Text style={styles.cardTitle}>
          {request.employee_name ?? 'You'} · {request.leave_type}
        </Text>
        <Badge label={STATUS_LABEL[request.status] ?? request.status} color={tone} />
      </View>
      <Text style={styles.cardBody}>
        {request.from_date} → {request.to_date} · {request.days} day
        {request.days === 1 ? '' : 's'}
      </Text>
      {request.reason ? <Text style={styles.reason}>{request.reason}</Text> : null}
      {request.decided_note ? <Text style={styles.note}>Note: {request.decided_note}</Text> : null}
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  balRow: { flexDirection: 'row', gap: spacing.sm },
  balBox: { flex: 1, alignItems: 'center', paddingVertical: spacing.md },
  balValue: { ...typography.title, color: colors.primary, fontWeight: '800' },
  balEmpty: { color: colors.danger },
  balLabel: { ...typography.caption, textTransform: 'capitalize', marginTop: 2, fontWeight: '700' },
  balMeta: { ...typography.caption, fontSize: 10 },
  holidayCard: { marginTop: spacing.md, paddingVertical: spacing.sm },
  holidayTitle: { ...typography.caption, fontWeight: '800', color: colors.primary, marginBottom: spacing.xs },
  holidayRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  holidayName: { ...typography.body, fontWeight: '600' },
  holidayDate: { ...typography.caption, color: colors.textLight },
  cta: { marginTop: spacing.lg },
  form: { marginTop: spacing.md },
  fieldBlock: { marginBottom: spacing.md },
  reasonInput: { backgroundColor: colors.bgSoft },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  dateRow: { flexDirection: 'row', gap: spacing.md },
  dateField: { flex: 1 },
  rangeNote: { ...typography.caption, marginBottom: 2 },
  rangeHint: { ...typography.caption, color: colors.textLight, marginBottom: spacing.md },
  card: { marginBottom: spacing.md },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { ...typography.body, fontWeight: '700', flex: 1, textTransform: 'capitalize' },
  cardBody: { ...typography.bodyMuted, marginTop: 4 },
  reason: { ...typography.bodyMuted, marginTop: spacing.sm, fontStyle: 'italic' },
  note: { ...typography.caption, marginTop: 6 },
  btnRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  withdraw: { marginTop: spacing.md },
});
