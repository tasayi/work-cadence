import { formatShortDate, getWeekDates, getWeekdayName } from './calendar';
import { parseSection } from './parser';
import type { AssigneeMetric, DayMetric, ProjectMetric, WeekAnalytics, WorkspaceData } from './types';

function pct(done: number, activeTotal: number): number {
  if (activeTotal <= 0) return 0;
  return Math.round((done / activeTotal) * 100);
}

export function computeWeekAnalytics(
  data: WorkspaceData,
  weekKey: string,
  includeWeekend = false,
): WeekAnalytics {
  const week = data.weeks[weekKey];
  const dates = getWeekDates(weekKey, includeWeekend);

  const weeklyGoals = {
    total: 0,
    done: 0,
    pending: 0,
    carried: 0,
    dropped: 0,
    completionPct: 0,
  };

  const projectMap = new Map<string, ProjectMetric>();
  const assigneeMap = new Map<string, AssigneeMetric>();

  const ensureProject = (name: string): ProjectMetric => {
    const key = name.toLowerCase();
    let entry = projectMap.get(key);
    if (!entry) {
      entry = {
        project: key,
        total: 0,
        planned: 0,
        done: 0,
        pending: 0,
        carried: 0,
        dropped: 0,
        adHoc: 0,
        completionPct: 0,
      };
      projectMap.set(key, entry);
    }
    return entry;
  };

  const recordAssignee = (name: string, item: AssigneeMetric['items'][number]) => {
    const key = name.toLowerCase();
    let entry = assigneeMap.get(key);
    if (!entry) {
      entry = {
        assignee: name,
        total: 0,
        done: 0,
        pending: 0,
        carried: 0,
        dropped: 0,
        items: [],
      };
      assigneeMap.set(key, entry);
    }
    entry.total++;
    if (item.status === 'done') entry.done++;
    else if (item.status === 'pending') entry.pending++;
    else if (item.status === 'carried') entry.carried++;
    else if (item.status === 'dropped') entry.dropped++;
    entry.items.push(item);
  };

  if (week?.rawWeeklyPlan) {
    const wp = parseSection(week.rawWeeklyPlan, { mode: 'weekly', weekKey });
    for (const item of wp.items) {
      weeklyGoals.total++;
      if (item.status === 'done') weeklyGoals.done++;
      else if (item.status === 'pending') weeklyGoals.pending++;
      else if (item.status === 'carried') weeklyGoals.carried++;
      else if (item.status === 'dropped') weeklyGoals.dropped++;

      if (item.project && item.project !== 'weekly') {
        const pm = ensureProject(item.project);
        pm.total++;
        pm.planned++;
        if (item.status === 'done') pm.done++;
        else if (item.status === 'pending') pm.pending++;
        else if (item.status === 'carried') pm.carried++;
        else if (item.status === 'dropped') pm.dropped++;
      }

      for (const a of item.assignees) {
        recordAssignee(a, item);
      }
    }
    weeklyGoals.completionPct = pct(weeklyGoals.done, weeklyGoals.total - weeklyGoals.dropped);
  }

  let totalPlanned = 0;
  let totalDone = 0;
  let totalPending = 0;
  let totalCarried = 0;
  let totalDropped = 0;
  let totalAdHocEod = 0;

  // Include weekend days if they actually contain data even when showWeekend is false
  const allDates = getWeekDates(weekKey, true);
  const datesToInclude = dates.slice();
  if (!includeWeekend && week) {
    for (const dk of allDates.slice(5)) {
      const rec = week.days[dk];
      if (rec && (rec.rawPlan.trim() || rec.rawEod.trim())) {
        datesToInclude.push(dk);
      }
    }
  }

  const days: DayMetric[] = datesToInclude.map((dateKey) => {
    const rec = week?.days[dateKey];
    let planned = 0;
    let done = 0;
    let pending = 0;
    let carried = 0;
    let dropped = 0;
    let adHocEod = 0;

    if (rec?.rawPlan) {
      const plan = parseSection(rec.rawPlan, { mode: 'plan', weekKey, dateKey });
      for (const item of plan.items) {
        planned++;
        if (item.status === 'done') done++;
        else if (item.status === 'pending') pending++;
        else if (item.status === 'carried') carried++;
        else if (item.status === 'dropped') dropped++;

        const pm = ensureProject(item.project);
        pm.total++;
        pm.planned++;
        if (item.status === 'done') pm.done++;
        else if (item.status === 'pending') pm.pending++;
        else if (item.status === 'carried') pm.carried++;
        else if (item.status === 'dropped') pm.dropped++;

        for (const a of item.assignees) {
          recordAssignee(a, item);
        }
      }
    }

    if (rec?.rawEod) {
      const eod = parseSection(rec.rawEod, { mode: 'eod', weekKey, dateKey });
      for (const item of eod.items) {
        if (item.status === 'done') adHocEod++;

        const pm = ensureProject(item.project);
        pm.total++;
        if (item.status === 'done') {
          pm.adHoc++;
          pm.done++;
        } else if (item.status === 'pending') pm.pending++;
        else if (item.status === 'carried') pm.carried++;
        else if (item.status === 'dropped') pm.dropped++;

        for (const a of item.assignees) {
          recordAssignee(a, item);
        }
      }
    }

    totalPlanned += planned;
    totalDone += done;
    totalPending += pending;
    totalCarried += carried;
    totalDropped += dropped;
    totalAdHocEod += adHocEod;

    return {
      dateKey,
      weekday: getWeekdayName(dateKey),
      shortDate: formatShortDate(dateKey),
      planned,
      done,
      pending,
      carried,
      dropped,
      adHocEod,
      completionPct: pct(done, planned - dropped),
    };
  });

  const projects = Array.from(projectMap.values())
    .map((p) => ({
      ...p,
      completionPct: pct(p.done, p.total - p.dropped),
    }))
    .sort((a, b) => b.total - a.total || a.project.localeCompare(b.project));

  const assignees = Array.from(assigneeMap.values()).sort(
    (a, b) => b.pending - a.pending || b.total - a.total || a.assignee.localeCompare(b.assignee),
  );

  return {
    weekKey,
    weeklyGoals,
    totals: {
      planned: totalPlanned,
      done: totalDone,
      pending: totalPending,
      carried: totalCarried,
      dropped: totalDropped,
      adHocEod: totalAdHocEod,
      completionPct: pct(totalDone, totalPlanned - totalDropped),
      activeProjects: projects.length,
    },
    days,
    projects,
    assignees,
  };
}

