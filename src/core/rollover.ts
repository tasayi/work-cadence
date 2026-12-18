import { getMondayOfWeek, getNextWorkday, getWeekDates, shiftWeekKey } from './calendar';
import { ensureDay, ensureWeek } from './migrations';
import { appendTaskToSection, parseSection, setLineStatus } from './parser';
import type { EowReviewSnapshot, ParsedItem, WorkspaceData } from './types';

function cloneData(data: WorkspaceData): WorkspaceData {
  return JSON.parse(JSON.stringify(data)) as WorkspaceData;
}

export function carryForwardDailyItem(
  data: WorkspaceData,
  weekKey: string,
  dateKey: string,
  lineIndex: number,
  includeWeekend = false,
): { data: WorkspaceData; targetWeekKey: string; targetDateKey: string; carried: boolean } {
  const next = cloneData(data);
  const day = next.weeks[weekKey]?.days[dateKey];
  if (!day) {
    const t = getNextWorkday(dateKey, includeWeekend);
    return { data, targetWeekKey: t.weekKey, targetDateKey: t.dateKey, carried: false };
  }

  const parsed = parseSection(day.rawPlan, { mode: 'plan', weekKey, dateKey });
  const item = parsed.items.find((i) => i.lineIndex === lineIndex);
  const target = getNextWorkday(dateKey, includeWeekend);
  if (!item || item.status === 'done' || item.status === 'carried' || item.status === 'dropped') {
    return { data, targetWeekKey: target.weekKey, targetDateKey: target.dateKey, carried: false };
  }

  day.rawPlan = setLineStatus(day.rawPlan, lineIndex, 'carried', 'plan');
  const targetDay = ensureDay(next, target.weekKey, target.dateKey);
  targetDay.rawPlan = appendTaskToSection(targetDay.rawPlan, item.text, {
    mode: 'plan',
    project: item.project,
    status: 'pending',
  });
  next.meta.updatedAt = new Date().toISOString();

  return {
    data: next,
    targetWeekKey: target.weekKey,
    targetDateKey: target.dateKey,
    carried: true,
  };
}

export function carryForwardAllPendingForDay(
  data: WorkspaceData,
  weekKey: string,
  dateKey: string,
  includeWeekend = false,
): { data: WorkspaceData; carriedCount: number; targetWeekKey: string; targetDateKey: string } {
  const next = cloneData(data);
  const target = getNextWorkday(dateKey, includeWeekend);
  const day = next.weeks[weekKey]?.days[dateKey];
  if (!day) {
    return { data, carriedCount: 0, targetWeekKey: target.weekKey, targetDateKey: target.dateKey };
  }

  const parsed = parseSection(day.rawPlan, { mode: 'plan', weekKey, dateKey });
  const pendingItems = parsed.items.filter((i) => i.status === 'pending');
  if (pendingItems.length === 0) {
    return { data, carriedCount: 0, targetWeekKey: target.weekKey, targetDateKey: target.dateKey };
  }

  const targetDay = ensureDay(next, target.weekKey, target.dateKey);
  for (const item of pendingItems) {
    day.rawPlan = setLineStatus(day.rawPlan, item.lineIndex, 'carried', 'plan');
    targetDay.rawPlan = appendTaskToSection(targetDay.rawPlan, item.text, {
      mode: 'plan',
      project: item.project,
      status: 'pending',
    });
  }
  next.meta.updatedAt = new Date().toISOString();

  return {
    data: next,
    carriedCount: pendingItems.length,
    targetWeekKey: target.weekKey,
    targetDateKey: target.dateKey,
  };
}

export function carryForwardWeeklyItem(
  data: WorkspaceData,
  weekKey: string,
  lineIndex: number,
): { data: WorkspaceData; targetWeekKey: string; carried: boolean } {
  const next = cloneData(data);
  const nextWeekKey = shiftWeekKey(weekKey, 1);
  const week = next.weeks[weekKey];
  if (!week) {
    return { data, targetWeekKey: nextWeekKey, carried: false };
  }

  const parsed = parseSection(week.rawWeeklyPlan, { mode: 'weekly', weekKey });
  const item = parsed.items.find((i) => i.lineIndex === lineIndex);
  if (!item || item.status === 'done' || item.status === 'carried' || item.status === 'dropped') {
    return { data, targetWeekKey: nextWeekKey, carried: false };
  }

  week.rawWeeklyPlan = setLineStatus(week.rawWeeklyPlan, lineIndex, 'carried', 'weekly');
  const nextWeek = ensureWeek(next, nextWeekKey);
  nextWeek.rawWeeklyPlan = appendTaskToSection(nextWeek.rawWeeklyPlan, item.text, {
    mode: 'weekly',
    project: item.project === 'weekly' ? undefined : item.project,
    status: 'pending',
  });
  next.meta.updatedAt = new Date().toISOString();

  return { data: next, targetWeekKey: nextWeekKey, carried: true };
}

