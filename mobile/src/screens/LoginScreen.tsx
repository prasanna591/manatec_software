import { useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';
import { Button, ErrorBanner } from '../components/ui';
import { ripple } from '../motion';
import { colors, elevation, layout, radius, spacing, typography, withAlpha } from '../theme';

const HIGHLIGHTS = [
  'Your tasks, attendance and leave in one place',
  'Role-based access for every department',
  'Live plant metrics straight from the server',
];

export default function LoginScreen() {
  const { signIn, signingIn, authError, biometricAvailable, biometricEnabled, enableBiometrics } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const { width } = useWindowDimensions();
  const wide = Platform.OS === 'web' && width >= layout.webBreakpoint;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showBiometricPrompt, setShowBiometricPrompt] = useState(false);
  const passwordRef = useRef<TextInput>(null);

  const submit = async () => {
    if (!username.trim() || !password) {
      setLocalError('Enter both username and password.');
      return;
    }
    setLocalError(null);
    try {
      await signIn(username, password);
      // Offer biometric sign-in on first successful login when available.
      if (biometricAvailable && !biometricEnabled) setShowBiometricPrompt(true);
    } catch {
      // surfaced through authError
    }
  };

  const form = (
    <>
      <Text style={wide ? styles.webTitle : typography.title} accessibilityRole="header">
        {t('signIn')}
      </Text>
      <Text style={wide ? styles.webHint : styles.sheetHint}>
        {t('usePlantCredentials')}
      </Text>

      {authError || localError ? (
        <ErrorBanner message={localError ?? (authError as string)} />
      ) : null}

      <View style={styles.field}>
        <Text style={styles.label}>{t('username')}</Text>
        <TextInput
          value={username}
          onChangeText={setUsername}
          accessibilityLabel="Username"
          placeholder={t('enterUsername')}
          placeholderTextColor={colors.textLight}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          style={styles.input}
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          blurOnSubmit={false}
          testID="login-username"
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>{t('password')}</Text>
        <View style={styles.passwordWrap}>
          <TextInput
            ref={passwordRef}
            value={password}
            onChangeText={setPassword}
            accessibilityLabel="Password"
            accessibilityHint="Enter your account password"
            placeholder={t('enterPassword')}
            placeholderTextColor={colors.textLight}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            style={[styles.input, styles.passwordInput]}
            returnKeyType="go"
            onSubmitEditing={submit}
            testID="login-password"
          />
          <Pressable
            onPress={() => setShowPassword((s) => !s)}
            hitSlop={10}
            style={styles.eye}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            accessibilityState={{ expanded: showPassword }}
            {...ripple(colors.primary)}
          >
            <Text style={styles.eyeText}>{showPassword ? 'HIDE' : 'SHOW'}</Text>
          </Pressable>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Pressable onPress={() => setLocale('en')} accessibilityRole="button" accessibilityLabel="English" style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: locale === 'en' ? colors.primary : colors.border, backgroundColor: locale === 'en' ? colors.primarySoft : colors.card }}>
          <Text style={{ fontWeight: '700', color: locale === 'en' ? colors.primary : colors.muted }}>{t('english')}</Text>
        </Pressable>
        <Pressable onPress={() => setLocale('ta')} accessibilityRole="button" accessibilityLabel="Tamil" style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: locale === 'ta' ? colors.primary : colors.border, backgroundColor: locale === 'ta' ? colors.primarySoft : colors.card }}>
          <Text style={{ fontWeight: '700', color: locale === 'ta' ? colors.primary : colors.muted }}>{t('tamil')}</Text>
        </Pressable>
      </View>

      <Button
        label={signingIn ? t('signingIn') : t('signIn')}
        onPress={submit}
        loading={signingIn}
        style={styles.cta}
      />

      {showBiometricPrompt ? (
        <View style={styles.promptCard}>
          <Text style={styles.promptTitle}>Sign in faster next time</Text>
          <Text style={styles.promptBody}>
            Enable Face ID / fingerprint so you can return without typing your password
            (valid for 24 h).
          </Text>
          <View style={styles.promptActions}>
            <Button
              label="Enable biometrics"
              onPress={async () => {
                try {
                  await enableBiometrics();
                  setShowBiometricPrompt(false);
                } catch {
                  setLocalError('Could not enable biometrics.');
                }
              }}
              style={styles.promptBtn}
            />
            <Pressable
              onPress={() => setShowBiometricPrompt(false)}
              style={styles.promptSkip}
              accessibilityRole="button"
              accessibilityLabel="Skip biometric setup"
              {...ripple(colors.muted)}
            >
              <Text style={styles.promptSkipText}>Not now</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </>
  );

  if (wide) {
    return (
      <View style={styles.webRoot}>
        <View style={styles.webAside}>
          <View style={styles.webOrbOne} />
          <View style={styles.webOrbTwo} />
          <Image source={require('../../assets/icon.png')} style={styles.webLogo} />
          <Text style={styles.webBrand}>Manatec Digital</Text>
          <Text style={styles.webTagline}>Plant operations, all in one place.</Text>
          <View style={styles.webHighlights}>
            {HIGHLIGHTS.map((point) => (
              <View key={point} style={styles.webPoint}>
                <Ionicons name="checkmark-circle" size={20} color={colors.warnOnDark} />
                <Text style={styles.webPointText}>{point}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.webAsideFoot}>
            Secure access for authorised plant staff.
          </Text>
        </View>

        <ScrollView
          style={styles.webFormPane}
          contentContainerStyle={styles.webFormContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.webCard}>{form}</View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.hero}>
        <View style={styles.heroBlobOne} />
        <View style={styles.heroBlobTwo} />
        <Image source={require('../../assets/icon.png')} style={styles.logo} />
        <Text style={styles.brand}>Manatec Digital</Text>
        <Text style={styles.brandSub}>Plant operations, in your pocket</Text>
      </View>

      <KeyboardAvoidingView
        style={styles.sheet}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.sheetContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {form}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  hero: {
    backgroundColor: colors.primaryDark,
    paddingTop: spacing.xxl + spacing.lg,
    paddingBottom: spacing.xxl + spacing.xl,
    alignItems: 'center',
    overflow: 'hidden',
  },
  heroBlobOne: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: withAlpha(colors.primary, 0.45),
    top: -90,
    right: -60,
  },
  heroBlobTwo: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: withAlpha(colors.teal, 0.3),
    bottom: -70,
    left: -40,
  },
  logo: {
    width: 68,
    height: 68,
    borderRadius: 18,
    marginBottom: spacing.md,
    borderWidth: 2,
    borderColor: withAlpha('#ffffff', 0.25),
  },
  brand: { color: '#ffffff', fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  brandSub: { color: withAlpha('#ffffff', 0.75), fontSize: 13, marginTop: 2 },
  sheet: {
    flex: 1,
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    marginTop: -spacing.xl,
  },
  sheetContent: { padding: spacing.xl, paddingBottom: spacing.xxl },
  sheetHint: { ...typography.bodyMuted, marginTop: 2, marginBottom: spacing.lg },
  field: { marginBottom: spacing.lg },
  label: { ...typography.caption, fontWeight: '700', marginBottom: 6, color: colors.text },
  input: {
    minHeight: 50,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.controlBorder,
    paddingHorizontal: spacing.lg,
    fontSize: 15,
    color: colors.text,
  },
  passwordWrap: { justifyContent: 'center' },
  passwordInput: { paddingRight: 62 },
  eye: { position: 'absolute', right: spacing.lg },
  eyeText: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  cta: { marginTop: spacing.sm },
  promptCard: {
    backgroundColor: colors.cardSoft,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.lg,
    ...elevation(1),
  },
  promptTitle: { ...typography.section, marginBottom: spacing.xs },
  promptBody: { ...typography.bodyMuted, marginBottom: spacing.md, lineHeight: 20 },
  promptActions: { flexDirection: 'row', gap: spacing.sm },
  promptBtn: { flex: 1 },
  promptSkip: { paddingVertical: spacing.md },
  promptSkipText: { ...typography.caption, color: colors.muted, fontWeight: '700' },

  webRoot: { flex: 1, flexDirection: 'row', backgroundColor: colors.bg },
  webAside: {
    width: '46%',
    maxWidth: 660,
    backgroundColor: colors.primaryDeep,
    paddingHorizontal: spacing.xxl + spacing.lg,
    paddingVertical: spacing.xxl,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  webOrbOne: {
    position: 'absolute',
    width: 380,
    height: 380,
    borderRadius: 190,
    backgroundColor: withAlpha('#ffffff', 0.05),
    top: -140,
    right: -120,
  },
  webOrbTwo: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: withAlpha(colors.teal, 0.22),
    bottom: -110,
    left: -70,
  },
  webLogo: {
    width: 68,
    height: 68,
    borderRadius: 18,
    marginBottom: spacing.lg,
    borderWidth: 2,
    borderColor: withAlpha('#ffffff', 0.25),
  },
  webBrand: { color: '#ffffff', fontSize: 30, fontWeight: '800', letterSpacing: -0.6 },
  webTagline: {
    color: withAlpha('#ffffff', 0.82),
    fontSize: 16,
    marginTop: spacing.sm,
    marginBottom: spacing.xxl,
  },
  webHighlights: { gap: spacing.md, marginBottom: spacing.xxl },
  webPoint: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  webPointText: { color: withAlpha('#ffffff', 0.9), fontSize: 14, flex: 1, lineHeight: 20 },
  webAsideFoot: { color: withAlpha('#ffffff', 0.55), fontSize: 12 },
  webFormPane: { flex: 1, backgroundColor: colors.bg },
  webFormContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
  },
  webCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xxl,
    ...elevation(2),
  },
  webTitle: { ...typography.display, fontSize: 26 },
  webHint: { ...typography.bodyMuted, marginTop: 4, marginBottom: spacing.xl },
});