export function analyticsToMarkdown(a: WeekAnalytics): string {
  const lines: string[] = [];
  lines.push(`## ${a.weekKey} Analytics Summary`);
  lines.push('');
  lines.push(
    `- Weekly Goals: ${a.weeklyGoals.done}/${a.weeklyGoals.total - a.weeklyGoals.dropped} (${a.weeklyGoals.completionPct}%)`,
  );
  lines.push(
    `- Daily Planned: ${a.totals.done}/${a.totals.planned - a.totals.dropped} (${a.totals.completionPct}%) | Carry Forward: ${a.totals.carried} | Ad-hoc EOD: ${a.totals.adHocEod}`,
  );
  lines.push('');
  lines.push('### Day-by-Day');
  lines.push('| Day | Planned | Done | Pending | Carry Fwd | Dropped | Ad-hoc EOD | % Complete |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const d of a.days) {
    lines.push(
      `| ${d.weekday} (${d.shortDate}) | ${d.planned} | ${d.done} | ${d.pending} | ${d.carried} | ${d.dropped} | ${d.adHocEod} | ${d.completionPct}% |`,
    );
  }
  lines.push('');
  lines.push('### By Project');
  lines.push('| Project | Total | Planned | Ad-hoc | Done | Pending | Carry Fwd | % Complete |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const p of a.projects) {
    lines.push(
      `| ${p.project} | ${p.total} | ${p.planned} | ${p.adHoc} | ${p.done} | ${p.pending} | ${p.carried} | ${p.completionPct}% |`,
    );
  }
  if (a.assignees.length > 0) {
    lines.push('');
    lines.push('### By Assignee');
    lines.push('| Assignee | Total | Done | Pending | Carry Fwd |');
    lines.push('| :--- | ---: | ---: | ---: | ---: |');
    for (const as of a.assignees) {
      lines.push(`| ${as.assignee} | ${as.total} | ${as.done} | ${as.pending} | ${as.carried} |`);
    }
  }
  return lines.join('\n');
}

function csvEscape(v: string | number): string {
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function analyticsToCsv(a: WeekAnalytics): string {
  const rows: string[] = [];
  rows.push('Section,Label,Planned,AdHoc,Done,Pending,Carried,Dropped,CompletionPct');
  for (const d of a.days) {
    rows.push(
      [
        'Day',
        `${d.weekday} ${d.shortDate}`,
        d.planned,
        d.adHocEod,
        d.done,
        d.pending,
        d.carried,
        d.dropped,
        d.completionPct,
      ]
        .map(csvEscape)
        .join(','),
    );
  }
  for (const p of a.projects) {
    rows.push(
      [
        'Project',
        p.project,
        p.planned,
        p.adHoc,
        p.done,
        p.pending,
        p.carried,
        p.dropped,
        p.completionPct,
      ]
        .map(csvEscape)
        .join(','),
    );
  }
  return rows.join('\n');
}
