import {
  ACCENTS,
  accentFor,
  formatCurrency,
  formatDate,
  formatDateTime,
  NOT_SET,
  todayIso,
  withAlpha,
} from '../src/theme';

describe('formatDate (Asia/Kolkata)', () => {
  it('renders a pure date string on the same day', () => {
    expect(formatDate('2026-10-11')).toBe('11 Oct 2026');
  });

  it('shifts a naive UTC datetime to IST before the day rolls over', () => {
    // 2026-10-08T01:01 UTC is 2026-10-08 06:31 IST.
    expect(formatDate('2026-10-08T01:01:11.858191')).toBe('08 Oct 2026');
  });

  it('rolls to the next IST day for a late-UTC timestamp', () => {
    // 2026-10-07T20:00 UTC is 2026-10-08 01:30 IST.
    expect(formatDate('2026-10-07T20:00:00')).toBe('08 Oct 2026');
  });

  it('falls back to NOT_SET for missing values', () => {
    expect(formatDate(null)).toBe(NOT_SET);
    expect(formatDate(undefined)).toBe(NOT_SET);
  });
});

describe('formatDateTime', () => {
  it('includes both the date and a 24h time', () => {
    expect(formatDateTime('2026-10-08T01:01:00')).toBe('08 Oct 2026 · 06:31');
  });

  it('falls back to NOT_SET for missing values', () => {
    expect(formatDateTime(null)).toBe(NOT_SET);
  });
});

describe('todayIso (Asia/Kolkata)', () => {
  it('rolls to the next plant day at 18:30 UTC', () => {
    expect(todayIso(new Date('2026-12-10T18:29:59Z'))).toBe('2026-12-10');
    expect(todayIso(new Date('2026-12-10T18:30:00Z'))).toBe('2026-12-11');
  });

  it('keeps the same plant day just after UTC midnight', () => {
    expect(todayIso(new Date('2026-12-10T00:00:00Z'))).toBe('2026-12-10');
  });
});

describe('formatCurrency', () => {
  it('uses the ₹ symbol and Indian digit grouping', () => {
    expect(formatCurrency(1234567)).toBe('₹12,34,567');
    expect(formatCurrency(0)).toBe('₹0');
  });
});

describe('withAlpha', () => {
  it('converts a 6-digit hex to rgba', () => {
    expect(withAlpha('#1d4ed8', 0.5)).toBe('rgba(29, 78, 216, 0.5)');
  });

  it('expands a 3-digit hex', () => {
    expect(withAlpha('#abc', 1)).toBe('rgba(170, 187, 204, 1)');
  });
});

describe('accentFor', () => {
  it('is deterministic for the same seed', () => {
    expect(accentFor('Visits')).toBe(accentFor('Visits'));
  });

  it('only ever returns a palette accent', () => {
    for (const seed of ['a', 'b', 42, 'Quality', 'Stock']) {
      expect(ACCENTS).toContain(accentFor(seed));
    }
  });
});
