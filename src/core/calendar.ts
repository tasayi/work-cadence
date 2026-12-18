import type { CalendarWeekRow, IsoWeekInfo } from './types';

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) {
    throw new Error(`Invalid date key: "${dateKey}" (expected YYYY-MM-DD)`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: "${dateKey}"`);
  }
  return { year, month, day };
}

function dateKeyToUtc(dateKey: string): Date {
  const { year, month, day } = parseDateKey(dateKey);
  return new Date(Date.UTC(year, month - 1, day));
}

function utcToDateKey(date: Date): string {
  return formatDateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function getTodayDateKey(now: Date = new Date()): string {
  return formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function addDays(dateKey: string, deltaDays: number): string {
  const d = dateKeyToUtc(dateKey);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return utcToDateKey(d);
}

export function getIsoWeekInfo(dateKey: string): IsoWeekInfo {
  const d = dateKeyToUtc(dateKey);
  // ISO weekday: Mon=1 .. Sun=7
  const dayNum = d.getUTCDay() || 7;
  // Move to Thursday of current ISO week
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const diffDays = Math.floor((d.getTime() - yearStart.getTime()) / 86400000);
  const weekNumber = Math.floor(diffDays / 7) + 1;
  return {
    isoYear,
    weekNumber,
    weekKey: formatWeekKey(isoYear, weekNumber),
  };
}

export function formatWeekKey(isoYear: number, weekNumber: number): string {
  return `${isoYear}-W${pad2(weekNumber)}`;
}

export function getIsoWeeksInYear(isoYear: number): number {
  return getIsoWeekInfo(formatDateKey(isoYear, 12, 28)).weekNumber;
}

export function parseWeekKey(weekKey: string): { isoYear: number; weekNumber: number } {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!m) {
    throw new Error(`Invalid week key: "${weekKey}" (expected YYYY-Www)`);
  }
  const isoYear = Number(m[1]);
  const weekNumber = Number(m[2]);
  const maxWeeks = getIsoWeeksInYear(isoYear);
  if (weekNumber < 1 || weekNumber > maxWeeks) {
    throw new Error(`Week number ${weekNumber} out of range for ISO year ${isoYear} (1..${maxWeeks})`);
  }
  return { isoYear, weekNumber };
}

export function getMondayOfWeek(weekKey: string): string {
  const { isoYear, weekNumber } = parseWeekKey(weekKey);
  // Jan 4 is always in ISO week 1
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4.getTime());
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  week1Monday.setUTCDate(week1Monday.getUTCDate() + (weekNumber - 1) * 7);
  return utcToDateKey(week1Monday);
}

export function getWeekDates(weekKey: string, includeWeekend = true): string[] {
  const monday = getMondayOfWeek(weekKey);
  const count = includeWeekend ? 7 : 5;
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(addDays(monday, i));
  }
  return dates;
}

export function shiftWeekKey(weekKey: string, deltaWeeks: number): string {
  const monday = getMondayOfWeek(weekKey);
  const target = addDays(monday, deltaWeeks * 7);
  return getIsoWeekInfo(target).weekKey;
}

export function getNextWorkday(
  dateKey: string,
  includeWeekend = false,
): { dateKey: string; weekKey: string } {
  let next = addDays(dateKey, 1);
  if (!includeWeekend) {
    const dow = dateKeyToUtc(next).getUTCDay();
    if (dow === 6) next = addDays(next, 2); // Sat -> Mon
    if (dow === 0) next = addDays(next, 1); // Sun -> Mon
  }
  return { dateKey: next, weekKey: getIsoWeekInfo(next).weekKey };
}

export function getWeekdayName(dateKey: string): string {
  return WEEKDAYS[dateKeyToUtc(dateKey).getUTCDay()];
}

export function getShortWeekday(dateKey: string): string {
  return getWeekdayName(dateKey).slice(0, 3);
}

export function getMonthName(month: number): string {
  return FULL_MONTHS[month - 1] ?? '';
}

export function formatShortDate(dateKey: string): string {
  const { month, day } = parseDateKey(dateKey);
  return `${SHORT_MONTHS[month - 1]} ${day}`;
}

export function formatWeekRangeLabel(weekKey: string): string {
  const dates = getWeekDates(weekKey, true);
  const start = parseDateKey(dates[0]);
  const end = parseDateKey(dates[6]);
  const sMonth = SHORT_MONTHS[start.month - 1];
  const eMonth = SHORT_MONTHS[end.month - 1];

  if (start.year === end.year && start.month === end.month) {
    return `${sMonth} ${start.day}–${end.day}, ${start.year}`;
  }
  if (start.year === end.year) {
    return `${sMonth} ${start.day} – ${eMonth} ${end.day}, ${start.year}`;
  }
  return `${sMonth} ${start.day}, ${start.year} – ${eMonth} ${end.day}, ${end.year}`;
}

export function getMonthCalendarWeeks(
  year: number,
  month: number,
  weekKeysWithData: Set<string>,
  dateKeysWithData: Set<string>,
  todayKey: string = getTodayDateKey(),
): CalendarWeekRow[] {
  const firstOfMonth = formatDateKey(year, month, 1);
  const firstDow = dateKeyToUtc(firstOfMonth).getUTCDay() || 7; // Mon=1 .. Sun=7
  let cursor = addDays(firstOfMonth, -(firstDow - 1));

  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastOfMonth = formatDateKey(year, month, lastDay);

  const rows: CalendarWeekRow[] = [];
  while (cursor <= lastOfMonth || rows.length === 0) {
    const info = getIsoWeekInfo(cursor);
    const days = [];
    let anyDayHasData = false;
    for (let i = 0; i < 7; i++) {
      const dk = addDays(cursor, i);
      const parsed = parseDateKey(dk);
      const hasData = dateKeysWithData.has(dk);
      if (hasData) anyDayHasData = true;
      days.push({
        dateKey: dk,
        day: parsed.day,
        inMonth: parsed.month === month && parsed.year === year,
        isToday: dk === todayKey,
        isWeekend: i >= 5,
        hasData,
      });
    }
    rows.push({
      weekKey: info.weekKey,
      weekNumber: info.weekNumber,
      isoYear: info.isoYear,
      hasData: weekKeysWithData.has(info.weekKey) || anyDayHasData,
      days,
    });
    cursor = addDays(cursor, 7);
    if (rows.length >= 6) break;
  }
  return rows;
}
