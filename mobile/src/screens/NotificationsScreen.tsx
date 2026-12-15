import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { useMarkRead, useNotifications } from '../api/hooks';
import type { Notification } from '../api/types';
import {
  Chip,
  EmptyState,
  ErrorBanner,
  Card,
  Divider,
  ListSkeleton,
  PriorityChip,
  ServiceRow,
} from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { useRefreshOnFocus } from '../hooks';
import { ripple } from '../motion';
import { colors, formatDateTime, priorityColor, radius, spacing, typography, withAlpha } from '../theme';
import { setUnread } from '../unread';

type Tab = 'all' | 'unread';

export default function NotificationsScreen() {
  const navigation = useNavigation<any>();
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>('all');

  const {
    data,
    isLoading: loading,
    isFetching: refreshing,
    error: queryError,
    refetch: refresh,
  } = useNotifications(false);

  const markReadMutation = useMarkRead();

  const items = data ?? [];
  const unreadCount = items.filter((n) => !n.read).length;

  useEffect(() => {
    setUnread(unreadCount);
  }, [unreadCount]);

  useRefreshOnFocus(refresh);

  const markRead = useCallback(
    async (n: Notification) => {
      if (n.read) return;
      try {
        await markReadMutation.mutateAsync(n.id);
      } catch {
        // `error` from the query/mutation below renders the banner.
      }
    },
    [markReadMutation],
  );

  const visible = useMemo(
    () => (tab === 'unread' ? items.filter((n) => !n.read) : items),
    [tab, items],
  );

  const error = queryError?.message ?? markReadMutation.error?.message ?? null;

  return (
    <View style={styles.screen}>
      <View style={styles.tabs}>
        {(['all', 'unread'] as Tab[]).map((t) => (
          <Chip
            key={t}
            label={t === 'all' ? `All (${items.length})` : `Unread (${unreadCount})`}
            accessibilityLabel={
              t === 'all' ? `All notifications, ${items.length}` : `Unread notifications, ${unreadCount}`
            }
            active={tab === t}
            onPress={() => setTab(t)}
          />
        ))}
      </View>

      {(can('Notifications', 'view') || can('Helpdesk', 'view')) ? (
        <View style={styles.shortcuts}>
          <Card level={1} style={styles.shortcutsCard}>
            <ServiceRow icon="chatbubbles-outline" title="Messages" subtitle="Direct messages with your team" seed="Chat" onPress={() => navigation.navigate('Chat')} />
            {can('Notifications', 'view') ? <Divider /> : null}
            {can('Notifications', 'view') ? (
              <ServiceRow icon="megaphone-outline" title="Company notices" subtitle="Official announcements" seed="Notices" onPress={() => navigation.navigate('Notices')} />
            ) : null}
            {can('Notifications', 'view') && can('Helpdesk', 'view') ? <Divider /> : null}
            {can('Helpdesk', 'view') ? (
              <ServiceRow icon="headset-outline" title="Helpdesk" subtitle="IT, HR & facilities support" seed="Helpdesk" onPress={() => navigation.navigate('Helpdesk')} />
            ) : null}
          </Card>
        </View>
      ) : null}

      {error ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={error} onRetry={() => void refresh()} />
        </View>
      ) : null}

      {loading ? (
        <ListSkeleton label="Loading notifications" rows={6} />
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(n) => String(n.id)}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={colors.primary}
              onRefresh={() => void refresh()}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title={tab === 'unread' ? 'You are all caught up' : 'No notifications'}
              hint={tab === 'unread' ? 'Nothing needs your attention.' : 'Updates will land here.'}
            />
          }
          renderItem={({ item }) => {
            const tone = priorityColor[item.priority] ?? colors.muted;
            return (
              <Pressable
                onPress={() => void markRead(item)}
                style={({ pressed }) => [styles.card, !item.read && styles.cardUnread, pressed && styles.cardPressed]}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                accessibilityHint={item.read ? 'Notification' : 'Unread notification, marks it as read'}
                accessibilityState={{ selected: !item.read }}
                {...ripple(colors.primary)}
              >
                <View style={[styles.rail, { backgroundColor: tone }]} />
                <View style={styles.flex}>
                  <View style={styles.header}>
                    {!item.read ? <View style={styles.dot} /> : null}
                    <Text style={styles.title} numberOfLines={2}>
                      {item.title}
                    </Text>
                    <PriorityChip priority={item.priority} />
                  </View>
                  {item.body ? <Text style={styles.body}>{item.body}</Text> : null}
                  <Text style={typography.caption} numberOfLines={1}>
                    {item.entity_type ? `${item.entity_type.replace(/_/g, ' ')} ${item.entity_ref ?? ''} · ` : ''}
                    {formatDateTime(item.created_at)}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  tabs: { flexDirection: 'row', padding: spacing.md, gap: spacing.sm },
  shortcuts: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  shortcutsCard: { padding: spacing.sm },
  bannerWrap: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  list: { padding: spacing.md, paddingTop: 0, paddingBottom: spacing.xxl },
  card: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardUnread: { borderColor: colors.primary, backgroundColor: withAlpha(colors.primary, 0.05) },
  cardPressed: { opacity: 0.75 },
  rail: { width: 3, borderRadius: 2 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  title: { ...typography.body, fontWeight: '700', flexShrink: 1 },
  body: { ...typography.bodyMuted, marginTop: 4 },
});