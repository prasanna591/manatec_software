import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import {
  useAttendanceCheckIn,
  useAttendanceCheckOut,
  useAttendanceMe,
  useAttendanceRoster,
  useAttendanceSummary,
  useAttendanceToday,
  useRegularizationDecide,
  useRegularizations,
  useRegularize,
} from '../api/hooks';
import type {
  AttendanceRegularization,
  AttendanceRow,
  AttendanceStatus,
  AttendanceSummary,
  Roster,
  RosterRow,
} from '../api/types';
import {
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorBanner,
  Monogram,
  ScreenSkeleton,
  SectionHeader,
  StatTile,
  TextField,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, formWidth, isValidIsoDate, radius, spacing, todayIso, typography } from '../theme';

const STATUS_COLOR: Record<AttendanceStatus, string> = {
  absent: colors.danger,
  present: colors.ok,
  checked_out: colors.muted,
  late: colors.warn,
  early_out: colors.warn,
};

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  absent: 'NOT CHECKED IN',
  present: 'ON SITE',
  checked_out: 'CHECKED OUT',
  late: 'LATE',
  early_out: 'EARLY OUT',
};

const REG_COLOR: Record<string, string> = {
  pending: colors.warn,
  approved: colors.ok,
  rejected: colors.danger,
};

const IST_OFFSET_MIN = 330; // Asia/Kolkata (UTC+05:30)
const ROSTER_ROLES = ['ADMIN', 'MGMT', 'DH', 'HR', 'SUP'];

/**
 * Backend serializes check_in/check_out as UTC ISO datetime strings
 * (e.g. "2026-10-11T09:30:00+00:00"). Render them in IST without depending on
 * the device timezone or a full Intl timezone database.
 */
