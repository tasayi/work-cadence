import { describe, expect, it } from 'vitest';
import { createEmptyWorkspace, ensureDay, ensureWeek } from '../../src/core/migrations';
import {
  applyEowCarryForward,
  buildEowReviewSnapshot,
  carryForwardAllPendingForDay,
  carryForwardDailyItem,
  carryForwardWeeklyItem,
} from '../../src/core/rollover';

function makeSampleWorkspace() {
  const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
  const w = ensureWeek(ws, '2026-W51');
  w.rawWeeklyPlan = '- [x] complete task a\n- [ ] look for b\n- [ ] follow on c';
  const mon = ensureDay(ws, '2026-W51', '2026-12-14');
  mon.rawPlan = [
    'prj1',
    '- [x] discuss with abc employe for procurmenet status',
    '- [ ] submit report',
    '- [ ] bring the item and call xyz - emp2',
    'prj2',
    '- [ ] things are to be done - emp1',
  ].join('\n');
  mon.rawEod = '- [x] work done for unrelated proj3\n- [x] training on pos';
  return ws;
}

describe('rollover', () => {
  it('carries forward a single daily item preserving its project heading', () => {
    const ws = makeSampleWorkspace();
    const res = carryForwardDailyItem(ws, '2026-W51', '2026-12-14', 2, false);
    expect(res.carried).toBe(true);
    expect(res.targetDateKey).toBe('2026-12-15');
    expect(res.data.weeks['2026-W51'].days['2026-12-14'].rawPlan).toContain('- [>] submit report');
    expect(res.data.weeks['2026-W51'].days['2026-12-15'].rawPlan).toBe(
      'prj1\n- [ ] submit report',
    );
  });

  it('carries forward all pending daily items across Friday -> next Monday', () => {
    const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
    const fri = ensureDay(ws, '2026-W51', '2026-12-18');
    fri.rawPlan = 'prj1\n- [x] done item\n- [ ] move me\nprj2\n- [ ] move me too';

    const res = carryForwardAllPendingForDay(ws, '2026-W51', '2026-12-18', false);
    expect(res.carriedCount).toBe(2);
    expect(res.targetWeekKey).toBe('2026-W52');
    expect(res.targetDateKey).toBe('2026-12-21');
    expect(res.data.weeks['2026-W52'].days['2026-12-21'].rawPlan).toBe(
      'prj1\n- [ ] move me\nprj2\n- [ ] move me too',
    );
  });

  it('carries forward a weekly goal to next week', () => {
    const ws = makeSampleWorkspace();
    const res = carryForwardWeeklyItem(ws, '2026-W51', 1);
    expect(res.carried).toBe(true);
    expect(res.targetWeekKey).toBe('2026-W52');
    expect(res.data.weeks['2026-W51'].rawWeeklyPlan).toContain('- [>] look for b');
    expect(res.data.weeks['2026-W52'].rawWeeklyPlan).toBe('- [ ] look for b');
  });

  it('builds EOW review snapshot and applies rewritten carry-forward items', () => {
    const ws = makeSampleWorkspace();
    const snap = buildEowReviewSnapshot(ws, '2026-W51');
    expect(snap.completedWeekly).toHaveLength(1);
    expect(snap.completedPlanned).toHaveLength(1);
    expect(snap.completedAdHoc).toHaveLength(2);
    expect(snap.remainingWeekly).toHaveLength(2);
    expect(snap.remainingDaily).toHaveLength(3);

    const applied = applyEowCarryForward(ws, '2026-W51', [
      {
        source: 'weekly',
        lineIndex: 1,
        text: 'finalize look for b with vendor',
        project: 'weekly',
        target: 'next_weekly',
      },
      {
        source: 'plan',
        dateKey: '2026-12-14',
        lineIndex: 2,
        text: 'submit updated report',
        project: 'prj1',
        target: 'next_monday',
      },
    ]);

    expect(applied.carriedCount).toBe(2);
    expect(applied.nextWeekKey).toBe('2026-W52');
    expect(applied.nextMondayKey).toBe('2026-12-21');
    expect(applied.data.weeks['2026-W52'].rawWeeklyPlan).toBe(
      '- [ ] finalize look for b with vendor',
    );
    expect(applied.data.weeks['2026-W52'].days['2026-12-21'].rawPlan).toBe(
      'prj1\n- [ ] submit updated report',
    );
    expect(applied.data.weeks['2026-W51'].eowReviewedAt).not.toBeNull();
  });
});
