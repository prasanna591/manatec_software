import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import Ionicons from '@expo/vector-icons/Ionicons';

import { api } from '../api/client';
import { downloadAndShare } from '../api/download';
import {
  useDeleteTaskAttachment,
  useMyTasks,
  useSetTaskStatus,
  useTaskAttachments,
  useUploadTaskAttachment,
} from '../api/hooks';
import type { Task, TaskStatus } from '../api/types';
import { useRefreshOnFocus } from '../hooks';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBanner,
  PriorityChip,
  ScreenSkeleton,
  ServiceRow,
} from '../components/ui';
import { useAuth } from '../auth/AuthContext';
import { colors, formatDate, radius, spacing, typography } from '../theme';

type Filter = 'active' | 'all' | 'done';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'all', label: 'All' },
  { key: 'done', label: 'Done' },
];

const STATUS_TONE: Record<TaskStatus, string> = {
  open: colors.muted,
  in_progress: colors.info,
  done: colors.ok,
  cancelled: colors.danger,
};

function dueMeta(due: string | null): { text: string; overdue: boolean } {
  if (!due) return { text: 'No due date', overdue: false };
  const d = new Date(due);
  const today = new Date();
  const overdue = d.getTime() < today.getTime() && d.toDateString() !== today.toDateString();
  return { text: `${overdue ? 'Overdue' : 'Due'} ${formatDate(due)}`, overdue };
}