function hhmm(iso: string | null | undefined): string {
  if (!iso) return '--:--';
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
  const ms = Date.parse(hasTz ? iso : `${iso}Z`);
  if (Number.isNaN(ms)) return '--:--';
  const ist = new Date(ms + IST_OFFSET_MIN * 60_000);
  const h = String(ist.getUTCHours()).padStart(2, '0');
  const m = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function formatDay(iso: string): string {
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
  const normalized = hasTz || !iso.includes('T') ? iso : `${iso}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

interface RegForm {
  date: string;
  check_in: string;
  check_out: string;
  reason: string;
}

export default function AttendanceScreen() {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<RegForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const rosterEnabled = ROSTER_ROLES.includes(user?.role ?? '');

  const todayQuery = useAttendanceToday();
  const historyQuery = useAttendanceMe();
  const summaryQuery = useAttendanceSummary();
  const rosterQuery = useAttendanceRoster(undefined, { enabled: rosterEnabled });
  const regQuery = useRegularizations();
  const checkIn = useAttendanceCheckIn();
  const checkOut = useAttendanceCheckOut();
  const regularize = useRegularize();
  const approveReg = useRegularizationDecide(true);
  const rejectReg = useRegularizationDecide(false);

  const today = todayQuery.data ?? null;
  const history = historyQuery.data ?? [];
  const summary = summaryQuery.data ?? null;
  const roster = rosterQuery.data ?? null;
  const mineRegs = regQuery.data?.mine ?? [];
  const approvals = regQuery.data?.approvals ?? [];

  const loading = todayQuery.isLoading || historyQuery.isLoading || summaryQuery.isLoading;
  const refreshing =
    !loading &&
    (todayQuery.isFetching ||
      historyQuery.isFetching ||
      summaryQuery.isFetching ||
      regQuery.isFetching);

  const refresh = useCallback(() => {
    void Promise.all([
      todayQuery.refetch(),
      historyQuery.refetch(),
      summaryQuery.refetch(),
      regQuery.refetch(),
      rosterEnabled ? rosterQuery.refetch() : Promise.resolve(),
    ]);
  }, [
    todayQuery.refetch,
    historyQuery.refetch,
    summaryQuery.refetch,
    regQuery.refetch,
    rosterEnabled,
    rosterQuery.refetch,
  ]);

  useRefreshOnFocus(refresh);

  const act = useCallback(async (run: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run();
    } catch {
      // `error` from the mutations below renders the banner.
    } finally {
      setBusy(false);
    }
  }, []);

  const submitReg = useCallback(() => {
    if (!form) return;
    if (!isValidIsoDate(form.date)) {
      setFormError('Enter the work date as YYYY-MM-DD.');
      return;
    }
    if (!form.check_in && !form.check_out) {
      setFormError('Enter a corrected check-in or check-out time.');
      return;
    }
    if (!form.reason.trim()) {
      setFormError('Add a short reason so your approver can decide.');
      return;
    }
    setFormError(null);
    regularize.mutate(
      {
        work_date: form.date,
        check_in: form.check_in || null,
        check_out: form.check_out || null,
        reason: form.reason.trim(),
      },
      { onSuccess: () => setForm(null) },
    );
  }, [form, regularize]);

  const error =
    todayQuery.error?.message ??
    historyQuery.error?.message ??
    summaryQuery.error?.message ??
    checkIn.error?.message ??
    checkOut.error?.message ??
    regularize.error?.message ??
    approveReg.error?.message ??
    rejectReg.error?.message ??
    null;

  const hasCheckIn = !!today?.check_in;
  const hasCheckOut = !!today?.check_out;
  const status = today?.status ?? 'absent';
  const tone = STATUS_COLOR[status];
  const regBusy = regularize.isPending || approveReg.isPending || rejectReg.isPending;

  if (loading) return <ScreenSkeleton label="Loading attendance" rows={6} />;

  return (
    <FlatList<AttendanceRow>
      style={styles.screen}
      data={history}
      keyExtractor={(r) => `${r.work_date}-${r.id ?? 'n'}`}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
      ListHeaderComponent={
        <View>
          {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

          {summary ? <SummaryCard summary={summary} /> : null}

          <SectionHeader label="Today" />
          <Card style={styles.hero}>
            <View style={styles.heroTop}>
              <View style={styles.flex}>
                <Text style={styles.heroDate}>
                  {formatDay(today?.work_date ?? todayIso())}
                </Text>
                <Text style={typography.caption}>
                  {today?.shift_name
                    ? `${today.shift_name}${today.shift_code ? ` · ${today.shift_code}` : ''}`
                    : 'No shift assigned'}
                </Text>
                <Text style={[typography.caption, styles.heroSub]}>
                  {today?.minutes != null
                    ? `${hoursLabel(today.minutes)} worked`
                    : 'No hours logged yet'}
                </Text>
              </View>
              <Badge label={STATUS_LABEL[status]} color={tone} />
            </View>

            <View style={styles.timeRow}>
              <TimeBox label="CHECK IN" value={hhmm(today?.check_in)} accent={tone} />
              <Ionicons name="arrow-forward" size={16} color={colors.textLight} />
              <TimeBox label="CHECK OUT" value={hhmm(today?.check_out)} />
            </View>

            {today?.scheduled_in ? (
              <Text style={styles.shiftWindow}>
                Shift {hhmm(today.scheduled_in)} – {hhmm(today.scheduled_out)}
              </Text>
            ) : null}

            {(today?.late_minutes ?? 0) > 0 ||
            (today?.early_out_minutes ?? 0) > 0 ||
            (today?.overtime_minutes ?? 0) > 0 ? (
              <View style={styles.metricRow}>
                {(today?.late_minutes ?? 0) > 0 ? (
                  <MetricChip label={`Late ${today?.late_minutes}m`} tone={colors.warn} />
                ) : null}
                {(today?.early_out_minutes ?? 0) > 0 ? (
                  <MetricChip label={`Early ${today?.early_out_minutes}m`} tone={colors.warn} />
                ) : null}
                {(today?.overtime_minutes ?? 0) > 0 ? (
                  <MetricChip label={`OT ${today?.overtime_minutes}m`} tone={colors.ok} />
                ) : null}
              </View>
            ) : null}

            {!hasCheckIn ? (
              <Button
                label="Check in"
                onPress={() => void act(() => checkIn.mutateAsync())}
                loading={busy}
                style={styles.heroBtn}
              />
            ) : null}
            {hasCheckIn && !hasCheckOut ? (
              <Button
                label="Check out"
                variant="secondary"
                onPress={() => void act(() => checkOut.mutateAsync())}
                loading={busy}
                style={styles.heroBtn}
              />
            ) : null}
            {hasCheckIn && hasCheckOut ? (
              <Text style={styles.closedNote}>Day closed. See you tomorrow.</Text>
            ) : null}

            <Pressable
              onPress={() => {
                setFormError(null);
                setForm((f) => (f ? null : { date: todayIso(), check_in: '', check_out: '', reason: '' }));
              }}
              style={styles.regLink}
              accessibilityRole="button"
              accessibilityLabel={form ? 'Close correction form' : 'Request attendance correction'}
              accessibilityState={{ expanded: !!form }}
            >
              <Ionicons name="create-outline" size={15} color="#ffffff" />
              <Text style={styles.regLinkText}>
                {form ? 'Close correction form' : 'Punched wrong? Request a correction'}
              </Text>
            </Pressable>
          </Card>

          {form ? (
            <Card level={2} style={styles.form}>
              <SectionHeader label="Attendance correction" />
              <TextField
                label="Work date"
                required
                hint="YYYY-MM-DD"
                value={form.date}
                onChangeText={(v) => setForm({ ...form, date: v })}
                placeholder="YYYY-MM-DD"
                keyboardType="numbers-and-punctuation"
                containerStyle={styles.fieldBlock}
              />
              <View style={styles.dateRow}>
                <TextField
                  label="Check in"
                  hint="HH:MM (24h)"
                  value={form.check_in}
                  onChangeText={(v) => setForm({ ...form, check_in: v })}
                  placeholder="09:00"
                  keyboardType="numbers-and-punctuation"
                  containerStyle={styles.dateField}
                />
                <TextField
                  label="Check out"
                  hint="HH:MM (24h)"
                  value={form.check_out}
                  onChangeText={(v) => setForm({ ...form, check_out: v })}
                  placeholder="18:00"
                  keyboardType="numbers-and-punctuation"
                  containerStyle={styles.dateField}
                />
              </View>
              <TextField
                label="Reason"
                required
                hint="Your approver sees this."
                value={form.reason}
                onChangeText={(v) => setForm({ ...form, reason: v })}
                placeholder="Forgot to punch / device error"
                multiline
                containerStyle={styles.fieldBlock}
              />
              {formError ? <Text style={styles.formError}>{formError}</Text> : null}
              <Button
                label="Submit correction"
                onPress={submitReg}
                loading={regularize.isPending}
              />
            </Card>
          ) : null}

          {approvals.length > 0 ? (
            <>
              <SectionHeader label={`Corrections to approve (${approvals.length})`} />
              {approvals.map((r) => (
                <RegularizationCard key={r.id} reg={r} showEmployee>
                  <View style={styles.btnRow}>
                    <Button
                      label="Reject"
                      variant="danger"
                      compact
                      style={styles.flex}
                      disabled={regBusy}
                      onPress={() => rejectReg.mutate({ id: r.id })}
                    />
                    <Button
                      label="Approve"
                      variant="success"
                      compact
                      style={styles.flex}
                      disabled={regBusy}
                      onPress={() => approveReg.mutate({ id: r.id })}
                    />
                  </View>
                </RegularizationCard>
              ))}
            </>
          ) : null}

          {mineRegs.length > 0 ? (
            <>
              <SectionHeader label="My corrections" />
              {mineRegs.slice(0, 4).map((r) => (
                <RegularizationCard key={r.id} reg={r} />
              ))}
            </>
          ) : null}

          {roster ? <RosterCard roster={roster} /> : null}

          <SectionHeader label="History" />
        </View>
      }
      ListEmptyComponent={
        <EmptyState title="No attendance records" hint="Your check-ins will appear here." />
      }
      renderItem={({ item }) => {
        const itemTone = STATUS_COLOR[item.status];
        return (
          <Card style={styles.rowCard} level={1}>
            <View style={[styles.dot, { backgroundColor: itemTone }]} />
            <View style={styles.flex}>
              <Text style={styles.rowDate}>{item.work_date}</Text>
              <Text style={typography.caption}>
                {hhmm(item.check_in)} → {hhmm(item.check_out)}
                {item.minutes != null ? ` · ${hoursLabel(item.minutes)}` : ''}
              </Text>
              {item.shift_code ? (
                <Text style={styles.rowShift}>{item.shift_code}</Text>
              ) : null}
            </View>
            <View style={styles.rowRight}>
              <Text style={[styles.rowStatus, { color: itemTone }]}>
                {STATUS_LABEL[item.status]}
              </Text>
              {(item.late_minutes ?? 0) > 0 ? (
                <Text style={styles.rowMeta}>Late {item.late_minutes}m</Text>
              ) : null}
              {(item.overtime_minutes ?? 0) > 0 ? (
                <Text style={[styles.rowMeta, { color: colors.ok }]}>
                  OT {item.overtime_minutes}m
                </Text>
              ) : null}
            </View>
          </Card>
        );
      }}
    />
  );
}

function SummaryCard({ summary }: { summary: AttendanceSummary }) {
  const holidayCount = summary.holidays.length;
  return (
    <>
      <SectionHeader label={`This month · ${summary.month}`} />
      <View style={styles.statGrid}>
        <StatTile label="Present" value={`${summary.present_days}/${summary.working_days}`} tone={colors.ok} />
        <StatTile label="Late" value={summary.late_days} tone={colors.warn} />
        <StatTile label="Overtime" value={hoursLabel(summary.overtime_minutes)} tone={colors.primary} />
        <StatTile label="Holidays" value={holidayCount} tone={colors.primary} />
      </View>
    </>
  );
}

function TimeBox({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <View style={[styles.timeBox, accent && { borderColor: accent }]}>
      <Text style={[styles.timeValue, accent && { color: accent }]}>{value}</Text>
      <Text style={styles.timeLabel}>{label}</Text>
    </View>
  );
}

function MetricChip({ label, tone }: { label: string; tone: string }) {
  return <Badge label={label} color={tone} />;
}

function RegularizationCard({
  reg,
  showEmployee,
  children,
}: {
  reg: AttendanceRegularization;
  showEmployee?: boolean;
  children?: React.ReactNode;
}) {
  const tone = REG_COLOR[reg.status] ?? colors.muted;
  return (
    <Card style={styles.regCard}>
      <View style={styles.rowTop}>
        <View style={styles.flex}>
          <Text style={styles.regTitle}>
            {showEmployee ? `${reg.employee_name ?? 'Employee'} · ` : ''}
            {reg.work_date}
          </Text>
          <Text style={typography.caption}>
            {reg.requested_in ? `In ${hhmm(reg.requested_in)}` : 'In —'}
            {'  ·  '}
            {reg.requested_out ? `Out ${hhmm(reg.requested_out)}` : 'Out —'}
          </Text>
        </View>
        <Badge label={reg.status_label.toUpperCase()} color={tone} />
      </View>
      <Text style={styles.reason}>{reg.reason}</Text>
      {reg.decided_note ? <Text style={styles.note}>Note: {reg.decided_note}</Text> : null}
      {children}
    </Card>
  );
}

function RosterCard({ roster }: { roster: Roster }) {
  const [collapsed, setCollapsed] = useState(false);
  const here = roster.rows.filter(
    (r: RosterRow) => r.attendance?.check_in && !r.attendance?.check_out,
  ).length;
  const late = roster.rows.filter((r) => (r.attendance?.late_minutes ?? 0) > 0).length;
  return (
    <Card style={styles.rosterCard}>
      <Pressable
        onPress={() => setCollapsed((c) => !c)}
        style={styles.rosterHead}
        accessibilityRole="button"
        accessibilityLabel={`Team roster, ${roster.rows.length} staff`}
        accessibilityState={{ expanded: !collapsed }}
      >
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>Team roster</Text>
          <Text style={typography.caption}>
            {roster.dept ?? 'All departments'} · {here} on site · {late} late ·{' '}
            {roster.rows.length} staff
          </Text>
        </View>
        <Ionicons
          name={collapsed ? 'chevron-down' : 'chevron-up'}
          size={18}
          color={colors.textLight}
        />
      </Pressable>

      {!collapsed ? (
        <View style={styles.rosterBody}>
          <Divider />
          {roster.rows.map((r) => (
            <View key={r.employee_id} style={styles.rosterRow}>
              <Monogram label={r.name} seed={r.employee_id} size={32} />
              <View style={styles.flex}>
                <Text style={styles.rosterName}>{r.name}</Text>
                <Text style={typography.caption}>{r.code}</Text>
              </View>
              <Text
                style={[
                  styles.rosterMeta,
                  r.attendance?.check_in && { color: colors.ok, fontWeight: '700' },
                  (r.attendance?.late_minutes ?? 0) > 0 && { color: colors.warn },
                ]}
              >
                {r.attendance?.check_in ? hhmm(r.attendance.check_in) : 'absent'}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  hero: {
    backgroundColor: colors.primaryDeep,
    borderColor: colors.primaryDeep,
    marginTop: spacing.sm,
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  heroDate: { ...typography.title, color: '#ffffff' },
  heroSub: { color: 'rgba(255,255,255,0.72)', marginTop: 2 },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginVertical: spacing.lg,
  },
  timeBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  timeValue: { ...typography.title, color: '#ffffff' },
  timeLabel: { ...typography.caption, color: 'rgba(255,255,255,0.7)', marginTop: 4, letterSpacing: 0.8 },
  shiftWindow: { ...typography.caption, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm, justifyContent: 'center' },
  heroBtn: { marginTop: spacing.md },
  closedNote: { ...typography.caption, color: 'rgba(255,255,255,0.8)', textAlign: 'center', marginTop: spacing.sm },
  regLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.md,
    paddingVertical: spacing.xs,
  },
  regLinkText: { ...typography.caption, color: '#ffffff', fontWeight: '700' },
  form: { ...formWidth, marginTop: spacing.md },
  fieldBlock: { marginBottom: spacing.md },
  dateRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  dateField: { flex: 1 },
  formError: { ...typography.caption, color: colors.danger, marginBottom: spacing.sm },
  regCard: { marginBottom: spacing.sm },
  regTitle: { ...typography.body, fontWeight: '700' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  reason: { ...typography.bodyMuted, marginTop: spacing.sm, fontStyle: 'italic' },
  note: { ...typography.caption, marginTop: 6 },
  btnRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  rowShift: { ...typography.caption, color: colors.textLight, marginTop: 2 },
  rowRight: { alignItems: 'flex-end', gap: 2 },
  rowMeta: { ...typography.caption, fontSize: 10, color: colors.warn, fontWeight: '700' },
  rosterCard: { marginTop: spacing.lg },
  rosterHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { ...typography.section },
  rosterBody: { marginTop: spacing.md },
  rosterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rosterName: { ...typography.body, fontWeight: '600' },
  rosterMeta: { ...typography.caption, color: colors.muted, fontWeight: '600' },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rowDate: { ...typography.body, fontWeight: '600' },
  rowStatus: { ...typography.caption, fontWeight: '700' },
});
