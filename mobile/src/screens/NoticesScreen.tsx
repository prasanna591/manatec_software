import { useCallback, useState } from 'react';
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
  ScreenSkeleton,
  SectionHeader,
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
        data={notices}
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
            <SectionHeader label={`Company · ${notices.length} posted`} />
          </>
        }
        ListEmptyComponent={
          <EmptyState
            title="No announcements"
            hint={canPost ? 'Post the first one for the floor.' : 'Nothing posted right now.'}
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