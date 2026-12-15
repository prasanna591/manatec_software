import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';
import { disablePushNotifications, enablePushNotifications, pushPermissionGranted } from '../push';
import { Button, Card, Divider, KeyValue, Monogram, SectionHeader, ServiceRow } from '../components/ui';
import {
  colors,
  NOT_SET,
  radius,
  spacing,
  touch,
  typography,
} from '../theme';

export default function ProfileScreen() {
  const navigation = useNavigation<any>();
  const { t, locale, setLocale } = useI18n();
  const [pushOn, setPushOn] = useState(false);
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    pushPermissionGranted().then(setPushOn).catch(() => undefined);
  }, []);

  const togglePush = async () => {
    setPushBusy(true);
    try {
      if (pushOn) {
        await disablePushNotifications(pushToken);
        setPushToken(null);
        setPushOn(false);
      } else {
        const token = await enablePushNotifications();
        setPushToken(token);
        setPushOn(!!token);
      }
    } finally {
      setPushBusy(false);
    }
  };
  const {
    user,
    can,
    signOut,
    signOutAll,
    biometricAvailable,
    biometricEnabled,
    enableBiometrics,
    disableBiometrics,
  } = useAuth();

  if (!user) return null;

  const emp = user.employee;
  const displayName = emp?.name ?? user.username;
  const initials = displayName
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const showSelfService = can('Expenses', 'view') || can('Overtime', 'view');
  const showPeopleAccess = can('Directory', 'view') || can('Guests', 'view');

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.hero}>
        <Monogram label={initials} seed={user.id} size={72} />
        <Text style={styles.name}>{displayName}</Text>
        <Text style={styles.subtitle}>
          {emp?.name ? user.username : `${user.username} · platform account`}
        </Text>
        <View style={styles.roleChip}>
          <Ionicons name="shield-checkmark" size={14} color="#ffffff" />
          <Text style={styles.roleChipText}>{user.role}</Text>
        </View>
      </View>

      <SectionHeader label={t('account')} />
      <Card style={styles.card}>
        <KeyValue label="Employee code" value={emp?.code ?? NOT_SET} />
        <Divider />
        <KeyValue label="Username" value={user.username} />
        <Divider />
        <KeyValue
          label="Department"
          value={user.department_id != null ? `#${user.department_id}` : NOT_SET}
        />
        <Divider />
        <KeyValue label="Permission grants" value={`${user.permissions.length}`} />
        <Divider />
        <ServiceRow icon="folder-outline" title={t('documents')} subtitle="Your vault & shared files" seed="Documents" onPress={() => navigation.navigate('Documents')} />
      </Card>

      <SectionHeader label={t('language')} />
      <Card style={styles.card}>
        <ServiceRow icon="language-outline" title={t('english')} seed="English" badge={locale === 'en' ? '✓' : undefined} onPress={() => setLocale('en')} />
        <Divider />
        <ServiceRow icon="language-outline" title={t('tamil')} seed="Tamil" badge={locale === 'ta' ? '✓' : undefined} onPress={() => setLocale('ta')} />
      </Card>

      <SectionHeader label={t('pushNotifications')} />
      <Card style={styles.card}>
        <View style={styles.bioRow}>
          <View style={styles.bioText}>
            <Text style={styles.bioTitle}>{pushOn ? t('pushEnabled') : t('pushDisabled')}</Text>
          </View>
          <Button
            label={pushOn ? 'Turn off' : 'Turn on'}
            variant={pushOn ? 'secondary' : 'primary'}
            compact
            loading={pushBusy}
            onPress={() => void togglePush()}
            style={styles.bioBtn}
          />
        </View>
      </Card>

      {showSelfService ? (
        <>
          <SectionHeader label="Self-service" />
          <Card style={styles.card}>
            {can('Expenses', 'view') ? (
              <ServiceRow icon="receipt-outline" title="Expense claims" subtitle="Reimbursements & approval status" seed="Expenses" onPress={() => navigation.navigate('Expenses')} />
            ) : null}
            {can('Expenses', 'view') && can('Overtime', 'view') ? <Divider /> : null}
            {can('Overtime', 'view') ? (
              <ServiceRow icon="time-outline" title="Overtime" subtitle="Request extra hours & track approval" seed="Overtime" onPress={() => navigation.navigate('Overtime')} />
            ) : null}
          </Card>
        </>
      ) : null}

      {showPeopleAccess ? (
        <>
          <SectionHeader label="People & access" />
          <Card style={styles.card}>
            {can('Directory', 'view') ? (
              <ServiceRow icon="people-outline" title="Directory" subtitle="Find a colleague & contact" seed="Directory" onPress={() => navigation.navigate('Directory')} />
            ) : null}
            {can('Directory', 'view') && can('Guests', 'view') ? <Divider /> : null}
            {can('Guests', 'view') ? (
              <ServiceRow icon="people-outline" title="Guest visits" subtitle="Register visitors & gate security" seed="Guests" onPress={() => navigation.navigate('Guests')} />
            ) : null}
          </Card>
        </>
      ) : null}

      {biometricAvailable ? (
        <>
          <SectionHeader label="Biometric sign-in" />
          <Card style={styles.card}>
            <View style={styles.bioRow}>
              <View style={styles.bioText}>
                <Text style={styles.bioTitle}>
                  {biometricEnabled ? 'Biometric unlock is on' : 'Enable biometric unlock'}
                </Text>
                <Text style={styles.bioSub}>
                  {biometricEnabled
                    ? 'Face ID / fingerprint unlocks the app. You will be asked again after 24 hours.'
                    : 'Protect this device with Face ID / fingerprint. The unlock lasts 24 hours.'}
                </Text>
              </View>
              <Button
                label={biometricEnabled ? 'Turn off' : 'Turn on'}
                variant={biometricEnabled ? 'secondary' : 'primary'}
                compact
                loading={false}
                onPress={biometricEnabled ? disableBiometrics : enableBiometrics}
                style={styles.bioBtn}
              />
            </View>
          </Card>
          <Text style={styles.footnote}>
            Biometric data never leaves your device. Turning this off clears the stored preference.
          </Text>
        </>
      ) : null}

      <Button
        label={t('signOut')}
        variant="danger"
        icon={<Ionicons name="log-out-outline" size={17} color="#ffffff" />}
        onPress={() => void signOut()}
        style={styles.signOut}
      />
      <Button
        label="Sign out of all devices"
        variant="secondary"
        icon={<Ionicons name="log-out-outline" size={17} color={colors.text} />}
        onPress={() => void signOutAll()}
        style={styles.signOutAll}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  hero: { alignItems: 'center', paddingVertical: spacing.lg },
  name: { ...typography.title, marginTop: spacing.md, textAlign: 'center' },
  subtitle: { ...typography.bodyMuted, marginTop: 2 },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    marginTop: spacing.md,
  },
  roleChipText: { color: '#ffffff', fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  card: { marginBottom: spacing.md },
  footnote: { ...typography.caption, textAlign: 'center', marginTop: spacing.sm },
  signOut: { marginTop: spacing.lg },
  signOutAll: { marginTop: spacing.sm },
  bioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  bioText: { flex: 1 },
  bioTitle: { ...typography.body, fontWeight: '700' },
  bioSub: { ...typography.bodyMuted, marginTop: 2 },
  bioBtn: { minHeight: touch.compact, paddingHorizontal: spacing.md },
});