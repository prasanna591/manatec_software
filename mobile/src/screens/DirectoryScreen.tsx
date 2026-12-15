import { useCallback, useDeferredValue, useState } from 'react';
import { RefreshControl, FlatList, StyleSheet, Text, View } from 'react-native';

import { useDirectory } from '../api/hooks';
import type { DirectoryEntry } from '../api/types';
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  Monogram,
  PageHeader,
  ScreenSkeleton,
  SearchBar,
  SectionHeader,
} from '../components/ui';
import { useRefreshOnFocus } from '../hooks';
import { colors, spacing, typography } from '../theme';

export default function DirectoryScreen() {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const directory = useDirectory(deferred.trim());
  const rows = directory.data ?? [];

  const refresh = useCallback(() => void directory.refetch(), [directory.refetch]);
  useRefreshOnFocus(refresh);

  if (directory.isLoading) return <ScreenSkeleton label="Loading directory" rows={6} />;

  return (
    <FlatList
      style={styles.screen}
      data={rows}
      keyExtractor={(entry) => String(entry.employee_id)}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={directory.isFetching && !directory.isLoading}
          tintColor={colors.primary}
          onRefresh={refresh}
        />
      }
      ListHeaderComponent={
        <>
          {directory.error ? (
            <ErrorBanner message={directory.error.message} onRetry={refresh} />
          ) : null}

          <PageHeader eyebrow="People" title="Directory" subtitle="Find colleagues by name, code, department or email." />
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder="Name, employee code or email"
            accessibilityLabel="Search people"
            containerStyle={styles.search}
          />

          <SectionHeader label={`People · ${rows.length}`} />
        </>
      }
      ListEmptyComponent={
        <EmptyState
          icon="people-outline"
          title="No matches"
          hint="Try a different name, code or email."
        />
      }
      renderItem={({ item }) => <PersonCard entry={item} />}
    />
  );
}

function PersonCard({ entry }: { entry: DirectoryEntry }) {
  const contact = [entry.email, entry.phone].filter(Boolean).join(' · ');
  return (
    <Card style={styles.card}>
      <Monogram label={entry.name} seed={entry.code} />
      <View style={styles.flex}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {entry.name}
          </Text>
          {entry.role ? <Badge label={entry.role} color={colors.primary} /> : null}
        </View>
        <Text style={typography.caption} numberOfLines={1}>
          {entry.code}
          {entry.department_name ? ` · ${entry.department_name}` : ''}
        </Text>
        {contact ? (
          <Text style={styles.contact} numberOfLines={1}>
            {contact}
          </Text>
        ) : null}
        {entry.username ? <Text style={typography.caption}>@{entry.username}</Text> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  search: { marginBottom: spacing.md },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { ...typography.body, fontWeight: '700', flexShrink: 1 },
  contact: { ...typography.caption, color: colors.textLight, marginTop: 2 },
});