export default function TasksScreen() {
  const navigation = useNavigation<any>();
  const { can } = useAuth();
  const [filter, setFilter] = useState<Filter>('active');
  const [busyId, setBusyId] = useState<number | null>(null);

  const {
    data: tasks,
    isLoading: loading,
    isFetching: refreshing,
    error: queryError,
    refetch: refresh,
  } = useMyTasks();

  const setTaskStatus = useSetTaskStatus();

  // Errors surface through the shared banner, so the rejection is absorbed here
  // rather than escaping as an unhandled promise.
  const changeStatus = useCallback(
    async (task: Task, status: TaskStatus) => {
      setBusyId(task.id);
      try {
        await setTaskStatus.mutateAsync({ id: task.id, status });
      } catch {
        // `error` from the query/mutation below renders the banner.
      } finally {
        setBusyId(null);
      }
    },
    [setTaskStatus],
  );

  // React Query has no window focus on native, so tab switches never refetch.
  useRefreshOnFocus(refresh);

  const counts = useMemo(
    () => ({
      all: tasks?.length ?? 0,
      active: tasks?.filter((t) => t.status === 'open' || t.status === 'in_progress').length ?? 0,
      done: tasks?.filter((t) => t.status === 'done').length ?? 0,
    }),
    [tasks],
  );

  const visible = useMemo(() => {
    if (!tasks) return [];
    if (filter === 'active') return tasks.filter((t) => t.status === 'open' || t.status === 'in_progress');
    if (filter === 'done') return tasks.filter((t) => t.status === 'done');
    return tasks;
  }, [tasks, filter]);

  const errorMessage = queryError?.message ?? setTaskStatus.error?.message ?? null;

  if (loading) return <ScreenSkeleton label="Loading your tasks" rows={5} />;

  return (
    <View style={styles.screen}>
      <View style={styles.tabs}>
        {FILTERS.map((f) => (
          <Chip
            key={f.key}
            label={`${f.label} (${counts[f.key]})`}
            accessibilityLabel={`${f.label}, ${counts[f.key]} tasks`}
            active={filter === f.key}
            onPress={() => setFilter(f.key)}
          />
        ))}
      </View>

      {can('Training', 'view') ? (
        <View style={styles.shortcut}>
          <ServiceRow
            icon="chatbubble-outline"
            title="Training Feedback"
            subtitle="Rate and review completed sessions"
            seed="TrainingFeedback"
            onPress={() => navigation.navigate('TrainingFeedback')}
          />
        </View>
      ) : null}

      {errorMessage ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={errorMessage} onRetry={() => void refresh()} />
        </View>
      ) : null}

      <FlatList
        data={visible}
        keyExtractor={(t) => String(t.id)}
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
            title="No tasks here"
            hint={filter === 'active' ? 'Nothing outstanding. Enjoy the calm.' : 'Nothing in this view yet.'}
          />
        }
        renderItem={({ item }) => {
          const due = dueMeta(item.due_date);
          return (
            <Card style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.title} numberOfLines={2}>
                  {item.title}
                </Text>
                <View style={styles.badges}>
                  <PriorityChip priority={item.priority} />
                  <Badge label={item.status.replace('_', ' ')} color={STATUS_TONE[item.status]} />
                </View>
              </View>

              {item.description ? (
                <Text style={styles.body} numberOfLines={3}>
                  {item.description}
                </Text>
              ) : null}

              <View style={styles.metaRow}>
                <Text style={styles.meta}>{item.type.replace(/_/g, ' ')}</Text>
                {item.source_ref ? (
                  <>
                    <Text style={styles.metaDot}>·</Text>
                    <Text style={styles.meta}>{item.source_ref}</Text>
                  </>
                ) : null}
                <Text style={styles.metaDot}>·</Text>
                <Text style={[styles.meta, due.overdue && styles.overdue]}>{due.text}</Text>
              </View>

              <View style={styles.actions}>
                {item.status !== 'in_progress' && item.status !== 'done' ? (
                  <Button
                    label="Start"
                    variant="secondary"
                    compact
                    style={styles.flex}
                    disabled={busyId === item.id}
                    onPress={() => void changeStatus(item, 'in_progress')}
                  />
                ) : null}
                {item.status !== 'done' ? (
                  <Button
                    label="Complete"
                    compact
                    style={styles.flex}
                    disabled={busyId === item.id}
                    onPress={() => void changeStatus(item, 'done')}
                  />
                ) : (
                  <Button
                    label="Reopen"
                    variant="secondary"
                    compact
                    style={styles.flex}
                    disabled={busyId === item.id}
                    onPress={() => void changeStatus(item, 'open')}
                  />
                )}
              </View>

              <TaskAttachmentsSection taskId={item.id} />
            </Card>
          );
        }}
      />
    </View>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function TaskAttachmentsSection({ taskId }: { taskId: number }) {
  const attachmentsQuery = useTaskAttachments(taskId);
  const upload = useUploadTaskAttachment();
  const remove = useDeleteTaskAttachment();
  const [error, setError] = useState<string | null>(null);
  const items = attachmentsQuery.data ?? [];

  const attach = async () => {
    setError(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      await upload.mutateAsync({
        taskId,
        file: { uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/octet-stream' },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Attachment upload failed.');
    }
  };

  const open = async (id: number, fileName: string) => {
    setError(null);
    try {
      await downloadAndShare(api.taskAttachmentDownloadPath(taskId, id), fileName);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed.');
    }
  };

  return (
    <View style={styles.attachWrap}>
      <View style={styles.attachHeader}>
        <Text style={styles.attachLabel}>
          <Ionicons name="attach-outline" size={14} color={colors.muted} /> Attachments ({items.length})
        </Text>
        <Button
          label="Attach photo/file"
          variant="ghost"
          compact
          icon={<Ionicons name="add" size={16} color={colors.primary} />}
          loading={upload.isPending}
          onPress={() => void attach()}
        />
      </View>
      {error || attachmentsQuery.error || upload.error || remove.error ? (
        <Text style={styles.attachError}>{error ?? attachmentsQuery.error?.message ?? upload.error?.message ?? remove.error?.message}</Text>
      ) : null}
      {items.map((att) => (
        <View key={att.id} style={styles.attachRow}>
          <Pressable
            onPress={() => void open(att.id, att.file_name)}
            accessibilityRole="button"
            accessibilityLabel={`Open ${att.file_name}`}
            style={styles.attachMain}
          >
            <Ionicons name={att.content_type.startsWith('image/') ? 'image-outline' : 'document-outline'} size={18} color={colors.primary} />
            <View style={styles.flex}>
              <Text style={styles.attachName} numberOfLines={1}>{att.file_name}</Text>
              <Text style={typography.caption}>{formatBytes(att.size_bytes)} · {formatDate(att.created_at)}</Text>
            </View>
            <Ionicons name="download-outline" size={18} color={colors.muted} />
          </Pressable>
          <Pressable
            onPress={() => remove.mutate({ taskId, attachmentId: att.id }, { onError: (e) => setError(e.message) })}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${att.file_name}`}
            style={styles.attachDelete}
          >
            <Ionicons name="trash-outline" size={17} color={colors.danger} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  tabs: { flexDirection: 'row', padding: spacing.md, gap: spacing.sm },
  shortcut: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  bannerWrap: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  list: { padding: spacing.md, paddingTop: 0, paddingBottom: spacing.xxl },
  card: { marginBottom: spacing.md },
  cardHeader: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  title: { ...typography.body, fontWeight: '700', flex: 1, fontSize: 15 },
  badges: { alignItems: 'flex-end', gap: 6 },
  body: { ...typography.bodyMuted, marginTop: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: spacing.sm, flexWrap: 'wrap' },
  meta: { ...typography.caption, textTransform: 'capitalize' },
  metaDot: { ...typography.caption },
  overdue: { color: colors.danger, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  attachWrap: { marginTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm },
  attachHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  attachLabel: { ...typography.caption, fontWeight: '700' },
  attachError: { ...typography.caption, color: colors.danger, marginTop: spacing.xs },
  attachRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.bgSoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginTop: spacing.xs,
  },
  attachMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40 },
  attachName: { ...typography.caption, color: colors.text, fontWeight: '600' },
  attachDelete: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
});