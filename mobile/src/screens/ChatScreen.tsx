import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import { useChatConversations, useChatThread, useSendChatMessage } from '../api/hooks';
import type { ChatConversation } from '../api/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Monogram,
  PageHeader,
  ScreenSkeleton,
  SearchBar,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { ripple } from '../motion';
import { colors, formatDateTime, radius, spacing, touch, typography } from '../theme';

export default function ChatScreen() {
  const { user } = useAuth();
  const [selected, setSelected] = useState<ChatConversation['user'] | null>(null);
  const [search, setSearch] = useState('');

  if (selected) {
    return <ThreadView userId={selected.id} name={selected.name} code={selected.code} onBack={() => setSelected(null)} />;
  }

  return <ConversationList search={search} setSearch={setSearch} onOpen={setSelected} currentUserId={user?.id} />;
}

function ConversationList({
  search,
  setSearch,
  onOpen,
  currentUserId,
}: {
  search: string;
  setSearch: (value: string) => void;
  onOpen: (user: ChatConversation['user']) => void;
  currentUserId?: number;
}) {
  const query = useChatConversations({ refetchInterval: 15000 });
  useRefreshOnFocus(query.refetch);

  const all = query.data ?? [];
  const totalUnread = all.reduce((sum, c) => sum + c.unread_count, 0);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter((c) => `${c.user.name} ${c.user.code} ${c.user.role ?? ''}`.toLowerCase().includes(q));
  }, [all, search]);

  if (query.isLoading) return <ScreenSkeleton label="Loading messages" rows={6} />;

  return (
    <View style={styles.screen}>
      <FlatList
        data={visible}
        keyExtractor={(c) => String(c.user.id)}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={query.isFetching && !query.isLoading}
            tintColor={colors.primary}
            onRefresh={() => void query.refetch()}
          />
        }
        ListHeaderComponent={
          <>
            <PageHeader eyebrow="Team" title="Messages" subtitle={totalUnread > 0 ? `${totalUnread} unread message${totalUnread === 1 ? '' : 's'}` : 'Direct messages with your team.'} />
            <SearchBar value={search} onChangeText={setSearch} placeholder="Search people" accessibilityLabel="Search people" containerStyle={styles.search} />
            {query.error ? <ErrorBanner message={query.error.message} onRetry={() => void query.refetch()} /> : null}
          </>
        }
        ListEmptyComponent={
          <EmptyState
            icon="chatbubbles-outline"
            title={search.trim() ? 'No people match' : 'No one to message yet'}
            hint={search.trim() ? 'Try a different name or employee code.' : 'Active colleagues will appear here.'}
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onOpen(item.user)}
            accessibilityRole="button"
            accessibilityLabel={`Message ${item.user.name}${item.unread_count ? `, ${item.unread_count} unread` : ''}`}
            {...ripple(colors.primary)}
            style={({ pressed }) => [styles.convCard, pressed && styles.convPressed]}
          >
            <Monogram label={item.user.name} seed={item.user.code} size={46} />
            <View style={styles.flex}>
              <View style={styles.convTop}>
                <Text style={styles.convName} numberOfLines={1}>{item.user.name}</Text>
                {item.last_message ? (
                  <Text style={typography.caption}>{formatDateTime(item.last_message.created_at)}</Text>
                ) : null}
              </View>
              <Text style={[styles.convPreview, item.unread_count > 0 && styles.convPreviewUnread]} numberOfLines={1}>
                {item.last_message
                  ? `${item.last_message.sender_id === currentUserId ? 'You: ' : ''}${item.last_message.body}`
                  : `${item.user.code}${item.user.role ? ` · ${item.user.role}` : ''}`}
              </Text>
            </View>
            {item.unread_count > 0 ? <Badge label={String(item.unread_count)} color={colors.primary} background={colors.primarySoft} /> : null}
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        )}
      />
    </View>
  );
}

