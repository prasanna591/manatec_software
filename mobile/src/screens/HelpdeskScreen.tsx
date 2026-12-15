import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import {
  useHelpdeskAction,
  useHelpdeskCreate,
  useHelpdeskMe,
  useHelpdeskQueue,
} from '../api/hooks';
import {
  HELPDESK_CATEGORIES,
  HELPDESK_PRIORITIES,
  type HelpdeskTicket,
} from '../api/types';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBanner,
  PriorityChip,
  PageHeader,
  ScreenSkeleton,
  SearchBar,
  SectionHeader,
  StatStrip,
  TextField,
  type StatStripItem,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, formWidth, spacing, typography } from '../theme';

const STATUS_COLOR: Record<string, string> = {
  open: colors.warn,
  in_progress: colors.info,
  resolved: colors.ok,
  closed: colors.muted,
};

interface Form {
  category: string;
  priority: string;
  subject: string;
  description: string;
}

export default function HelpdeskScreen() {
  const { can } = useAuth();
  const isHandler = can('Helpdesk', 'approve');

  const me = useHelpdeskMe();
  const queue = useHelpdeskQueue({ enabled: isHandler });
  const create = useHelpdeskCreate();
  const start = useHelpdeskAction('start');
  const resolve = useHelpdeskAction('resolve', {
    onSuccess: () => {
      setResolving(null);
      setResolution('');
    },
  });
  const close = useHelpdeskAction('close');

  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [resolving, setResolving] = useState<number | null>(null);
  const [resolution, setResolution] = useState('');
  const [search, setSearch] = useState('');

  const refresh = useCallback(() => {
    void me.refetch();
    if (isHandler) void queue.refetch();
  }, [me.refetch, queue.refetch, isHandler]);
  useRefreshOnFocus(refresh);

  const mine = me.data ?? [];
  const open = queue.data ?? [];

  const matches = useCallback(
    (ticket: HelpdeskTicket) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return [ticket.subject, ticket.description, ticket.category, ticket.priority, ticket.status, ticket.ticket_no, ticket.employee_name, ticket.department_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    },
    [search],
  );
  const mineVisible = useMemo(() => mine.filter(matches), [mine, matches]);
  const queueVisible = useMemo(() => open.filter(matches), [open, matches]);
  const mineOpen = mine.filter((t) => t.status === 'open' || t.status === 'in_progress').length;
  const mineResolved = mine.filter((t) => t.status === 'resolved' || t.status === 'closed').length;
  const queueStat: StatStripItem = { label: 'Queue', value: open.length, icon: 'people-outline', tone: colors.primary };

  const submit = useCallback(() => {
    if (!form) return;
    if (!form.subject.trim()) {
      setFormError('Give the ticket a short subject.');
      return;
    }
    setFormError(null);
    create.mutate(
      {
        category: form.category,
        subject: form.subject.trim(),
        description: form.description.trim(),
        priority: form.priority,
      },
      { onSuccess: () => setForm(null) },
    );
  }, [form, create]);

  if (me.isLoading) return <ScreenSkeleton label="Loading helpdesk" rows={4} />;

  const error =
    formError ??
    me.error?.message ??
    queue.error?.message ??
    create.error?.message ??
    start.error?.message ??
    resolve.error?.message ??
    close.error?.message ??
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

      <PageHeader
        eyebrow="Support"
        title="Helpdesk"
        subtitle="Raise a ticket or follow support work in one place."
        right={<Ionicons name="headset" size={26} color={colors.primary} />}
      />
      <StatStrip
        items={[
          { label: 'My open', value: mineOpen, icon: 'ticket-outline', tone: colors.warn },
          { label: 'In progress', value: mine.filter((t) => t.status === 'in_progress').length, icon: 'construct-outline', tone: colors.info },
          ...(isHandler ? [queueStat] : []),
          { label: 'Resolved', value: mineResolved, icon: 'checkmark-circle-outline', tone: colors.ok },
        ]}
      />
      <SearchBar value={search} onChangeText={setSearch} placeholder="Search tickets, categories, people" accessibilityLabel="Search helpdesk tickets" containerStyle={styles.search} />

      <Button
        label={form ? 'Cancel' : '+ Raise a ticket'}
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
            f ? null : { category: 'it', priority: 'normal', subject: '', description: '' },
          );
        }}
        style={styles.cta}
      />

      {form ? (
        <Card level={2} style={styles.form}>
          <SectionHeader label="New support ticket" />
          <SectionHeader label="Category" />
          <View style={styles.chipRow}>
            {HELPDESK_CATEGORIES.map((category) => (
              <Chip
                key={category}
                label={category.toUpperCase()}
                active={form.category === category}
                onPress={() => setForm({ ...form, category })}
              />
            ))}
          </View>
          <SectionHeader label="Priority" />
          <View style={styles.chipRow}>
            {HELPDESK_PRIORITIES.map((priority) => (
              <Chip
                key={priority}
                label={priority.toUpperCase()}
                active={form.priority === priority}
                onPress={() => setForm({ ...form, priority })}
              />
            ))}
          </View>
          <TextField
            label="Subject"
            required
            value={form.subject}
            onChangeText={(v) => setForm({ ...form, subject: v })}
            placeholder="One line summary"
            containerStyle={styles.field}
          />
          <TextField
            label="Description"
            value={form.description}
            onChangeText={(v) => setForm({ ...form, description: v })}
            placeholder="What is happening, and where?"
            multiline
            containerStyle={styles.field}
          />
          <Button label="Submit ticket" onPress={submit} loading={create.isPending} />
        </Card>
      ) : null}

      {isHandler ? (
        <>
          <SectionHeader label={`Support queue · ${queueVisible.length}`} />
          {queueVisible.length === 0 ? (
            <EmptyState
              icon="checkmark-done-outline"
              title={search.trim() ? 'No matching tickets' : 'Queue is clear'}
              hint={search.trim() ? 'Try a different subject, category or person.' : 'No open tickets need attention right now.'}
            />
          ) : (
            queueVisible.map((ticket) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                showEmployee
                footer={
                  resolving === ticket.id ? (
                    <View style={styles.resolveBox}>
                      <TextField
                        label="Resolution"
                        required
                        value={resolution}
                        onChangeText={setResolution}
                        placeholder="How was it fixed?"
                        multiline
                        containerStyle={styles.field}
                      />
                      <View style={styles.actionRow}>
                        <Button
                          label="Cancel"
                          variant="secondary"
                          compact
                          onPress={() => {
                            setResolving(null);
                            setResolution('');
                          }}
                          style={styles.actionBtn}
                        />
                        <Button
                          label="Mark resolved"
                          variant="success"
                          compact
                          onPress={() =>
                            resolve.mutate({ id: ticket.id, resolution: resolution.trim() })
                          }
                          loading={resolve.isPending}
                          style={styles.actionBtn}
                        />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.actionRow}>
                      {ticket.status === 'open' ? (
                        <Button
                          label="Take"
                          variant="secondary"
                          compact
                          onPress={() => start.mutate({ id: ticket.id })}
                          loading={start.isPending}
                          style={styles.actionBtn}
                        />
                      ) : null}
                      <Button
                        label="Resolve"
                        variant="success"
                        compact
                        onPress={() => {
                          setResolving(ticket.id);
                          setResolution('');
                        }}
                        style={styles.actionBtn}
                      />
                    </View>
                  )
                }
              />
            ))
          )}
        </>
      ) : null}

      <SectionHeader label={`My tickets · ${mineVisible.length}`} />
      {mineVisible.length === 0 ? (
        <EmptyState
          icon="headset-outline"
          title={search.trim() ? 'No matching tickets' : 'No tickets raised'}
          hint={search.trim() ? 'Try a different search.' : 'Raise a ticket above for IT, HR or facilities.'}
        />
      ) : (
        mineVisible.map((ticket) => (
          <TicketCard
            key={ticket.id}
            ticket={ticket}
            footer={
              ticket.status === 'resolved' ? (
                <Button
                  label="Close ticket"
                  variant="secondary"
                  compact
                  onPress={() => close.mutate({ id: ticket.id })}
                  loading={close.isPending}
                />
              ) : undefined
            }
          />
        ))
      )}
    </ScrollView>
  );
}

