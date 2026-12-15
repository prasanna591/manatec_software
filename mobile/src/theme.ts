import { Platform, type TextStyle } from 'react-native';

/**
 * Every foreground/background pair used by the UI is checked against WCAG 2.1 AA.
 * `muted`, `textLight`, `danger`, `teal` and `controlBorder` are tuned (not the
 * stock Tailwind values) because the originals failed on their own surfaces:
 * `muted` on `bg` was 4.34:1 and `textLight` on `bg` was 2.34:1.
 * Do not "restore" these to the default palette without re-running the check.
 */
export const colors = {
  // Warm industrial palette: deep teal primary on stone neutrals, amber for alerts.
  // Replaces the previous blue palette; keep pairs checked against WCAG 2.1 AA.
  primary: '#0f766e',
  primaryBright: '#14b8a6',
  primaryDark: '#115e59',
  primaryDeep: '#08312e',
  primarySoft: '#ccfbf1',
  heroStart: '#052e2b',
  heroMid: '#073f3a',
  heroEnd: '#0f766e',
  accentCyan: '#0e7490',
  accentCyanSoft: '#cffafe',
  accentAmber: '#d97706',
  accentAmberSoft: '#fef3c7',
  bg: '#f5f4f0',
  card: '#ffffff',
  border: '#e6e1d8',
  borderStrong: '#d4ccbe',
  /** 3:1 on card. Outlines interactive controls only (WCAG 1.4.11). */
  controlBorder: '#8b8478',
  bgSoft: '#faf9f6',
  cardSoft: '#faf9f6',
  text: '#1c1917',
  muted: '#665e55',
  textLight: '#6f675d',
  danger: '#b91c1c',
  dangerSoft: '#fee2e2',
  warn: '#b45309',
  warnSoft: '#fef3c7',
  /** Alert text on dark surfaces (hero panel). warn is 2.7:1 on primaryDeep; this clears 3:1. */
  warnOnDark: '#fbbf24',
  ok: '#15803d',
  okSoft: '#dcfce7',
  info: '#155e75',
  infoSoft: '#cffafe',
  violet: '#7c3aed',
  violetSoft: '#ede9fe',
  teal: '#0e7490',
  tealSoft: '#cffafe',
  orange: '#9a3412',
  orangeSoft: '#ffedd5',
  pink: '#be185d',
  pinkSoft: '#fce7f3',
  overlay: 'rgba(28, 25, 23, 0.45)',
  /** Skeleton base for loading placeholders, nothing else. */
  skeleton: '#e6e1d8',
  focusRing: '#0f766e',
} as const;

export const spacing = {
  xs: 2,
  sm: 4,
  md: 8,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** Shared layout scale: one source for the web breakpoint and shell widths. */
export const layout = {
  webBreakpoint: 900,
  sidebar: 268,
  contentMax: 1180,
  pagePad: spacing.xl,
  topbarMinHeight: 66,
} as const;

/** Long forms stay readable on tablets/desktop instead of stretching edge to edge. */
export const formWidth = {
  width: '100%',
  maxWidth: 840,
  alignSelf: 'center',
} as const;

/**
 * Corner-radius scale. One scale, with one documented rule:
 * - `lg`  (14)  — cards, stat tiles, large containers
 * - `md`  (10)  — controls: inputs, buttons (incl. compact), options, steppers
 * - `sm`  (6)   — small embedded chips (kbd, mini-badges)
 * - `xl`  (20)  — hero panel
 * - `pill`(999) — selection chips, badges, meter tracks
 * Every surface follows this; do not introduce ad-hoc radii.
 */
export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 999,
} as const;

/**
 * Touch targets. 44 is the comfortable floor for one-handed, gloved use on a
 * plant floor; 36 is the WCAG 2.2 AA minimum (2.5.8) and is only acceptable
 * for secondary controls inside a dense row.
 */
export const touch = {
  min: 44,
  compact: 36,
  hitSlop: 8,
} as const;

/**
 * Equal-width digits for quantities, money and timestamps so columns of
 * numbers stay aligned while values tick. iOS-only because Android's
 * `fontVariant` support is incomplete.
 */
export const tabularNums: TextStyle = Platform.select({
  ios: { fontVariant: ['tabular-nums'] },
  default: {},
}) as TextStyle;

