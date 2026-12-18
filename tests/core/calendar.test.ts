import { describe, expect, it } from 'vitest';
import {
  addDays,
  formatWeekRangeLabel,
  getIsoWeekInfo,
  getIsoWeeksInYear,
  getMondayOfWeek,
  getMonthCalendarWeeks,
  getNextWorkday,
  getWeekDates,
  parseDateKey,
  parseWeekKey,
  shiftWeekKey,
} from '../../src/core/calendar';

describe('calendar', () => {
  it('parses and validates date keys', () => {
    expect(parseDateKey('2026-12-18')).toEqual({ year: 2026, month: 12, day: 18 });
    expect(() => parseDateKey('2026-02-30')).toThrow();
    expect(() => parseDateKey('not-a-date')).toThrow();
  });

  it('computes ISO week info accurately for 2026-W51 and year boundaries', () => {
    expect(getIsoWeekInfo('2026-12-14')).toEqual({
      isoYear: 2026,
      weekNumber: 51,
      weekKey: '2026-W51',
    });
    expect(getIsoWeekInfo('2026-12-18').weekKey).toBe('2026-W51');
    expect(getIsoWeekInfo('2026-12-20').weekKey).toBe('2026-W51');
    // 2026 has 53 ISO weeks (Dec 31 2026 is Thursday)
    expect(getIsoWeeksInYear(2026)).toBe(53);
    expect(getIsoWeekInfo('2026-12-31').weekKey).toBe('2026-W53');
    expect(getIsoWeekInfo('2027-01-01').weekKey).toBe('2026-W53');
    expect(getIsoWeekInfo('2027-01-04').weekKey).toBe('2027-W01');
  });

  it('returns Monday and week dates correctly', () => {
    expect(getMondayOfWeek('2026-W51')).toBe('2026-12-14');
    expect(getWeekDates('2026-W51', false)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
    ]);
    expect(getWeekDates('2026-W51', true)).toHaveLength(7);
    expect(() => parseWeekKey('2025-W53')).toThrow();
  });

  it('shifts weeks and handles next workday skipping weekends', () => {
    expect(shiftWeekKey('2026-W51', 1)).toBe('2026-W52');
    expect(shiftWeekKey('2026-W53', 1)).toBe('2027-W01');
    expect(shiftWeekKey('2027-W01', -1)).toBe('2026-W53');
    expect(getNextWorkday('2026-12-14', false)).toEqual({
      dateKey: '2026-12-15',
      weekKey: '2026-W51',
    });
    expect(getNextWorkday('2026-12-18', false)).toEqual({
      dateKey: '2026-12-21',
      weekKey: '2026-W52',
    });
    expect(getNextWorkday('2026-12-18', true)).toEqual({
      dateKey: '2026-12-19',
      weekKey: '2026-W51',
    });
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('formats week range labels across same month, cross month, and cross year', () => {
    expect(formatWeekRangeLabel('2026-W51')).toBe('Dec 14–20, 2026');
    expect(formatWeekRangeLabel('2026-W53')).toBe('Dec 28, 2026 – Jan 3, 2027');
    expect(formatWeekRangeLabel('2026-W49')).toBe('Nov 30 – Dec 6, 2026');
  });

  it('builds calendar month rows with data indicators', () => {
    const rows = getMonthCalendarWeeks(
      2026,
      12,
      new Set(['2026-W51']),
      new Set(['2026-12-14']),
      '2026-12-18',
    );
    expect(rows.length).toBeGreaterThanOrEqual(5);
    const w51 = rows.find((r) => r.weekKey === '2026-W51');
    expect(w51).toBeDefined();
    expect(w51?.hasData).toBe(true);
    expect(w51?.days.find((d) => d.dateKey === '2026-12-14')?.hasData).toBe(true);
    expect(w51?.days.find((d) => d.dateKey === '2026-12-18')?.isToday).toBe(true);
  });
});
