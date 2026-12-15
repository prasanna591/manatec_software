import { useMemo, useState } from 'react';
import { Alert, FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import { api } from '../api/client';
import { downloadAndShare } from '../api/download';
import { useDeleteDocument, useDocuments } from '../api/hooks';
import type { DocumentItem } from '../api/types';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBanner,
  PageHeader,
  ScreenSkeleton,
  SectionHeader,
  StatStrip,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, formatDate, radius, spacing, typography } from '../theme';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DocumentsScreen() {
  const { user } = useAuth();
  const [category, setCategory] = useState<string | undefined>(undefined);
  const documentsQuery = useDocuments(category);
  const deleteDocument = useDeleteDocument();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useRefreshOnFocus(documentsQuery.refetch);

  const docs = documentsQuery.data ?? [];
  const categories = useMemo(
    () => ['all', ...Array.from(new Set(docs.map((d) => d.category)))],
    [docs],
  );
  const mine = docs.filter((d) => d.owner_id === user?.id).length;
  const shared = docs.filter((d) => d.is_public).length;

  const upload = async () => {
    setError(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      await api.uploadDocument({ uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/octet-stream' });
      await documentsQuery.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    }
  };

  const open = async (doc: DocumentItem) => {
    setBusyId(doc.id);
    setError(null);
    try {
      await downloadAndShare(api.documentDownloadPath(doc.id), doc.file_name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed.');
    } finally {
      setBusyId(null);
    }
  };

  const remove = (doc: DocumentItem) => {
    Alert.alert('Delete document?', `"${doc.title}" will be removed from the vault.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteDocument.mutate(doc.id, { onError: (e) => setError(e.message) }),
      },
    ]);
  };

  if (documentsQuery.isLoading) return <ScreenSkeleton label="Loading documents" rows={5} />;

  const message = error ?? documentsQuery.error?.message ?? deleteDocument.error?.message ?? null;

  return (
    <View style={styles.screen}>
      <FlatList
        data={docs}
        keyExtractor={(d) => String(d.id)}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={documentsQuery.isFetching && !documentsQuery.isLoading}
            tintColor={colors.primary}
            onRefresh={() => void documentsQuery.refetch()}
          />
        }
        ListHeaderComponent={
          <>
            <PageHeader eyebrow="Vault" title="Documents" subtitle="Your files and shared plant documents." />
            <StatStrip
              items={[
                { label: 'Total', value: docs.length, icon: 'folder-outline', tone: colors.primary },
                { label: 'Mine', value: mine, icon: 'person-outline', tone: colors.teal },
                { label: 'Shared', value: shared, icon: 'people-outline', tone: colors.warn },
              ]}
            />
            {message ? <ErrorBanner message={message} onRetry={() => void documentsQuery.refetch()} /> : null}
            <Button
              label="+ Upload document"
              icon={<Ionicons name="cloud-upload-outline" size={18} color="#ffffff" />}
              onPress={() => void upload()}
              style={styles.cta}
            />
            <View style={styles.chips}>
              {categories.map((c) => (
                <Chip
                  key={c}
                  label={c === 'all' ? 'All' : c}
                  active={(category ?? 'all') === c}
                  onPress={() => setCategory(c === 'all' ? undefined : c)}
                />
              ))}
            </View>
            <SectionHeader label="Files" />
          </>
        }
        ListEmptyComponent={
          <EmptyState
            icon="folder-open-outline"
            title="No documents yet"
            hint="Upload a file to start your vault, or ask HR to share one."
          />
        }
        renderItem={({ item }) => (
          <Card style={styles.card}>
            <Pressable
              onPress={() => void open(item)}
              disabled={busyId === item.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.title}`}
              style={styles.docMain}
            >
              <View style={styles.docIcon}>
                <Ionicons name={item.content_type.startsWith('image/') ? 'image-outline' : 'document-outline'} size={22} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.docTitle} numberOfLines={1}>{item.title}</Text>
                <Text style={typography.caption} numberOfLines={1}>
                  {item.file_name} · {formatSize(item.size_bytes)} · {formatDate(item.created_at)}
                </Text>
                <View style={styles.badges}>
                  <Badge label={item.category} color={colors.primary} />
                  {item.is_public ? <Badge label="SHARED" color={colors.ok} /> : null}
                  {item.owner_id === user?.id ? <Badge label="MINE" color={colors.muted} /> : null}
                </View>
              </View>
              <Ionicons name={busyId === item.id ? 'cloud-download-outline' : 'download-outline'} size={20} color={colors.muted} />
            </Pressable>
            {item.owner_id === user?.id ? (
              <Pressable
                onPress={() => remove(item)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${item.title}`}
                style={styles.deleteBtn}
              >
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              </Pressable>
            ) : null}
          </Card>
        )}
      />
      {Platform.OS === 'web' ? <Text style={styles.webNote}>Downloads open in the mobile app share sheet on phones.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  list: { padding: spacing.md, paddingBottom: spacing.xxl },
  cta: { marginBottom: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  docMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
  docIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTitle: { ...typography.body, fontWeight: '700' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  deleteBtn: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  webNote: { ...typography.caption, textAlign: 'center', paddingVertical: spacing.sm },
});
