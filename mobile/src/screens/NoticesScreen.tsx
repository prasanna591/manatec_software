import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useNotices, usePostNotice } from '../api/hooks';
import { useAuth } from '../auth/AuthContext';
import {
  AccessDenied,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  PageHeader,
  ScreenSkeleton,
  SearchBar,
  SectionHeader,
  StatStrip,
  TextField,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, formatDate, spacing, typography } from '../theme';

export default function NoticesScreen() {
  const { can } = useAuth();
  const canView = can('Notifications', 'view');
  const canPost = can('Notifications', 'create');

  const noticesQuery = useNotices({ enabled: canView });
  const postNotice = usePostNotice();

  const notices = noticesQuery.data ?? [];

  const [formError, setFormError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState({ title: '', body: '' });
  const [search, setSearch] = useState('');
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return notices;
    return notices.filter((n) => `${n.title} ${n.body ?? ''}`.toLowerCase().includes(q));
  }, [notices, search]);

  const error = formError ?? noticesQuery.error?.message ?? postNotice.error?.message ?? null;

  useRefreshOnFocus(noticesQuery.refetch);

  const post = useCallback(() => {
    if (draft.title.trim().length < 2) {
      setFormError('Give the announcement a title of at least 2 characters.');
      return;
    }
    setFormError(null);
    postNotice.mutate(
      { title: draft.title.trim(), body: draft.body.trim() },
      {
        onSuccess: () => {
          setDraft({ title: '', body: '' });
          setComposing(false);
        },
      },
    );
  }, [draft, postNotice]);

  if (!canView) return <AccessDenied module="Notifications" />;
  if (noticesQuery.isLoading) return <ScreenSkeleton label="Loading announcements" rows={5} />;

  return (
    <View style={styles.screen}>
      <View style={styles.bannerWrap}>
        <PageHeader eyebrow="Announcements" title="Company notices" subtitle="Official updates posted for everyone on the platform." />
        <StatStrip
          items={[
            { label: 'Posted', value: notices.length, icon: 'megaphone-outline', tone: colors.primary },
            { label: 'With details', value: notices.filter((n) => n.body?.trim()).length, icon: 'document-text-outline', tone: colors.info },
            { label: 'Showing', value: visible.length, icon: 'search-outline', tone: colors.teal },
          ]}
        />
        <SearchBar value={search} onChangeText={setSearch} placeholder="Search announcements" accessibilityLabel="Search announcements" />
        {error ? <ErrorBanner message={error} onRetry={() => void noticesQuery.refetch()} /> : null}
        {canPost ? (
          <Button
            label={composing ? 'Cancel' : '+ Post announcement'}
            variant={composing ? 'secondary' : 'primary'}
            icon={
              <Ionicons
                name={composing ? 'close' : 'megaphone'}
                size={16}
                color={composing ? colors.text : '#ffffff'}
              />
            }
            onPress={() => setComposing((c) => !c)}
          />
        ) : null}
      </View>

      <FlatList
        data={visible}
        keyExtractor={(n) => String(n.id)}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={noticesQuery.isFetching}
            tintColor={colors.primary}
            onRefresh={() => void noticesQuery.refetch()}
          />
        }
        ListHeaderComponent={
          <>
            {composing && canPost ? (
              <Card level={2} style={styles.composer}>
                <SectionHeader label="New announcement" />
                <TextField
                  label="Title"
                  required
                  containerStyle={styles.field}
                  value={draft.title}
                  onChangeText={(v) => setDraft({ ...draft, title: v })}
                  placeholder="Short summary"
                />
                <TextField
                  label="Message"
                  containerStyle={styles.field}
                  style={styles.inputArea}
                  value={draft.body}
                  onChangeText={(v) => setDraft({ ...draft, body: v })}
                  placeholder="What does the floor need to know?"
                  multiline
                />
                <Text style={styles.hint}>Everyone on the platform receives a notification.</Text>
                <Button label="Publish" onPress={post} loading={postNotice.isPending} />
              </Card>
            ) : null}
            <SectionHeader label={`Company · ${visible.length} posted`} />
          </>
        }
        ListEmptyComponent={
          <EmptyState
            title={search.trim() ? 'No matches' : 'No announcements'}
            hint={search.trim() ? 'Try a different title or keyword.' : canPost ? 'Post the first one for the floor.' : 'Nothing posted right now.'}
          />
        }
        renderItem={({ item }) => (
          <Card style={styles.card}>
            <View style={styles.accent} />
            <View style={styles.flex}>
              <Text style={styles.title}>{item.title}</Text>
              {item.body ? <Text style={styles.body}>{item.body}</Text> : null}
              <Text style={typography.caption}>{formatDate(item.created_at)}</Text>
            </View>
          </Card>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  bannerWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.md, gap: spacing.md },
  list: { padding: spacing.md, paddingBottom: spacing.xxl },
  composer: { marginBottom: spacing.lg },
  field: { marginBottom: spacing.md },
  inputArea: { minHeight: 96, textAlignVertical: 'top' },
  hint: { ...typography.caption, marginBottom: spacing.md },
  card: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  accent: { width: 4, borderRadius: 2, backgroundColor: colors.primary },
  title: { ...typography.section },
  body: { ...typography.bodyMuted, marginVertical: 4, lineHeight: 20 },
});