export function buildEowReviewSnapshot(data: WorkspaceData, weekKey: string): EowReviewSnapshot {
  const nextWeekKey = shiftWeekKey(weekKey, 1);
  const week = data.weeks[weekKey];
  const completedWeekly: ParsedItem[] = [];
  const completedPlanned: ParsedItem[] = [];
  const completedAdHoc: ParsedItem[] = [];
  const remainingWeekly: ParsedItem[] = [];
  const remainingDaily: ParsedItem[] = [];
  const carriedAlready: ParsedItem[] = [];

  if (week) {
    const wp = parseSection(week.rawWeeklyPlan, { mode: 'weekly', weekKey });
    for (const item of wp.items) {
      if (item.status === 'done') completedWeekly.push(item);
      else if (item.status === 'pending') remainingWeekly.push(item);
      else if (item.status === 'carried') carriedAlready.push(item);
    }

    const dates = getWeekDates(weekKey, true);
    for (const dateKey of dates) {
      const day = week.days[dateKey];
      if (!day) continue;

      const plan = parseSection(day.rawPlan, { mode: 'plan', weekKey, dateKey });
      for (const item of plan.items) {
        if (item.status === 'done') completedPlanned.push(item);
        else if (item.status === 'pending') remainingDaily.push(item);
        else if (item.status === 'carried') carriedAlready.push(item);
      }

      const eod = parseSection(day.rawEod, { mode: 'eod', weekKey, dateKey });
      for (const item of eod.items) {
        if (item.status === 'done') completedAdHoc.push(item);
        else if (item.status === 'pending') remainingDaily.push(item);
        else if (item.status === 'carried') carriedAlready.push(item);
      }
    }
  }

  return {
    weekKey,
    nextWeekKey,
    completedWeekly,
    completedPlanned,
    completedAdHoc,
    remainingWeekly,
    remainingDaily,
    carriedAlready,
  };
}

export interface EowCarryEntry {
  source: 'weekly' | 'plan' | 'eod';
  dateKey?: string;
  lineIndex: number;
  text: string;
  project: string;
  target: 'next_weekly' | 'next_monday';
}

export function applyEowCarryForward(
  data: WorkspaceData,
  weekKey: string,
  entries: EowCarryEntry[],
): { data: WorkspaceData; nextWeekKey: string; nextMondayKey: string; carriedCount: number } {
  const next = cloneData(data);
  const nextWeekKey = shiftWeekKey(weekKey, 1);
  const nextMondayKey = getMondayOfWeek(nextWeekKey);
  const week = ensureWeek(next, weekKey);

  let carriedCount = 0;
  for (const entry of entries) {
    const cleaned = entry.text.trim();
    if (!cleaned) continue;

    if (entry.source === 'weekly') {
      week.rawWeeklyPlan = setLineStatus(week.rawWeeklyPlan, entry.lineIndex, 'carried', 'weekly');
    } else if (entry.dateKey && week.days[entry.dateKey]) {
      const field = entry.source === 'plan' ? 'rawPlan' : 'rawEod';
      week.days[entry.dateKey][field] = setLineStatus(
        week.days[entry.dateKey][field],
        entry.lineIndex,
        'carried',
        entry.source,
      );
    }

    if (entry.target === 'next_weekly') {
      const nextWeek = ensureWeek(next, nextWeekKey);
      nextWeek.rawWeeklyPlan = appendTaskToSection(nextWeek.rawWeeklyPlan, cleaned, {
        mode: 'weekly',
        status: 'pending',
      });
    } else {
      const nextMonday = ensureDay(next, nextWeekKey, nextMondayKey);
      nextMonday.rawPlan = appendTaskToSection(nextMonday.rawPlan, cleaned, {
        mode: 'plan',
        project: entry.project === 'weekly' ? 'general' : entry.project,
        status: 'pending',
      });
    }
    carriedCount++;
  }

  week.eowReviewedAt = new Date().toISOString();
  next.meta.updatedAt = week.eowReviewedAt;

  return { data: next, nextWeekKey, nextMondayKey, carriedCount };
}
