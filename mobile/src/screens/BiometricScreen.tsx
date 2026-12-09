import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/ui';
import { ripple } from '../motion';
import { colors, radius, spacing, typography, withAlpha } from '../theme';

const LOGO = require('../../assets/icon.png');

export default function BiometricScreen() {
  const {
    user,
    authenticateWithBiometrics,
    biometricAvailable,
    invalidate,
  } = useAuth();
  const [authenticating, setAuthenticating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attempt = useCallback(async () => {
    setError(null);
    setAuthenticating(true);
    try {
      const ok = await authenticateWithBiometrics();
      if (!ok) {
        setError('Biometric authentication was not completed. Try again.');
      }
    } catch {
      setError('Biometric authentication failed.');
    } finally {
      setAuthenticating(false);
    }
  }, [authenticateWithBiometrics]);

  // A successfully restored session should not re-render this screen.
  if (user) return null;

  return (
    <View style={styles.root}>
      <View style={styles.hero}>
        <View style={styles.heroBlobOne} />
        <View style={styles.heroBlobTwo} />
        <Image source={LOGO} style={styles.logo} />
        <Text style={styles.brand}>Manatec Digital</Text>
        <Text style={styles.brandSub}>
          Authenticate with {Platform.OS === 'ios' ? 'Face ID' : 'fingerprint'}
        </Text>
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
          {error ? (
            <View style={styles.errorWrap}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {authenticating ? (
            <View style={styles.loading}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.loadingText, { marginTop: spacing.md }]}>
                Authenticating…
              </Text>
            </View>
          ) : null}

          <Button
            label={
              authenticating
                ? 'Authenticating…'
                : biometricAvailable
                  ? 'Use biometrics'
                  : 'Biometrics not available'
            }
            onPress={attempt}
            loading={authenticating}
            disabled={!biometricAvailable}
            style={styles.cta}
          />

          <Pressable
            onPress={() => void invalidate()}
            style={styles.linkRow}
            accessibilityRole="button"
            accessibilityLabel="Sign in with password instead"
            {...ripple(colors.primary)}
          >
            <Text style={styles.linkText}>Sign in with password instead</Text>
          </Pressable>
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
  errorWrap: { marginBottom: spacing.lg },
  errorText: { ...typography.bodyMuted, color: colors.danger, textAlign: 'center' },
  loading: {
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.lg,
  },
  loadingText: { ...typography.bodyMuted },
  cta: { marginTop: spacing.sm },
  linkRow: { alignItems: 'center', marginTop: spacing.lg },
  linkText: { ...typography.caption, color: colors.primary, fontWeight: '700' },
});
