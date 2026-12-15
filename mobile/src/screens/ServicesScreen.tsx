import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, Pressable, TextInput, View, Animated } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import { Button, Card, EmptyState, SectionHeader } from '../components/ui';
import { usePressFeedback } from '../motion';
import { accentFor, colors, radius, spacing, typography, withAlpha } from '../theme';
import type { ServiceRoute } from '../navigation/services';

type IoniconName = keyof typeof Ionicons.glyphMap;
interface ServiceItem { route: ServiceRoute; title: string; subtitle: string; icon: IoniconName; }

export default function ServicesScreen() {
  const { user, can } = useAuth();
  const navigation = useNavigation<any>();
  const [query, setQuery] = useState('');

  const everyone: ServiceItem[] = [
    { route: 'Attendance', title: 'Attendance', subtitle: 'Check in / out & department roster', icon: 'finger-print' },
    { route: 'Leave', title: 'Leave', subtitle: 'Balances, apply & approvals', icon: 'calendar' },
    { route: 'Shifts', title: 'My shift', subtitle: 'Shift roster, timings & holidays', icon: 'time' },
    { route: 'Holidays', title: 'Holiday calendar', subtitle: 'Plant holidays this year', icon: 'sparkles' },
  ];
  if (can('Expenses', 'view')) everyone.push({ route: 'Expenses', title: 'Expense claims', subtitle: 'Reimbursements & approval status', icon: 'receipt' });
  if (can('Overtime', 'view')) everyone.push({ route: 'Overtime', title: 'Overtime', subtitle: 'Request extra hours & track approval', icon: 'time' });
  if (can('Helpdesk', 'view')) everyone.push({ route: 'Helpdesk', title: 'Helpdesk', subtitle: 'IT, HR & facilities support tickets', icon: 'headset' });
  if (can('Directory', 'view')) everyone.push({ route: 'Directory', title: 'Directory', subtitle: 'Find a colleague & their contact', icon: 'people' });
  if (can('Training', 'view')) everyone.push({ route: 'TrainingFeedback', title: 'Training Feedback', subtitle: 'Rate & review training sessions', icon: 'chatbubble' });
  if (can('Visits', 'view')) everyone.push({ route: 'Visits', title: 'Visits', subtitle: 'Raise, host & close buyer and visitor visits', icon: 'walk' });
  if (can('Notifications', 'view')) everyone.push({ route: 'Notices', title: 'Company notices', subtitle: 'Official announcements', icon: 'megaphone' });

  const security: ServiceItem[] = can('Guests', 'view')
    ? [{ route: 'Guests', title: 'Guest visits', subtitle: 'Register visitors & gate security', icon: 'people' }]
    : [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (item: ServiceItem) =>
      !q || `${item.title} ${item.subtitle}`.toLowerCase().includes(q);
    return [
      { label: 'For everyone', items: everyone.filter(match) },
      { label: 'Gate & security', items: security.filter(match) },
    ].filter((g) => g.items.length > 0);
  }, [everyone, security, query]);
  const accent = accentFor(user?.role ?? 'x');

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Card level={2} style={styles.hero}>
        <View style={[styles.heroStripe, { backgroundColor: accent }]} />
        <Text style={typography.overline}>SIGNED IN AS</Text>
        <Text style={styles.heroRole}>{user?.role}</Text>
        <Text style={styles.heroName}>{user?.employee?.name ?? user?.username}{user?.employee?.code ? ` · ${user.employee.code}` : ''}</Text>
        <View style={styles.heroChips}>
          <View style={[styles.chip, { backgroundColor: withAlpha(accent, 0.14) }]}>
            <Text style={[styles.chipText, { color: accent }]}>{everyone.length + security.length} modules available</Text>
          </View>
          <View style={styles.chipNeutral}><Text style={styles.chipTextNeutral}>{user?.permissions.length ?? 0} permissions</Text></View>
        </View>
      </Card>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search modules"
          placeholderTextColor={colors.textLight}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search modules"
          style={styles.searchInput}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search" style={styles.searchClear}>
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      {filtered.map((g) => (
        <View key={g.label}>
          <SectionHeader label={g.label} />
          {g.items.map((s) => <ServiceCard key={s.route} item={s} onPress={() => navigation.navigate(s.route)} />)}
        </View>
      ))}

      {filtered.length === 0 ? (
        <Card>
          <EmptyState icon="search-outline" title="No modules match" hint={`Nothing found for “${query.trim()}”.`} />
          <Button label="Clear search" variant="ghost" onPress={() => setQuery('')} />
        </Card>
      ) : null}
    </ScrollView>
  );
}

function ServiceCard({ item, onPress }: { item: ServiceItem; onPress: () => void }) {
  const accent = accentFor(item.route);
  const { onPressIn, onPressOut, animatedStyle } = usePressFeedback();
  return (
    <Pressable onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]} accessibilityRole="button" accessibilityLabel={`${item.title}. ${item.subtitle}`} accessibilityHint="Opens the module">
      <Animated.View style={[styles.cardInner, animatedStyle]}>
        <View style={[styles.iconTile, { backgroundColor: withAlpha(accent, 0.13) }]}><Ionicons name={item.icon} size={22} color={accent} /></View>
        <View style={styles.cardText}>
          <Text style={styles.cardTitle}>{item.title}</Text>
          <Text style={styles.cardSub} numberOfLines={2}>{item.subtitle}</Text>
        </View>
        <View style={[styles.chevron, { backgroundColor: withAlpha(accent, 0.12) }]}><Ionicons name="chevron-forward" size={16} color={accent} /></View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  hero: { overflow: 'hidden', paddingTop: spacing.xl },
  heroStripe: { position: 'absolute', left: 0, right: 0, top: 0, height: 4 },
  heroRole: { ...typography.display, marginTop: 2 },
  heroName: { ...typography.bodyMuted, marginTop: 2 },
  heroChips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg, flexWrap: 'wrap' },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill },
  chipNeutral: { paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.bgSoft },
  chipText: { fontSize: 11, fontWeight: '800' },
  chipTextNeutral: { fontSize: 11, fontWeight: '700', color: colors.muted },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: 0 },
  searchClear: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.md },
  cardInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconTile: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  cardPressed: { backgroundColor: colors.cardSoft, borderColor: colors.primary },
  cardText: { flex: 1 },
  cardTitle: { ...typography.section },
  cardSub: { ...typography.caption, marginTop: 1 },
  chevron: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
