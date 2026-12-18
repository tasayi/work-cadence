import { analyticsToMarkdown, computeWeekAnalytics } from './analytics';
import { formatShortDate, formatWeekRangeLabel, getWeekDates, getWeekdayName } from './calendar';
import { parseSection } from './parser';
import type { ParsedItem, WorkspaceData } from './types';

export interface AiDigestOptions {
  weekKeys: string[];
  projectFilter?: string;
  includeInstructions?: boolean;
}

function matchesProject(item: ParsedItem, filter?: string): boolean {
  if (!filter || filter === 'all') return true;
  return item.project.toLowerCase() === filter.toLowerCase();
}

export function buildAiDigestMarkdown(data: WorkspaceData, options: AiDigestOptions): string {
  const { weekKeys, projectFilter, includeInstructions = true } = options;
  const out: string[] = [];

  if (includeInstructions) {
    out.push('# Work Cadence — AI Analysis Request');
    out.push(
      'Analyze the work log below and provide: (1) Executive summary of completed work, (2) Key blockers & repeatedly carried-forward items, (3) Project-wise progress assessment, (4) Actionable follow-ups grouped by team member, and (5) Suggested top priorities for next week.',
    );
    if (projectFilter && projectFilter !== 'all') {
      out.push(`Focus filter: project \`${projectFilter}\`.`);
    }
    out.push('');
  }

  for (const weekKey of weekKeys) {
    const week = data.weeks[weekKey];
    out.push(`# ${weekKey} (${formatWeekRangeLabel(weekKey)})`);
    if (!week) {
      out.push('_No records for this week._');
      out.push('');
      continue;
    }

    const wp = parseSection(week.rawWeeklyPlan, { mode: 'weekly', weekKey }).items.filter((i) =>
      matchesProject(i, projectFilter),
    );
    out.push('## Top-Level Weekly Plan');
    if (wp.length === 0) {
      out.push('- _(empty)_');
    } else {
      for (const item of wp) {
        const mark =
          item.status === 'done'
            ? '[x]'
            : item.status === 'carried'
              ? '[>]'
              : item.status === 'dropped'
                ? '[-]'
                : '[ ]';
        out.push(`- ${mark} ${item.text}`);
      }
    }
    out.push('');

    const dates = getWeekDates(weekKey, true);
    for (const dateKey of dates) {
      const day = week.days[dateKey];
      if (!day || (!day.rawPlan.trim() && !day.rawEod.trim() && !(day.rawNotes ?? '').trim())) continue;

      const planItems = parseSection(day.rawPlan, { mode: 'plan', weekKey, dateKey }).items.filter(
        (i) => matchesProject(i, projectFilter),
      );
      const eodItems = parseSection(day.rawEod, { mode: 'eod', weekKey, dateKey }).items.filter(
        (i) => matchesProject(i, projectFilter),
      );
      const notesText = (!projectFilter || projectFilter === 'all') ? (day.rawNotes ?? '').trim() : '';
      if (planItems.length === 0 && eodItems.length === 0 && !notesText) continue;

      out.push(`## ${getWeekdayName(dateKey)}, ${formatShortDate(dateKey)} (${dateKey})`);
      if (planItems.length > 0) {
        out.push('### Plan');
        for (const item of planItems) {
          const mark =
            item.status === 'done'
              ? '[x]'
              : item.status === 'carried'
                ? '[>]'
                : item.status === 'dropped'
                  ? '[-]'
                  : '[ ]';
          out.push(`- ${mark} [${item.project}] ${item.text}`);
        }
      }
      if (eodItems.length > 0) {
        out.push('### EOD (Unplanned / Ad-hoc)');
        for (const item of eodItems) {
          const mark = item.status === 'done' ? '[x]' : '[ ]';
          out.push(`- ${mark} [${item.project}] ${item.text}`);
        }
      }
      if (notesText) {
        out.push('### Notes / Highlights');
        out.push(notesText);
      }
      out.push('');
    }

    const analytics = computeWeekAnalytics(data, weekKey, data.settings.showWeekend);
    out.push(analyticsToMarkdown(analytics));
    out.push('');
  }

  return out.join('\n').trim() + '\n';
}

export function buildAiDigestJson(data: WorkspaceData, options: AiDigestOptions) {
  const { weekKeys, projectFilter } = options;
  return {
    app: 'workPlanntrack',
    exportedAt: new Date().toISOString(),
    projectFilter: projectFilter && projectFilter !== 'all' ? projectFilter : null,
    weeks: weekKeys.map((weekKey) => {
      const week = data.weeks[weekKey];
      const analytics = computeWeekAnalytics(data, weekKey, data.settings.showWeekend);
      const weeklyPlan = week
        ? parseSection(week.rawWeeklyPlan, { mode: 'weekly', weekKey }).items.filter((i) =>
            matchesProject(i, projectFilter),
          )
        : [];
      const days: Record<string, { plan: ParsedItem[]; eod: ParsedItem[]; notes?: string }> = {};
      if (week) {
        for (const dateKey of getWeekDates(weekKey, true)) {
          const d = week.days[dateKey];
          if (!d || (!d.rawPlan.trim() && !d.rawEod.trim() && !(d.rawNotes ?? '').trim())) continue;
          const plan = parseSection(d.rawPlan, { mode: 'plan', weekKey, dateKey }).items.filter(
            (i) => matchesProject(i, projectFilter),
          );
          const eod = parseSection(d.rawEod, { mode: 'eod', weekKey, dateKey }).items.filter((i) =>
            matchesProject(i, projectFilter),
          );
          const notes = (!projectFilter || projectFilter === 'all') ? (d.rawNotes ?? '').trim() : '';
          if (plan.length > 0 || eod.length > 0 || notes) {
            days[dateKey] = notes ? { plan, eod, notes } : { plan, eod };
          }
        }
      }
      return {
        weekKey,
        rangeLabel: formatWeekRangeLabel(weekKey),
        eowReviewedAt: week?.eowReviewedAt ?? null,
        weeklyPlan,
        days,
        analytics,
      };
    }),
  };
}