function ThreadView({
  userId,
  name,
  code,
  onBack,
}: {
  userId: number;
  name: string;
  code: string;
  onBack: () => void;
}) {
  const { user } = useAuth();
  const threadQuery = useChatThread(userId, { refetchInterval: 10000 });
  const send = useSendChatMessage();
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList>(null);
  const messages = threadQuery.data ?? [];

  useEffect(() => {
    if (messages.length > 0) {
      // Let the list lay out first, then pin to the newest message.
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
    }
  }, [messages.length]);

  const submit = async () => {
    const body = draft.trim();
    if (!body || send.isPending) return;
    setDraft('');
    try {
      await send.mutateAsync({ recipientId: userId, body });
      await threadQuery.refetch();
    } catch {
      setDraft(body);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.threadHeader}>
        <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back to conversations" style={styles.backBtn} {...ripple(colors.primary)}>
          <Ionicons name="chevron-back" size={24} color={colors.primary} />
        </Pressable>
        <Monogram label={name} seed={code} size={40} />
        <View style={styles.flex}>
          <Text style={styles.threadName} numberOfLines={1}>{name}</Text>
          <Text style={typography.caption}>{code}</Text>
        </View>
      </View>

      {threadQuery.error ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={threadQuery.error.message} onRetry={() => void threadQuery.refetch()} />
        </View>
      ) : null}
      {send.error ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={send.error.message} />
        </View>
      ) : null}

      {threadQuery.isLoading ? (
        <ScreenSkeleton label="Loading conversation" rows={5} />
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={styles.threadList}
          ListEmptyComponent={
            <EmptyState icon="chatbubbles-outline" title="Say hello" hint={`Send your first message to ${name}.`} />
          }
          renderItem={({ item }) => {
            const mine = item.sender_id === user?.id;
            return (
              <View style={[styles.bubbleRow, mine ? styles.bubbleRowMine : styles.bubbleRowTheirs]}>
                <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                  <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>{item.body}</Text>
                  <Text style={[styles.bubbleTime, mine && styles.bubbleTimeMine]}>{formatDateTime(item.created_at)}</Text>
                </View>
              </View>
            );
          }}
        />
      )}

      <View style={styles.composer}>
        <View style={styles.composerInputWrap}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => void submit()}
            placeholder="Type a message…"
            placeholderTextColor={colors.textLight}
            accessibilityLabel="Message"
            returnKeyType="send"
            style={styles.composerInput}
            multiline
            maxLength={4000}
          />
        </View>
        <Button label="Send" compact onPress={() => void submit()} loading={send.isPending} disabled={!draft.trim()} style={styles.sendBtn} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  list: { padding: spacing.md, paddingBottom: spacing.xxl },
  search: { marginBottom: spacing.md },
  convCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    minHeight: 72,
  },
  convPressed: { backgroundColor: colors.cardSoft, borderColor: colors.primary },
  convTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  convName: { ...typography.body, fontWeight: '700', flexShrink: 1 },
  convPreview: { ...typography.caption, marginTop: 2 },
  convPreviewUnread: { color: colors.text, fontWeight: '700' },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: { minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
  threadName: { ...typography.body, fontWeight: '800' },
  bannerWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  threadList: { padding: spacing.md, paddingBottom: spacing.lg, gap: spacing.sm },
  bubbleRow: { flexDirection: 'row' },
  bubbleRowMine: { justifyContent: 'flex-end' },
  bubbleRowTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
  bubbleMine: { backgroundColor: colors.primary, borderBottomRightRadius: radius.sm },
  bubbleTheirs: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: radius.sm },
  bubbleText: { ...typography.body },
  bubbleTextMine: { color: '#ffffff' },
  bubbleTime: { ...typography.caption, fontSize: 10 },
  bubbleTimeMine: { color: 'rgba(255,255,255,0.8)' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  composerInputWrap: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.controlBorder,
    borderRadius: radius.lg,
    backgroundColor: colors.bgSoft,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
  },
  composerInput: { minHeight: 44, maxHeight: 110, fontSize: 15, color: colors.text, paddingVertical: spacing.sm },
  sendBtn: { minWidth: 76 },
});