/** Cross-platform elevation: iOS shadow*, Android elevation. */
export function elevation(level: 1 | 2 | 3) {
  if (Platform.OS === 'android') return { elevation: level * 2 };
  const spec = {
    1: { shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
    2: { shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
    3: { shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
  }[level];
  return {
    shadowColor: '#1c1917',
    shadowOpacity: spec.shadowOpacity,
    shadowRadius: spec.shadowRadius,
    shadowOffset: spec.shadowOffset,
    elevation: level * 2,
  };
}

/** Shared card surface so every screen reads as one system. */
export function card(level: 1 | 2 | 3 = 1) {
  return {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation(level),
  };
}

export const priorityColor: Record<string, string> = {
  urgent: colors.danger,
  critical: colors.danger,
  high: colors.warn,
  medium: colors.info,
  normal: colors.muted,
  low: colors.textLight,
};

export const prioritySoft: Record<string, string> = {
  urgent: colors.dangerSoft,
  critical: colors.dangerSoft,
  high: colors.warnSoft,
  medium: colors.infoSoft,
  normal: colors.bgSoft,
  low: colors.bgSoft,
};

export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const typography = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '800' as const, color: colors.text, letterSpacing: -0.5 },
  title: { fontSize: 21, lineHeight: 26, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.3 },
  section: { fontSize: 17, lineHeight: 22, fontWeight: '700' as const, color: colors.text },
  body: { fontSize: 14, lineHeight: 20, color: colors.text },
  bodyMuted: { fontSize: 14, lineHeight: 20, color: colors.muted },
  caption: { fontSize: 12, lineHeight: 16, color: colors.muted },
  overline: {
    fontSize: 11,
    fontWeight: '700' as const,
    color: colors.textLight,
    letterSpacing: 1.1,
    textTransform: 'uppercase' as const,
  },
  /** Quantities, money and ledger amounts. Tabular so columns stay aligned. */
  amount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700' as const,
    color: colors.text,
    ...tabularNums,
  },
  /** Small labelled metric, e.g. a stepper's current value. */
  metric: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800' as const,
    color: colors.text,
    ...tabularNums,
  },
} as const;

/** Deterministic accent per entity so list rows stay visually distinguishable. */
export const ACCENTS = [
  colors.primary,
  colors.teal,
  colors.violet,
  colors.orange,
  colors.pink,
  colors.info,
  colors.ok,
  colors.warn,
] as const;

export function accentFor(seed: string | number): string {
  const s = String(seed);
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) % 100000;
  return ACCENTS[h % ACCENTS.length];
}

export function formatCurrency(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

/**
 * Rendered wherever a record has no value for a field. An em dash reads as a
 * placeholder glyph that some screen readers announce inconsistently, so a
 * word is used instead.
 */
export const NOT_SET = 'Not set';

const IST_ZONE = 'Asia/Kolkata';

/**
 * The plant's calendar date (`YYYY-MM-DD`) in Asia/Kolkata, regardless of the
 * device timezone. Forms must use this for "today" defaults: a tablet set to
 * UTC would otherwise pick yesterday between 00:00 and 05:30 IST.
 */
export function todayIso(now: Date = new Date()): string {
  // Asia/Kolkata is a fixed UTC+05:30 offset (no DST), so shifting the instant
  // and reading UTC parts is exact without an Intl timezone database.
  const ist = new Date(now.getTime() + 330 * 60_000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
}

/** True only for a real calendar date in `YYYY-MM-DD` form (rejects 2026-02-30). */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * The backend stores every datetime as UTC but SQLite drops the offset, so
 * `.isoformat()` emits naive strings like "2026-10-08T01:01:11.858191" with no
 * "Z". `new Date()` would read those as device-local (5h30m off in India), so
 * re-attach "Z" to parse them as UTC. Formatting then pins the time zone to
 * Asia/Kolkata via the Intl `timeZone` option, so the same wall-clock is shown
 * on every device regardless of where it is. Pure date strings ("2026-10-11")
 * parse as UTC midnight and stay on the same day in IST.
 */
function parseUtc(value: string): Date | null {
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value);
  const normalized = hasTz ? value : value.includes('T') ? `${value}Z` : value;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return NOT_SET;
  const d = parseUtc(value);
  if (!d) return value;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: IST_ZONE,
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return NOT_SET;
  const d = parseUtc(value);
  if (!d) return value;
  return `${d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: IST_ZONE,
  })} · ${d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: IST_ZONE,
  })}`;
}