import { useCallback, useMemo } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useMySchedule } from '../api/hooks';
import type { MyScheduleDay } from '../api/types';
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  PageHeader,
  ScreenSkeleton,
  SectionHeader,
  StatStrip,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, radius, spacing, typography } from '../theme';

const IST_OFFSET_MIN = 330;

function hhmm(iso: string | null | undefined): string {
  if (!iso) return '--:--';
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
  const ms = Date.parse(hasTz ? iso : `${iso}Z`);
  if (Number.isNaN(ms)) return '--:--';
  const ist = new Date(ms + IST_OFFSET_MIN * 60_000);
  return `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
}

function dayLabel(iso: string): { day: string; date: string } {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return { day: iso, date: '' };
  return {
    day: d.toLocaleDateString(undefined, { weekday: 'short' }),
    date: String(d.getDate()).padStart(2, '0'),
  };
}

export default function ShiftsScreen() {
  const query = useMySchedule(14);
  const days = query.data?.days ?? [];
  const today = days[0] ?? null;

  const refresh = useCallback(() => void query.refetch(), [query.refetch]);
  useRefreshOnFocus(refresh);

  const upcoming = useMemo(
    () => days.filter((d) => d.shift || d.is_holiday).slice(0, 10),
    [days],
  );

  if (query.isLoading) return <ScreenSkeleton label="Loading shift roster" rows={6} />;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={query.isFetching && !query.isLoading}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
    >
      {query.error ? (
        <ErrorBanner message={query.error.message} onRetry={refresh} />
      ) : null}

      <PageHeader eyebrow="Roster" title="My shift" subtitle="Today and the next 14 days from the plant roster." />
      <StatStrip
        items={[
          { label: 'Shifts', value: days.filter((d) => d.shift).length, icon: 'time-outline', tone: colors.primary },
          { label: 'Holidays', value: days.filter((d) => d.is_holiday).length, icon: 'sparkles-outline', tone: colors.warn },
          { label: 'Off days', value: days.filter((d) => d.is_off && !d.is_holiday).length, icon: 'moon-outline', tone: colors.muted },
        ]}
      />

      {today ? <TodayHero day={today} /> : null}

      <SectionHeader label="Next 14 days" />
      {upcoming.length === 0 ? (
        <EmptyState
          icon="moon-outline"
          title="No shifts scheduled"
          hint="Your plant roster will appear once a shift is assigned."
        />
      ) : (
        upcoming.map((d) => <ScheduleRow key={d.date} day={d} />)
      )}
    </ScrollView>
  );
}

function TodayHero({ day }: { day: MyScheduleDay }) {
  const off = day.is_off && !day.is_holiday;
  return (
    <Card style={[styles.hero, off && styles.heroOff]}>
      <View style={styles.heroTop}>
        <View style={styles.flex}>
          <Text style={styles.heroKicker}>TODAY</Text>
          <Text style={styles.heroTitle}>
            {day.is_holiday
              ? day.holiday_name ?? 'Holiday'
              : day.shift
                ? day.shift.name
                : 'Weekly off'}
          </Text>
          <Text style={styles.heroSub}>
            {day.date} · {day.weekday}
          </Text>
        </View>
        <Ionicons
          name={day.is_holiday ? 'sparkles' : day.shift ? 'time' : 'moon'}
          size={28}
          color="rgba(255,255,255,0.85)"
        />
      </View>

      {day.shift ? (
        <View style={styles.window}>
          <Text style={styles.windowValue}>{hhmm(day.scheduled_in)}</Text>
          <Ionicons name="arrow-forward" size={16} color="rgba(255,255,255,0.6)" />
          <Text style={styles.windowValue}>{hhmm(day.scheduled_out)}</Text>
        </View>
      ) : (
        <Text style={styles.heroNote}>
          {day.is_holiday ? 'Plant holiday — no shift.' : 'No shift today. Enjoy the break.'}
        </Text>
      )}

      {day.attendance?.check_in ? (
        <Text style={styles.heroNote}>
          Checked in {hhmm(day.attendance.check_in)}
          {day.attendance.check_out ? ` · out ${hhmm(day.attendance.check_out)}` : ''}
        </Text>
      ) : null}
    </Card>
  );
}

function ScheduleRow({ day }: { day: MyScheduleDay }) {
  const { day: weekday, date } = dayLabel(day.date);
  const tone = day.is_holiday
    ? colors.warn
    : day.shift
      ? colors.primary
      : colors.muted;
  const label = day.is_holiday
    ? day.holiday_name ?? 'Holiday'
    : day.shift
      ? day.shift.code
      : 'OFF';
  return (
    <Card style={styles.row} level={1}>
      <View style={[styles.dateChip, { borderColor: tone }]}>
        <Text style={[styles.dateWeekday, { color: tone }]}>{weekday}</Text>
        <Text style={[styles.dateNum, { color: tone }]}>{date}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>
          {day.is_holiday ? day.holiday_name ?? 'Holiday' : day.shift?.name ?? 'Weekly off'}
        </Text>
        <Text style={typography.caption}>
          {day.shift
            ? `${hhmm(day.scheduled_in)} – ${hhmm(day.scheduled_out)}${day.shift.is_night_shift ? ' · night' : ''}`
            : day.is_holiday
              ? 'Plant holiday'
              : 'No shift assigned'}
        </Text>
      </View>
      <Badge label={label === 'OFF' ? 'OFF' : label} color={tone} />
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  hero: {
    backgroundColor: colors.primaryDeep,
    borderColor: colors.primaryDeep,
  },
  heroOff: { backgroundColor: colors.textLight, borderColor: colors.textLight },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  heroKicker: {
    ...typography.caption,
    color: 'rgba(255,255,255,0.7)',
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  heroTitle: { ...typography.title, color: '#ffffff', marginTop: 2 },
  heroSub: { ...typography.caption, color: 'rgba(255,255,255,0.75)', marginTop: 2 },
  window: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    marginTop: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  windowValue: { ...typography.title, color: '#ffffff' },
  heroNote: {
    ...typography.caption,
    color: 'rgba(255,255,255,0.82)',
    marginTop: spacing.md,
    textAlign: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm },
  dateChip: {
    width: 52,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  dateWeekday: { ...typography.caption, fontWeight: '800', textTransform: 'uppercase' },
  dateNum: { ...typography.section },
  rowTitle: { ...typography.body, fontWeight: '700' },
});
