import { describe, expect, it } from 'vitest';
import {
  analyticsToCsv,
  analyticsToMarkdown,
  computeWeekAnalytics,
} from '../../src/core/analytics';
import { createEmptyWorkspace, ensureDay, ensureWeek } from '../../src/core/migrations';

describe('analytics', () => {
  it('computes accurate weekly, daily, project, and assignee metrics', () => {
    const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
    const w = ensureWeek(ws, '2026-W51');
    w.rawWeeklyPlan = '- [x] complete task a\n- [ ] look for b\n- [-] dropped goal';
    const mon = ensureDay(ws, '2026-W51', '2026-12-14');
    mon.rawPlan = [
      'prj1',
      '- [x] discuss with abc',
      '- [ ] submit report - emp2',
      '- [>] old task - emp2',
      'prj2',
      '- [ ] review parts - emp1',
      '- [-] skipped task',
    ].join('\n');
    mon.rawEod = '- [x] work done for unrelated proj3\n- [x] training on pos';
    mon.rawNotes = '- [ ] not a task\n### Highlight\nGood meeting';
    mon.attachments = [
      {
        id: 'att-1',
        name: 'notes.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        addedAt: '2026-12-14T10:00:00.000Z',
      },
    ];

    const a = computeWeekAnalytics(ws, '2026-W51', false);

    // Weekly goals: 1 done / (3 - 1 dropped) = 50%
    expect(a.weeklyGoals.completionPct).toBe(50);
    // Daily planned: 5 planned, 1 dropped => active 4, 1 done => 25%
    expect(a.totals.planned).toBe(5);
    expect(a.totals.done).toBe(1);
    expect(a.totals.carried).toBe(1);
    expect(a.totals.dropped).toBe(1);
    expect(a.totals.adHocEod).toBe(2);
    expect(a.totals.completionPct).toBe(25);

    const monMetric = a.days.find((d) => d.dateKey === '2026-12-14');
    expect(monMetric?.completionPct).toBe(25);
    expect(monMetric?.adHocEod).toBe(2);

    const prj1 = a.projects.find((p) => p.project === 'prj1');
    expect(prj1).toMatchObject({ total: 3, done: 1, pending: 1, carried: 1, completionPct: 33 });

    const proj3 = a.projects.find((p) => p.project === 'proj3');
    expect(proj3).toMatchObject({ total: 1, adHoc: 1, done: 1, completionPct: 100 });

    expect(a.assignees.find((x) => x.assignee === 'emp2')).toMatchObject({
      total: 2,
      pending: 1,
      carried: 1,
    });

    const md = analyticsToMarkdown(a);
    expect(md).toContain('## 2026-W51 Analytics Summary');
    expect(md).toContain('| prj1 |');
    expect(md).toContain('| emp2 |');

    const csv = analyticsToCsv(a);
    expect(csv).toContain('Section,Label,Planned,AdHoc,Done,Pending,Carried,Dropped,CompletionPct');
    expect(csv).toContain('Project,prj1,3,0,1,1,1,0,33');
  });
});
