import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import { AccessDenied } from '../components/ui';
import { getUnread, subscribeUnread } from '../unread';
import { colors, formatDate, layout, radius, spacing, typography, withAlpha } from '../theme';
import HomeScreen from '../screens/HomeScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import ServicesScreen from '../screens/ServicesScreen';
import TasksScreen from '../screens/TasksScreen';
import { SERVICE_GROUPS, SERVICE_ROUTES, SERVICES, type IoniconName, type ServiceRoute } from './services';

const LOGO = require('../../assets/icon.png');

const Stack = createNativeStackNavigator();

const PRIMARY_NAV: { name: string; title: string; icon: IoniconName }[] = [
  { name: 'Home', title: 'Home', icon: 'home-outline' },
  { name: 'Tasks', title: 'My tasks', icon: 'checkmark-circle-outline' },
  { name: 'Notifications', title: 'Alerts', icon: 'notifications-outline' },
  { name: 'Profile', title: 'Profile', icon: 'person-circle-outline' },
];

const PAGE_TITLES: Record<string, string> = {
  Home: 'Home',
  Tasks: 'My tasks',
  Notifications: 'Alerts',
  Profile: 'Profile',
  WorkIndex: 'Work',
};

/** Wraps a phone screen in the wide website canvas so content never stretches. */
function withPage(Component: ComponentType<any>, permission?: string) {
  function WebPage(props: Record<string, unknown>) {
    const { can } = useAuth();
    return (
      <View style={styles.page}>
        <View style={styles.pageInner}>
          {permission && !can(permission, 'view') ? (
            <AccessDenied module={permission} />
          ) : (
            <Component {...props} />
          )}
        </View>
      </View>
    );
  }
  WebPage.displayName = `WebPage(${Component.displayName ?? Component.name ?? 'Screen'})`;
  return WebPage;
}

const WEB_SCREENS: Record<string, ComponentType<any>> = {
  Home: withPage(HomeScreen),
  Tasks: withPage(TasksScreen),
  Notifications: withPage(NotificationsScreen),
  Profile: withPage(ProfileScreen),
  WorkIndex: withPage(ServicesScreen),
  ...(Object.fromEntries(
    SERVICES.map((service) => [
      service.name,
      withPage(SERVICE_ROUTES[service.name].component, service.perm),
    ]),
  ) as Record<ServiceRoute, ComponentType<any>>),
};

function useUnreadBadge(): number {
  const [badge, setBadge] = useState(getUnread());
  useEffect(() => subscribeUnread(() => setBadge(getUnread())), []);
  return badge;
}

