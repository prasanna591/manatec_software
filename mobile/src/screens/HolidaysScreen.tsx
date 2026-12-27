import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import { useHolidayCreate, useHolidayDelete, useHolidays } from '../api/hooks';
import type { Holiday } from '../api/types';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBanner,
  ScreenSkeleton,
  SearchBar,
  SectionHeader,
  StatStrip,
  TextField,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, formWidth, isValidIsoDate, radius, spacing, todayIso, typography } from '../theme';

const KINDS: { value: string; label: string }[] = [
  { value: 'public', label: 'Public' },
  { value: 'festival', label: 'Festival' },
  { value: 'optional', label: 'Optional' },
];

const KIND_COLOR: Record<string, string> = {
  public: colors.primary,
  festival: colors.warn,
  optional: colors.muted,
};

function monthLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 7);
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function fullDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

interface Form {
  name: string;
  date: string;
  kind: string;
  note: string;
}

export default function HolidaysScreen() {
  const { can } = useAuth();
  const thisYear = Number(todayIso().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const query = useHolidays(year);
  const createHoliday = useHolidayCreate();
  const deleteHoliday = useHolidayDelete();

  const canManage = can('Holidays', 'create') || can('Admin', 'create');
  const canDelete = can('Holidays', 'delete') || can('Admin', 'delete');

  const holidays = useMemo(
    () => [...(query.data ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
    [query.data],
  );
  const today = todayIso();
  // keep derived state hooks above any early return
  const visibleHolidays = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return holidays;
    return holidays.filter((h) => `${h.name} ${h.kind} ${h.note ?? ''} ${h.date}`.toLowerCase().includes(q));
  }, [holidays, search]);

  const refresh = useCallback(() => void query.refetch(), [query.refetch]);
  useRefreshOnFocus(refresh);

  const submit = useCallback(() => {
    if (!form) return;
    if (!form.name.trim() || !isValidIsoDate(form.date)) {
      setFormError('Enter a name and a date (YYYY-MM-DD).');
      return;
    }
    setFormError(null);
    createHoliday.mutate(
      { name: form.name.trim(), date: form.date, kind: form.kind, note: form.note.trim() },
      { onSuccess: () => setForm(null) },
    );
  }, [form, createHoliday]);

  if (query.isLoading) return <ScreenSkeleton label="Loading holiday calendar" rows={6} />;

  const error =
    formError ??
    query.error?.message ??
    createHoliday.error?.message ??
    deleteHoliday.error?.message ??
    null;

  const upcoming = holidays.filter((h) => h.date >= today);
  const next = upcoming[0] ?? null;

  let lastMonth = '';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={query.isFetching && !query.isLoading}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
    >
      {error ? <ErrorBanner message={error} onRetry={refresh} /> : null}

      <View style={styles.yearRow}>
        <Chip label={String(thisYear)} active={year === thisYear} onPress={() => setYear(thisYear)} />
        <Chip
          label={String(thisYear + 1)}
          active={year === thisYear + 1}
          onPress={() => setYear(thisYear + 1)}
        />
      </View>

      <StatStrip
        items={[
          { label: `${year} holidays`, value: holidays.length, icon: 'calendar-outline', tone: colors.primary },
          { label: 'Upcoming', value: upcoming.length, icon: 'sparkles-outline', tone: colors.warn },
          { label: 'Showing', value: visibleHolidays.length, icon: 'search-outline', tone: colors.teal },
        ]}
      />
      <SearchBar value={search} onChangeText={setSearch} placeholder="Search holidays" accessibilityLabel="Search holidays" containerStyle={styles.search} />

      {next ? (
        <Card style={styles.nextCard}>
          <View style={styles.flex}>
            <Text style={styles.nextKicker}>NEXT HOLIDAY</Text>
            <Text style={styles.nextTitle}>{next.name}</Text>
            <Text style={typography.caption}>{fullDate(next.date)}</Text>
          </View>
          <Ionicons name="calendar" size={26} color={colors.primary} />
        </Card>
      ) : null}

      {canManage ? (
        <Button
          label={form ? 'Cancel' : '+ Add holiday'}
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
            setForm((f) => (f ? null : { name: '', date: todayIso(), kind: 'public', note: '' }));
          }}
          style={styles.cta}
        />
      ) : null}

      {form ? (
        <Card level={2} style={styles.form}>
          <SectionHeader label="New holiday" />
          <TextField
            label="Name"
            required
            value={form.name}
            onChangeText={(v) => setForm({ ...form, name: v })}
            placeholder="e.g. Diwali"
            containerStyle={styles.fieldBlock}
          />
          <TextField
            label="Date"
            required
            hint="YYYY-MM-DD"
            value={form.date}
            onChangeText={(v) => setForm({ ...form, date: v })}
            placeholder="YYYY-MM-DD"
            keyboardType="numbers-and-punctuation"
            containerStyle={styles.fieldBlock}
          />
          <SectionHeader label="Type" />
          <View style={styles.chipRow}>
            {KINDS.map((k) => (
              <Chip
                key={k.value}
                label={k.label}
                active={form.kind === k.value}
                onPress={() => setForm({ ...form, kind: k.value })}
              />
            ))}
          </View>
          <TextField
            label="Note"
            value={form.note}
            onChangeText={(v) => setForm({ ...form, note: v })}
            placeholder="Optional note for the floor"
            containerStyle={styles.fieldBlock}
          />
          <Button label="Save holiday" onPress={submit} loading={createHoliday.isPending} />
        </Card>
      ) : null}

      <SectionHeader label={`${year} calendar`} />
      {visibleHolidays.length === 0 ? (
        <EmptyState icon="calendar-outline" title={search.trim() ? 'No matches' : 'No holidays listed'} hint={search.trim() ? 'Try a different holiday name.' : 'Add the plant calendar above.'} />
      ) : (
        visibleHolidays.map((h) => {
          const month = monthLabel(h.date);
          const header = month !== lastMonth ? month : null;
          lastMonth = month;
          return (
            <View key={h.id}>
              {header ? <Text style={styles.month}>{header}</Text> : null}
              <HolidayRow
                holiday={h}
                past={h.date < today}
                onDelete={canDelete ? () => deleteHoliday.mutate(h.id) : undefined}
                deleting={deleteHoliday.isPending}
              />
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

function HolidayRow({
  holiday,
  past,
  onDelete,
  deleting,
}: {
  holiday: Holiday;
  past: boolean;
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const tone = KIND_COLOR[holiday.kind] ?? colors.muted;
  return (
    <Card style={[styles.row, past && styles.rowPast]} level={1}>
      <View style={[styles.dateChip, { borderColor: tone }]}>
        <Text style={[styles.dateDay, { color: tone }]}>
          {holiday.date.slice(8, 10)}
        </Text>
        <Text style={[styles.dateMonth, { color: tone }]}>
          {monthLabel(holiday.date).slice(0, 3).toUpperCase()}
        </Text>
      </View>
      <View style={styles.flex}>
        <Text style={[styles.rowTitle, past && styles.rowTitlePast]}>{holiday.name}</Text>
        <Text style={typography.caption}>
          {fullDate(holiday.date)}
          {holiday.note ? ` · ${holiday.note}` : ''}
        </Text>
      </View>
      <Badge label={holiday.kind.toUpperCase()} color={tone} />
      {onDelete ? (
        <Pressable
          onPress={onDelete}
          disabled={deleting}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${holiday.name}`}
          style={styles.trash}
        >
          <Ionicons name="trash-outline" size={18} color={colors.danger} />
        </Pressable>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  yearRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  search: { marginBottom: spacing.md },
  nextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  nextKicker: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  nextTitle: { ...typography.section, marginVertical: 2 },
  cta: { marginBottom: spacing.md },
  form: { ...formWidth, marginBottom: spacing.md },
  fieldBlock: { marginBottom: spacing.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  month: {
    ...typography.overline,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    color: colors.textLight,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm },
  rowPast: { opacity: 0.6 },
  dateChip: {
    width: 54,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  dateDay: { ...typography.title, fontWeight: '800' },
  dateMonth: { ...typography.caption, fontWeight: '700', fontSize: 10, letterSpacing: 0.6 },
  rowTitle: { ...typography.body, fontWeight: '700' },
  rowTitlePast: { color: colors.textLight },
  trash: { paddingLeft: spacing.xs },
});
