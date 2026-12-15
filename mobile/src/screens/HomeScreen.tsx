import { useCallback, useEffect } from 'react';
import { Animated, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useDashboardOverview, useMyTasks, useNotifications } from '../api/hooks';
import type { Task } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';
import {
  Badge,
  Button,
  Card,
  Divider,
  ErrorBanner,
  PriorityChip,
  QuickLaunchGrid,
  ScreenSkeleton,
  SectionHeader,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { ripple, usePressFeedback } from '../motion';
import { colors, formatDate, layout, radius, spacing, tabularNums, typography, withAlpha } from '../theme';
import { setUnread } from '../unread';

type IoniconName = keyof typeof Ionicons.glyphMap;

function greetingKey(): 'goodMorning' | 'goodAfternoon' | 'goodEvening' {
  const h = new Date().getHours();
  if (h < 12) return 'goodMorning';
  if (h < 17) return 'goodAfternoon';
  return 'goodEvening';
}

const isOpen = (t: Task) => t.status === 'open' || t.status === 'in_progress';

function HomeScreen() {
  const { user, can, offline, reconnect } = useAuth();
  const { t } = useI18n();
  const navigation = useNavigation<any>();
  const { width } = useWindowDimensions();
  // Two columns only when the content area (not just the viewport) is wide.
  const wide =
    Platform.OS === 'web' && width - layout.sidebar - layout.pagePad * 2 >= 860;
  const isManager = can('Dashboard', 'export');

  const overviewQuery = useDashboardOverview();
  const tasksQuery = useMyTasks();
  const notificationsQuery = useNotifications(true);

  const kpis = overviewQuery.data?.kpis ?? null;
  const tasks = tasksQuery.data ?? [];
  const alerts = notificationsQuery.data ?? [];

  useEffect(() => {
    setUnread(alerts.length);
  }, [alerts.length]);

  // Skeleton only for the very first load; later refetches drive the pull spinner.
  const loading = overviewQuery.isLoading || tasksQuery.isLoading || notificationsQuery.isLoading;
  const refreshing =
    !loading &&
    (overviewQuery.isFetching || tasksQuery.isFetching || notificationsQuery.isFetching);

  const refresh = useCallback(() => {
    void Promise.all([
      overviewQuery.refetch(),
      tasksQuery.refetch(),
      notificationsQuery.refetch(),
    ]);
  }, [overviewQuery.refetch, tasksQuery.refetch, notificationsQuery.refetch]);

  useRefreshOnFocus(refresh);

  const error =
    overviewQuery.error?.message ??
    tasksQuery.error?.message ??
    notificationsQuery.error?.message ??
    null;

  if (loading) return <ScreenSkeleton label="Loading your dashboard" tiles={4} cards={2} />;

  const openTasks = tasks.filter(isOpen);
  const approvals = openTasks.filter((t) => t.type === 'approval');
  const current = openTasks.find((t) => t.status === 'in_progress') ?? openTasks[0] ?? null;
  const urgent = alerts.filter(
    (n) => n.priority === 'urgent' || n.priority === 'high',
  );
  const upNext = openTasks.filter((t) => t.id !== current?.id).slice(0, 3);
  const firstName = (user?.employee?.name ?? user?.username ?? '').split(' ')[0];

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
    >
      <View style={styles.hero}>
        <View style={styles.heroOrbOne} />
        <View style={styles.heroOrbTwo} />

        <View style={styles.heroMeta}>
          <Text style={styles.heroBrand}>MANATEC DIGITAL</Text>
          <Text style={styles.heroDate}>{formatDate(new Date().toISOString())}</Text>
        </View>

        <Text style={styles.greeting}>
          {t(greetingKey())}
          {firstName ? `, ${firstName}` : ''}
        </Text>
        <Text style={styles.subtle}>
          {user?.role} · {user?.employee?.code ?? user?.username}
        </Text>

        <View style={styles.kpiRow}>
          <KpiTile
            icon="list"
            value={openTasks.length}
            label={t('openTasks')}
            onPress={() => navigation.navigate('Tasks')}
          />
          <KpiTile
            icon="ribbon"
            value={approvals.length}
            label={t('approvals')}
            alert={approvals.length > 0}
            onPress={() => navigation.navigate('Tasks')}
          />
          <KpiTile
            icon="notifications"
            value={alerts.length}
            label={t('unread')}
            alert={alerts.length > 0}
            onPress={() => navigation.navigate('Notifications')}
          />
        </View>
      </View>

      {offline ? (
        <Pressable
          style={styles.offlineStrip}
          onPress={() => void reconnect()}
          accessibilityRole="button"
          accessibilityLabel="Offline. Showing saved data. Tap to retry."
          {...ripple('#ffffff')}
        >
          <Ionicons name="cloud-offline-outline" size={16} color="#ffffff" />
          <Text style={styles.offlineText}>
            Offline — showing saved data. Tap to retry.
          </Text>
        </Pressable>
      ) : null}

      {error && !offline ? <ErrorBanner message={error} onRetry={refresh} /> : null}

      <SectionHeader label={t('quickLaunch')} />
      <QuickLaunchGrid
        items={[
          { icon: 'finger-print-outline', title: t('attendance'), subtitle: 'Check in/out & roster', seed: 'Attendance', onPress: () => navigation.navigate('Attendance') },
          { icon: 'calendar-outline', title: t('leave'), subtitle: 'Balance & apply', seed: 'Leave', onPress: () => navigation.navigate('Leave') },
          { icon: 'time-outline', title: t('myShift'), subtitle: 'Today & upcoming', seed: 'Shifts', onPress: () => navigation.navigate('Shifts') },
          { icon: 'sparkles-outline', title: t('holidays'), subtitle: 'Plant calendar', seed: 'Holidays', onPress: () => navigation.navigate('Holidays') },
          ...(can('Visits', 'view')
            ? [{ icon: 'walk-outline' as IoniconName, title: t('visits'), subtitle: 'Host & track visitors', seed: 'Visits', onPress: () => navigation.navigate('Visits') }]
            : []),
          { icon: 'checkmark-circle-outline', title: t('myWork'), subtitle: `${openTasks.length} open`, seed: 'Tasks', badge: openTasks.length || undefined, onPress: () => navigation.navigate('Tasks') },
        ]}
      />

      <View style={wide ? styles.columns : undefined}>
        <View style={wide ? styles.columnMain : undefined}>
      <SectionHeader label={current ? t('inProgress') : t('yourWork')} />
      <Card style={styles.card}>
        {current ? (
          <>
            <View style={styles.taskTop}>
              <Text style={styles.cardTitle} numberOfLines={2}>
                {current.title}
              </Text>
              <PriorityChip priority={current.priority} />
            </View>
            {current.description ? (
              <Text style={styles.cardBody} numberOfLines={3}>
                {current.description}
              </Text>
            ) : null}
            <View style={styles.metaRow}>
              <Badge
                label={current.status.replace('_', ' ').toUpperCase()}
                color={current.status === 'in_progress' ? colors.info : colors.muted}
              />
              {current.source_ref ? (
                <Text style={typography.caption}>{current.source_ref}</Text>
              ) : null}
            </View>
            <Button
              label={t('updateProgress')}
              compact
              style={styles.taskBtn}
              onPress={() => navigation.navigate('Tasks')}
            />
          </>
        ) : (
          <View style={styles.allClear}>
            <Ionicons name="checkmark-circle" size={28} color={colors.ok} />
            <Text style={styles.allClearText}>Nothing assigned. You are all caught up.</Text>
          </View>
        )}
      </Card>

      {urgent.length > 0 ? (
        <>
          <SectionHeader label={`${t('urgent')} (${urgent.length})`} />
          <Card style={styles.card}>
            {urgent.map((n, i) => (
              <View key={n.id}>
                {i > 0 ? <Divider /> : null}
                <View style={styles.urgentRow}>
                  <View style={styles.dot} />
                  <Text style={styles.urgentText} numberOfLines={2}>
                    {n.title}
                    {n.entity_ref ? ` · ${n.entity_ref}` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {upNext.length > 0 ? (
        <>
          <SectionHeader label={t('upNext')} action={t('viewAll')} onAction={() => navigation.navigate('Tasks')} />
          <Card style={styles.card}>
            {upNext.map((t, i) => (
              <View key={t.id}>
                {i > 0 ? <Divider /> : null}
                <Pressable
                  onPress={() => navigation.navigate('Tasks')}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.title}. Open tasks`}
                  {...ripple(colors.primary)}
                  style={styles.upNextRow}
                >
                  <View style={styles.upNextIcon}><Ionicons name="time-outline" size={18} color={colors.primary} /></View>
                  <View style={styles.upNextBody}>
                    <Text style={styles.upNextTitle} numberOfLines={2}>{t.title}</Text>
                    <Text style={typography.caption}>{t.status.replace('_', ' ')}{t.source_ref ? ` · ${t.source_ref}` : ''}</Text>
                  </View>
                  <PriorityChip priority={t.priority} />
                </Pressable>
              </View>
            ))}
          </Card>
        </>
      ) : null}

        </View>
        <View style={wide ? styles.columnSide : undefined}>
      <SectionHeader label={isManager ? t('operationsPulse') : t('operationsPulseReadonly')} />
      <Card style={styles.card}>
        <View style={styles.pulseRow}>
          <Text style={styles.pulseLabel}>Open orders</Text>
          <Text style={styles.pulseValue}>
            {kpis?.orders_open ?? 0} / {kpis?.orders ?? 0}
          </Text>
        </View>
        <View style={styles.pulseRow}>
          <Text style={styles.pulseLabel}>Delayed orders</Text>
          <Text
            style={[
              styles.pulseValue,
              (kpis?.delayed_orders ?? 0) > 0 && { color: colors.danger },
            ]}
          >
            {kpis?.delayed_orders ?? 0}
          </Text>
        </View>
        <View style={styles.pulseRow}>
          <Text style={styles.pulseLabel}>Pending tasks</Text>
          <Text style={styles.pulseValue}>{kpis?.pending_tasks ?? 0}</Text>
        </View>
        {!isManager ? (
          <Text style={styles.readOnlyNote}>
            Plant-wide figures are informational for your role.
          </Text>
        ) : null}
      </Card>

      <SectionHeader label={t('quickActions')} />
      <Card style={styles.card}>
        <QuickAction icon="person-circle-outline" title="Profile" subtitle="Account & sign-in" onPress={() => navigation.navigate('Profile')} />
        <Divider />
        <QuickAction icon="checkmark-circle-outline" title="Review tasks" subtitle="Update progress and approvals" onPress={() => navigation.navigate('Tasks')} />
        <Divider />
        <QuickAction icon="notifications-outline" title="Check alerts" subtitle="Unread updates for your role" onPress={() => navigation.navigate('Notifications')} />
      </Card>
        </View>
      </View>
    </ScrollView>
  );
}

function KpiTile({
  icon,
  value,
  label,
  alert,
  onPress,
}: {
  icon: IoniconName;
  value: number;
  label: string;
  alert?: boolean;
  onPress: () => void;
}) {
  const { onPressIn, onPressOut, animatedStyle } = usePressFeedback();
  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      accessibilityHint="Shows more details"
      {...ripple(colors.primary)}
      style={({ pressed }) => [styles.kpi, pressed && styles.kpiPressed]}
    >
      <Animated.View style={[styles.kpiInner, animatedStyle]}>
        <View style={[styles.kpiIcon, alert && styles.kpiIconAlert]}>
          <Ionicons
            name={icon}
            size={16}
            color={alert ? colors.warnOnDark : 'rgba(255,255,255,0.9)'}
          />
        </View>
        <Text style={[styles.kpiValue, alert && styles.kpiAlert]}>{value}</Text>
        <Text style={styles.kpiLabel}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

function QuickAction({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: IoniconName;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const { onPressIn, onPressOut, animatedStyle } = usePressFeedback();
  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      {...ripple(colors.primary)}
      style={styles.quickRow}
    >
      <Animated.View style={[styles.quickInner, animatedStyle]}>
        <View style={styles.quickIcon}><Ionicons name={icon} size={20} color={colors.primary} /></View>
        <View style={styles.quickBody}>
          <Text style={styles.quickTitle}>{title}</Text>
          <Text style={typography.caption}>{subtitle}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  hero: {
    backgroundColor: colors.primaryDeep,
    borderRadius: radius.xl,
    padding: spacing.lg,
    paddingTop: spacing.md,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  heroOrbOne: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: withAlpha('#ffffff', 0.05),
    top: -90,
    right: -60,
  },
  heroOrbTwo: {
    position: 'absolute',
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: withAlpha('#ffffff', 0.04),
    bottom: -70,
    left: -40,
  },
  heroMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  heroBrand: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    color: 'rgba(255,255,255,0.55)',
  },
  heroDate: {
    fontSize: 10,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.55)',
  },
  greeting: { ...typography.title, color: '#ffffff' },
  subtle: { fontSize: 13, color: 'rgba(255,255,255,0.75)', marginTop: 2 },
  kpiRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  kpi: {
    flex: 1,
    backgroundColor: withAlpha('#ffffff', 0.12),
    borderRadius: radius.md,
  },
  kpiInner: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    gap: spacing.xs,
  },
  kpiPressed: { opacity: 0.8 },
  kpiIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: withAlpha('#ffffff', 0.14),
    marginBottom: 2,
  },
  kpiIconAlert: {
    backgroundColor: withAlpha(colors.warnOnDark, 0.22),
  },
  kpiValue: { fontSize: 24, fontWeight: '800', color: '#ffffff', ...tabularNums },
  kpiAlert: { color: colors.warnOnDark },
  kpiLabel: { fontSize: 11, color: 'rgba(255,255,255,0.75)', marginTop: 2 },
  card: { marginBottom: spacing.md },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xl },
  columnMain: { flex: 1.4, minWidth: 0 },
  columnSide: { flex: 1, minWidth: 0 },
  offlineStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.warn,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  offlineText: { color: '#ffffff', fontSize: 12, fontWeight: '700', flex: 1 },
  taskTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  cardTitle: { ...typography.body, fontWeight: '700', fontSize: 15, flex: 1 },
  cardBody: { ...typography.bodyMuted, marginTop: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  taskBtn: { marginTop: spacing.lg },
  allClear: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  allClearText: { ...typography.bodyMuted, textAlign: 'center' },
  urgentRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  urgentText: { ...typography.body, flex: 1 },
  pulseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  pulseLabel: { ...typography.caption, fontSize: 13 },
  pulseValue: { ...typography.body, fontWeight: '700' },
  readOnlyNote: { ...typography.caption, color: colors.warn, marginTop: spacing.sm },
  upNextRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 56 },
  upNextIcon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  upNextBody: { flex: 1, minWidth: 0 },
  upNextTitle: { ...typography.body, fontWeight: '700' },
  quickRow: { minHeight: 56, justifyContent: 'center' },
  quickInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  quickIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  quickBody: { flex: 1, minWidth: 0 },
  quickTitle: { ...typography.body, fontWeight: '700' },
});

export default HomeScreen;