function initials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'M';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function WebShell() {
  const navigation = useNavigation<any>();
  const { user, can, signOut, offline, reconnect } = useAuth();
  const badge = useUnreadBadge();
  const [routeName, setRouteName] = useState('Home');
  const [moduleQuery, setModuleQuery] = useState('');

  useEffect(() => {
    const sync = () => {
      const route = navigation.getCurrentRoute?.();
      if (route?.name) setRouteName(route.name);
    };
    sync();
    const unsubscribe = navigation.addListener?.('state', sync);
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [navigation]);

  const modules = useMemo(
    () => {
      const q = moduleQuery.trim().toLowerCase();
      return SERVICES.filter((service) => {
        if (service.perm && !can(service.perm, 'view')) return false;
        if (q && !SERVICE_ROUTES[service.name].title.toLowerCase().includes(q)) return false;
        return true;
      });
    },
    [can, moduleQuery],
  );

  const go = useCallback(
    (name: string) => {
      navigation.navigate(name);
    },
    [navigation],
  );

  const title =
    PAGE_TITLES[routeName] ??
    (SERVICE_ROUTES[routeName as ServiceRoute]?.title ?? 'Manatec Digital');
  const displayName = user?.employee?.name ?? user?.username ?? 'Signed in';
  const subtitle = [user?.role, user?.employee?.code].filter(Boolean).join(' · ');

  return (
    <View style={styles.root}>
      <View style={styles.sidebar}>
        <View style={styles.brandRow}>
          <Image source={LOGO} style={styles.logo} />
          <View style={styles.brandText}>
            <Text style={styles.brandName}>Manatec Digital</Text>
            <Text style={styles.brandSub}>Plant operations</Text>
          </View>
        </View>

        <ScrollView
          style={styles.navScroll}
          contentContainerStyle={styles.navContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.navSection}>Workspace</Text>
          {PRIMARY_NAV.map((item) => {
            const active = routeName === item.name;
            return (
              <NavItem
                key={item.name}
                icon={item.icon}
                label={item.title}
                active={active}
                badge={item.name === 'Notifications' ? badge : 0}
                onPress={() => go(item.name)}
              />
            );
          })}

          <View style={styles.moduleSearch}>
            <Ionicons name="search" size={15} color={colors.muted} />
            <TextInput
              value={moduleQuery}
              onChangeText={setModuleQuery}
              placeholder="Filter modules"
              placeholderTextColor={colors.textLight}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Filter modules"
              style={styles.moduleSearchInput}
            />
            {moduleQuery ? (
              <Pressable
                onPress={() => setModuleQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear module filter"
              >
                <Ionicons name="close-circle" size={16} color={colors.textLight} />
              </Pressable>
            ) : null}
          </View>

          {SERVICE_GROUPS.map((group) => {
            const items = modules.filter((service) => service.group === group.key);
            if (items.length === 0) return null;
            return (
              <View key={group.key}>
                <Text style={styles.navSection}>{group.label}</Text>
                {items.map((service) => (
                  <NavItem
                    key={service.name}
                    icon={service.icon}
                    label={SERVICE_ROUTES[service.name].title}
                    active={routeName === service.name}
                    onPress={() => go(service.name)}
                  />
                ))}
              </View>
            );
          })}
          {moduleQuery.trim() && modules.length === 0 ? (
            <Text style={styles.moduleSearchEmpty}>No modules match.</Text>
          ) : null}
        </ScrollView>

        <View style={styles.userBox}>
          <View style={styles.userRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials(displayName)}</Text>
            </View>
            <View style={styles.userText}>
              <Text style={styles.userName} numberOfLines={1}>
                {displayName}
              </Text>
              {subtitle ? (
                <Text style={styles.userMeta} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
          </View>
          <Pressable
            onPress={() => void signOut()}
            style={({ pressed }) => [styles.signOut, pressed && styles.signOutPressed]}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
          >
            <Ionicons name="log-out-outline" size={18} color={colors.danger} />
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.main}>
        <View style={styles.topbar}>
          <View style={styles.topbarInner}>
            <View>
              <Text style={styles.topTitle} accessibilityRole="header">
                {title}
              </Text>
              <Text style={styles.topMeta}>
                {formatDate(new Date().toISOString())}
                {user?.role ? ` · ${user.role}` : ''}
              </Text>
            </View>
            {offline ? (
              <Pressable
                onPress={() => void reconnect()}
                style={styles.offlinePill}
                accessibilityRole="button"
                accessibilityLabel="Offline. Showing cached data. Retry connection."
              >
                <Ionicons name="cloud-offline-outline" size={15} color={colors.warn} />
                <Text style={styles.offlineText}>Offline · retry</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.body}>
          <Stack.Navigator
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.bg },
            }}
          >
            {Object.entries(WEB_SCREENS).map(([name, component]) => (
              <Stack.Screen key={name} name={name} component={component} />
            ))}
          </Stack.Navigator>
        </View>
      </View>
    </View>
  );
}

function NavItem({
  icon,
  label,
  active,
  badge = 0,
  onPress,
}: {
  icon: IoniconName;
  label: string;
  active: boolean;
  badge?: number;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.navItem,
        active && styles.navItemActive,
        hovered && !active && styles.navItemHover,
        pressed && !active && styles.navItemPressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
    >
      <Ionicons
        name={icon}
        size={19}
        color={active ? colors.primary : colors.muted}
      />
      <Text style={[styles.navLabel, active && styles.navLabelActive]} numberOfLines={1}>
        {label}
      </Text>
      {badge > 0 ? (
        <View style={styles.navBadge}>
          <Text style={styles.navBadgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: colors.bg },
  sidebar: {
    width: layout.sidebar,
    backgroundColor: colors.card,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  logo: { width: 40, height: 40, borderRadius: radius.md },
  brandText: { flex: 1 },
  brandName: { fontSize: 15, fontWeight: '800', color: colors.text },
  brandSub: { ...typography.caption, marginTop: 1 },
  navScroll: { flex: 1 },
  navContent: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  moduleSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.bgSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  moduleSearchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: 13,
    color: colors.text,
  },
  moduleSearchEmpty: {
    ...typography.caption,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  navSection: {
    ...typography.overline,
    paddingHorizontal: spacing.md,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    marginBottom: 2,
  },
  navItemActive: { backgroundColor: colors.primarySoft },
  navItemHover: { backgroundColor: colors.bgSoft },
  navItemPressed: { backgroundColor: colors.bgSoft },
  navLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  navLabelActive: { color: colors.primary },
  navBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
  userBox: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
  },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: withAlpha(colors.primary, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.primary, fontWeight: '800', fontSize: 13 },
  userText: { flex: 1 },
  userName: { fontSize: 13, fontWeight: '700', color: colors.text },
  userMeta: { ...typography.caption, marginTop: 1 },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSoft,
  },
  signOutPressed: { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
  signOutText: { color: colors.danger, fontWeight: '700', fontSize: 13 },
  main: { flex: 1 },
  topbar: {
    minHeight: layout.topbarMinHeight,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  topbarInner: {
    width: '100%',
    maxWidth: layout.contentMax,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topTitle: { fontSize: 19, fontWeight: '800', color: colors.text, letterSpacing: -0.3 },
  topMeta: { ...typography.caption, marginTop: 1 },
  offlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.warnSoft,
  },
  offlineText: { color: colors.warn, fontSize: 12, fontWeight: '700' },
  body: { flex: 1 },
  page: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: layout.pagePad,
    paddingTop: spacing.lg,
  },
  pageInner: {
    flex: 1,
    width: '100%',
    maxWidth: layout.contentMax,
    alignSelf: 'center',
  },
});
