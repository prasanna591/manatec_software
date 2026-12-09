import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import {
  useOvertimeApprovals,
  useOvertimeCancel,
  useOvertimeCreate,
  useOvertimeDecide,
  useOvertimeMe,
} from '../api/hooks';
import type { OvertimeRequest } from '../api/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  KeyValue,
  ScreenSkeleton,
  SectionHeader,
  StatTile,
  TextField,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, spacing, typography } from '../theme';

const STATUS_COLOR: Record<string, string> = {
  pending: colors.warn,
  approved: colors.ok,
  rejected: colors.danger,
  cancelled: colors.muted,
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

interface Form {
  date: string;
  minutes: string;
  reason: string;
}

export default function OvertimeScreen() {
  const me = useOvertimeMe();
  const approvals = useOvertimeApprovals();
  const createRequest = useOvertimeCreate();
  const approve = useOvertimeDecide(true);
  const reject = useOvertimeDecide(false);
  const cancel = useOvertimeCancel();

  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void me.refetch();
    void approvals.refetch();
  }, [me.refetch, approvals.refetch]);
  useRefreshOnFocus(refresh);

  const rows = me.data ?? [];
  const queue = approvals.data ?? [];

  const summary = useMemo(() => {
    const month = todayIso().slice(0, 7);
    let monthMinutes = 0;
    let pending = 0;
    for (const r of rows) {
      if (r.status === 'approved' && r.work_date.startsWith(month)) monthMinutes += r.minutes;
      if (r.status === 'pending') pending += 1;
    }
    return { monthMinutes, pending };
  }, [rows]);

  const submit = useCallback(() => {
    if (!form) return;
    const minutes = Number(form.minutes);
    if (!Number.isFinite(minutes) || minutes < 15) {
      setFormError('Enter at least 15 minutes of overtime.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
      setFormError('Enter the work date as YYYY-MM-DD.');
      return;
    }
    if (!form.reason.trim()) {
      setFormError('Give a reason for the overtime.');
      return;
    }
    setFormError(null);
    createRequest.mutate(
      { work_date: form.date, minutes, reason: form.reason.trim() },
      { onSuccess: () => setForm(null) },
    );
  }, [form, createRequest]);

  if (me.isLoading) return <ScreenSkeleton label="Loading overtime" tiles={2} rows={4} />;

  const error =
    formError ??
    me.error?.message ??
    approvals.error?.message ??
    createRequest.error?.message ??
    approve.error?.message ??
    reject.error?.message ??
    cancel.error?.message ??
    null;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={me.isFetching && !me.isLoading}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
    >
      {error ? <ErrorBanner message={error} onRetry={refresh} /> : null}

      <View style={styles.statRow}>
        <StatTile label="OT this month" value={duration(summary.monthMinutes)} tone={colors.ok} />
        <StatTile label="Awaiting approval" value={summary.pending} tone={colors.warn} />
      </View>

      <Button
        label={form ? 'Cancel' : '+ New OT request'}
        variant={form ? 'secondary' : 'primary'}
        icon={
          <Ionicons
            name={form ? 'close' : 'add'}
            size={17}
            color={form ? colors.text : '#ffffff'}
          />
        }
        onPress={() => {
          setFormError(null);
          setForm((f) => (f ? null : { date: todayIso(), minutes: '', reason: '' }));
        }}
        style={styles.cta}
      />

      {form ? (
        <Card level={2} style={styles.form}>
          <SectionHeader label="New overtime request" />
          <TextField
            label="Work date"
            required
            hint="YYYY-MM-DD"
            value={form.date}
            onChangeText={(v) => setForm({ ...form, date: v })}
            keyboardType="numbers-and-punctuation"
            containerStyle={styles.field}
          />
          <TextField
            label="Minutes"
            required
            hint="Minimum 15 minutes"
            value={form.minutes}
            onChangeText={(v) => setForm({ ...form, minutes: v })}
            keyboardType="number-pad"
            containerStyle={styles.field}
          />
          <TextField
            label="Reason"
            required
            value={form.reason}
            onChangeText={(v) => setForm({ ...form, reason: v })}
            placeholder="e.g. Breakdown recovery"
            containerStyle={styles.field}
          />
          <Button label="Submit request" onPress={submit} loading={createRequest.isPending} />
        </Card>
      ) : null}

      {queue.length > 0 ? (
        <>
          <SectionHeader label={`Approvals · ${queue.length}`} />
          {queue.map((row) => (
            <OvertimeCard
              key={row.id}
              row={row}
              showEmployee
              actions={
                <View style={styles.actionRow}>
                  <Button
                    label="Reject"
                    variant="secondary"
                    compact
                    onPress={() => reject.mutate({ id: row.id })}
                    loading={reject.isPending}
                    style={styles.actionBtn}
                  />
                  <Button
                    label="Approve"
                    variant="success"
                    compact
                    onPress={() => approve.mutate({ id: row.id })}
                    loading={approve.isPending}
                    style={styles.actionBtn}
                  />
                </View>
              }
            />
          ))}
        </>
      ) : null}

      <SectionHeader label="My requests" />
      {rows.length === 0 ? (
        <EmptyState
          icon="time-outline"
          title="No overtime yet"
          hint="Raise a request above; approved minutes feed your attendance."
        />
      ) : (
        rows.map((row) => (
          <OvertimeCard
            key={row.id}
            row={row}
            actions={
              row.status === 'pending' ? (
                <Button
                  label="Withdraw"
                  variant="secondary"
                  compact
                  onPress={() => cancel.mutate(row.id)}
                  loading={cancel.isPending}
                />
              ) : undefined
            }
          />
        ))
      )}
    </ScrollView>
  );
}

function OvertimeCard({
  row,
  showEmployee,
  actions,
}: {
  row: OvertimeRequest;
  showEmployee?: boolean;
  actions?: ReactNode;
}) {
  const tone = STATUS_COLOR[row.status] ?? colors.muted;
  return (
    <Card style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>
            {showEmployee && row.employee_name ? row.employee_name : row.req_no}
          </Text>
          <Text style={typography.caption}>
            {row.req_no} · {row.work_date}
          </Text>
        </View>
        <Text style={styles.amount}>{duration(row.minutes)}</Text>
      </View>
      <Text style={styles.description}>{row.reason}</Text>
      {row.decided_note ? <KeyValue label="Decision note" value={row.decided_note} /> : null}
      <View style={styles.cardBottom}>
        <Badge label={row.status_label} color={tone} />
        {actions}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  statRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  cta: { marginBottom: spacing.md },
  form: { marginBottom: spacing.md },
  field: { marginBottom: spacing.md },
  card: { marginBottom: spacing.sm },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  cardTitle: { ...typography.body, fontWeight: '700' },
  amount: { ...typography.amount, fontSize: 16 },
  description: { ...typography.bodyMuted, marginTop: spacing.xs },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: { minWidth: 96 },
});
