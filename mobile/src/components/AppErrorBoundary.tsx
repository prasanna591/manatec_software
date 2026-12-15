import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { captureError } from '../telemetry';
import { colors, radius, spacing, typography } from '../theme';

interface Props { children: ReactNode }
interface State { error: Error | null; info: ErrorInfo | null }

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ info });
    captureError(error, { componentStack: info.componentStack });
  }

  private reset = (): void => {
    this.setState({ error: null, info: null });
  };

  render(): ReactNode {
    const { error, info } = this.state;
    if (!error) return this.props.children;
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.badge}>MANATEC DIGITAL</Text>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.body}>The app hit an unexpected problem. Your account and data are safe. Try again, or reopen the app if the problem continues.</Text>
          <Text style={styles.message}>{error.message}</Text>
          {__DEV__ && info?.componentStack ? (
            <View style={styles.stackBox}>
              <Text style={styles.stackLabel}>COMPONENT STACK</Text>
              <Text style={styles.stack}>{info.componentStack.trim()}</Text>
            </View>
          ) : null}
          <Pressable onPress={this.reset} style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]} accessibilityRole="button" accessibilityLabel="Try again">
            <Text style={styles.buttonText}>Try again</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingTop: spacing.xxl, flexGrow: 1, justifyContent: 'center' },
  badge: { ...typography.overline, color: colors.primary, marginBottom: spacing.sm },
  title: { ...typography.title, marginBottom: spacing.sm },
  body: { ...typography.bodyMuted, marginBottom: spacing.md },
  message: { ...typography.body, color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md, borderWidth: 1, borderColor: withAlpha(colors.danger, 0.2) },
  stackBox: { marginTop: spacing.lg, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md },
  stackLabel: { ...typography.overline, marginBottom: spacing.sm },
  stack: { ...typography.caption, color: colors.muted },
  button: { marginTop: spacing.xl, minHeight: 48, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  buttonPressed: { backgroundColor: colors.primaryDark },
  buttonText: { color: '#ffffff', fontWeight: '800', fontSize: 15 },
});

function withAlpha(hex: string, alpha: number) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}