function TicketCard({
  ticket,
  showEmployee,
  footer,
}: {
  ticket: HelpdeskTicket;
  showEmployee?: boolean;
  footer?: ReactNode;
}) {
  const tone = STATUS_COLOR[ticket.status] ?? colors.muted;
  return (
    <Card style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>{ticket.subject}</Text>
          <Text style={typography.caption}>
            {ticket.ticket_no} · {ticket.category.toUpperCase()}
            {showEmployee && ticket.employee_name ? ` · ${ticket.employee_name}` : ''}
            {ticket.department_name ? ` · ${ticket.department_name}` : ''}
          </Text>
        </View>
        <PriorityChip priority={ticket.priority} />
      </View>
      {ticket.description ? <Text style={styles.description}>{ticket.description}</Text> : null}
      {ticket.resolution ? (
        <Text style={styles.resolution}>Resolved: {ticket.resolution}</Text>
      ) : null}
      {ticket.assigned_name ? (
        <Text style={typography.caption}>Handled by {ticket.assigned_name}</Text>
      ) : null}
      <View style={styles.cardBottom}>
        <Badge label={ticket.status_label} color={tone} />
        {footer}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  search: { marginBottom: spacing.md },
  cta: { marginBottom: spacing.md },
  form: { ...formWidth, marginBottom: spacing.md },
  field: { marginBottom: spacing.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  card: { marginBottom: spacing.sm },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  cardTitle: { ...typography.body, fontWeight: '700' },
  description: { ...typography.bodyMuted, marginTop: spacing.xs },
  resolution: {
    ...typography.body,
    color: colors.ok,
    marginTop: spacing.sm,
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: { minWidth: 96 },
  resolveBox: { flex: 1, marginTop: spacing.sm },
});
