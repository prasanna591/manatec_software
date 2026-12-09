import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import {
  useExpenseApprovals,
  useExpenseCancel,
  useExpenseCreate,
  useExpenseDecide,
  useExpensesMe,
} from '../api/hooks';
import { EXPENSE_CATEGORIES, type ExpenseClaim } from '../api/types';
import {
  Badge,
  Button,
  Card,
  Chip,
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

function money(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

interface Form {
  category: string;
  amount: string;
  date: string;
  description: string;
}

export default function ExpensesScreen() {
  const me = useExpensesMe();
  const approvals = useExpenseApprovals();
  const createClaim = useExpenseCreate();
  const approve = useExpenseDecide(true);
  const reject = useExpenseDecide(false);
  const cancel = useExpenseCancel();

  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void me.refetch();
    void approvals.refetch();
  }, [me.refetch, approvals.refetch]);
  useRefreshOnFocus(refresh);

  const claims = me.data ?? [];
  const queue = approvals.data ?? [];

  const summary = useMemo(() => {
    let approvedTotal = 0;
    let pending = 0;
    for (const c of claims) {
      if (c.status === 'approved') approvedTotal += c.amount;
      if (c.status === 'pending') pending += 1;
    }
    return { approvedTotal, pending };
  }, [claims]);

  const submit = useCallback(() => {
    if (!form) return;
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Enter an amount greater than zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
      setFormError('Enter the expense date as YYYY-MM-DD.');
      return;
    }
    if (!form.description.trim()) {
      setFormError('Describe what the expense was for.');
      return;
    }
    setFormError(null);
    createClaim.mutate(
      {
        category: form.category,
        amount,
        expense_date: form.date,
        description: form.description.trim(),
      },
      { onSuccess: () => setForm(null) },
    );
  }, [form, createClaim]);

  if (me.isLoading) return <ScreenSkeleton label="Loading expense claims" tiles={2} rows={4} />;

  const error =
    formError ??
    me.error?.message ??
    approvals.error?.message ??
    createClaim.error?.message ??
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
        <StatTile label="Approved value" value={money(summary.approvedTotal)} tone={colors.ok} />
        <StatTile label="Awaiting approval" value={summary.pending} tone={colors.warn} />
      </View>

      <Button
        label={form ? 'Cancel' : '+ New claim'}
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
          setForm((f) =>
            f ? null : { category: 'travel', amount: '', date: todayIso(), description: '' },
          );
        }}
        style={styles.cta}
      />

      {form ? (
        <Card level={2} style={styles.form}>
          <SectionHeader label="New expense claim" />
          <SectionHeader label="Category" />
          <View style={styles.chipRow}>
            {EXPENSE_CATEGORIES.map((category) => (
              <Chip
                key={category}
                label={category.toUpperCase()}
                active={form.category === category}
                onPress={() => setForm({ ...form, category })}
              />
            ))}
          </View>
          <TextField
            label="Amount (INR)"
            required
            value={form.amount}
            onChangeText={(v) => setForm({ ...form, amount: v })}
            placeholder="0"
            keyboardType="decimal-pad"
            containerStyle={styles.field}
          />
          <TextField
            label="Expense date"
            required
            hint="YYYY-MM-DD"
            value={form.date}
            onChangeText={(v) => setForm({ ...form, date: v })}
            keyboardType="numbers-and-punctuation"
            containerStyle={styles.field}
          />
          <TextField
            label="Description"
            required
            value={form.description}
            onChangeText={(v) => setForm({ ...form, description: v })}
            placeholder="e.g. Cab to supplier site"
            containerStyle={styles.field}
          />
          <Button label="Submit claim" onPress={submit} loading={createClaim.isPending} />
        </Card>
      ) : null}

      {queue.length > 0 ? (
        <>
          <SectionHeader label={`Approvals · ${queue.length}`} />
          {queue.map((claim) => (
            <ClaimCard
              key={claim.id}
              claim={claim}
              showEmployee
              actions={
                <View style={styles.actionRow}>
                  <Button
                    label="Reject"
                    variant="secondary"
                    compact
                    onPress={() => reject.mutate({ id: claim.id })}
                    loading={reject.isPending}
                    style={styles.actionBtn}
                  />
                  <Button
                    label="Approve"
                    variant="success"
                    compact
                    onPress={() => approve.mutate({ id: claim.id })}
                    loading={approve.isPending}
                    style={styles.actionBtn}
                  />
                </View>
              }
            />
          ))}
        </>
      ) : null}

      <SectionHeader label="My claims" />
      {claims.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title="No claims yet"
          hint="Raise a claim above and it will appear here."
        />
      ) : (
        claims.map((claim) => (
          <ClaimCard
            key={claim.id}
            claim={claim}
            actions={
              claim.status === 'pending' ? (
                <Button
                  label="Withdraw"
                  variant="secondary"
                  compact
                  onPress={() => cancel.mutate(claim.id)}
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

function ClaimCard({
  claim,
  showEmployee,
  actions,
}: {
  claim: ExpenseClaim;
  showEmployee?: boolean;
  actions?: ReactNode;
}) {
  const tone = STATUS_COLOR[claim.status] ?? colors.muted;
  return (
    <Card style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>
            {showEmployee && claim.employee_name ? claim.employee_name : claim.claim_no}
          </Text>
          <Text style={typography.caption}>
            {claim.claim_no} · {claim.category.toUpperCase()} · {claim.expense_date}
          </Text>
        </View>
        <Text style={styles.amount}>{money(claim.amount)}</Text>
      </View>
      <Text style={styles.description}>{claim.description}</Text>
      {claim.decided_note ? (
        <KeyValue label="Decision note" value={claim.decided_note} />
      ) : null}
      <View style={styles.cardBottom}>
        <Badge label={claim.status_label} color={tone} />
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
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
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
