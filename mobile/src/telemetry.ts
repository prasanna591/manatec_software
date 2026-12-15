type ErrorContext = Record<string, unknown>;

let initialized = false;

export function initTelemetry(): void {
  if (initialized) return;
  initialized = true;
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  // Optional: @sentry/react-native can be added later; keep startup safe when absent.
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Sentry = require('@sentry/react-native');
    if (Sentry?.init) {
      Sentry.init({
        dsn,
        enabled: !__DEV__,
        tracesSampleRate: 0,
        environment: process.env.EXPO_PUBLIC_APP_ENV || (__DEV__ ? 'development' : 'production'),
      });
    }
  } catch {
    // Telemetry must never block app startup.
  }
}

export function captureError(error: unknown, context?: ErrorContext): void {
  console.error('[telemetry]', error, context ?? {});
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Sentry = require('@sentry/react-native');
    if (Sentry?.captureException) Sentry.captureException(error, { extra: context });
  } catch {
    // no-op
  }
}
