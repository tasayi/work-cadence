// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PlannerStore, type PersistenceDriver } from '../../src/state/store';
import type { MinimalFileHandle } from '../../src/storage/fileAdapter';
import { mountApp } from '../../src/ui/app';

function createTestStore() {
  let buf: string | null = null;
  const driver: PersistenceDriver = {
    saveBuffer: async (t) => {
      buf = t;
    },
    loadBuffer: async () => buf,
    clearBuffer: async () => {
      buf = null;
    },
    saveHandle: async () => {},
    loadHandle: async () => null,
    clearHandle: async () => {},
    writeHandle: async (_h: MinimalFileHandle) => true,
    iterations: 10000,
  };
  return new PlannerStore(driver, '2026-12-18');
}

describe('UI integration (jsdom)', () => {
  it('renders lock screen, creates workspace, imports user notes, toggles checks, reviews EOW, and shows analytics & AI digest', async () => {
    const root = document.createElement('div');
    document.body.innerHTML = '';
    document.body.appendChild(root);

    const store = createTestStore();
    const unmount = mountApp(root, store);
    await store.init();

    // Lock screen visible
    expect(root.querySelector('.lock-screen')).not.toBeNull();

    // Create encrypted workspace
    await store.createWorkspace('TestPass#1');
    expect(root.querySelector('.topbar')).not.toBeNull();
    expect(root.querySelector('.weekly-card')).not.toBeNull();

    // Quick Paste Notes modal flow
    (root.querySelector('[data-testid="quick-import-btn"]') as HTMLButtonElement).click();
    const pasteTa = root.querySelector(
      '[data-testid="quick-import-textarea"]',
    ) as HTMLTextAreaElement;
    pasteTa.value = `week 51
complete task a
look for b
follow on c

monday
Plan
prj1
discuss with abc employe for procurmenet status
submit report
bring the item and call xyz - emp2
prj2
things are to be done - emp1
review parts

EOD
work done for unrelated proj3
training on pos`;
    (root.querySelector('[data-testid="quick-import-submit"]') as HTMLButtonElement).click();

    // Weekly checklist rendered with checkboxes at start of sentences
    const weeklyChecklist = root.querySelector('[data-testid="weekly-checklist"]');
    expect(weeklyChecklist?.textContent).toContain('complete task a');
    const firstCheck = weeklyChecklist?.querySelector('.task-check-btn') as HTMLButtonElement;
    firstCheck.click();
    expect(store.getState().data?.weeks['2026-W51'].rawWeeklyPlan).toContain(
      '- [x] complete task a',
    );

    // Day accordion expanded for Monday (2026-12-14)
    const monCard = root.querySelector('[data-testid="day-card-2026-12-14"]');
    expect(monCard?.classList.contains('expanded')).toBe(true);
    expect(monCard?.textContent).toContain('prj1');
    expect(monCard?.textContent).toContain('emp2');
    expect(monCard?.textContent).toContain('proj3');

    // Toggle Monday plan task done
    const monFirstCheck = monCard?.querySelector('.task-check-btn') as HTMLButtonElement;
    monFirstCheck.click();
    expect(root.querySelector('[data-testid="day-card-2026-12-14"]')?.textContent).toContain(
      'Plan 1/5 · 20%',
    );

    // Calendar popover navigation
    (root.querySelector('[data-testid="calendar-toggle-btn"]') as HTMLButtonElement).click();
    expect(root.querySelector('[data-testid="calendar-popover"]')).not.toBeNull();
    (root.querySelector('[data-testid="prev-week-btn"]') as HTMLButtonElement).click();
    expect(store.getState().activeWeekKey).toBe('2026-W50');
    (root.querySelector('[data-testid="next-week-btn"]') as HTMLButtonElement).click();
    expect(store.getState().activeWeekKey).toBe('2026-W51');

    // Analytics view
    (root.querySelector('[data-testid="nav-analytics"]') as HTMLButtonElement).click();
    expect(root.textContent).toContain('Day-by-Day Progress');
    expect(root.textContent).toContain('prj1');
    expect(root.textContent).toContain('proj3');
    expect(root.textContent).toContain('emp2');

    // EOW review carry-forward
    (root.querySelector('[data-testid="nav-eow"]') as HTMLButtonElement).click();
    expect(root.textContent).toContain('End-of-Week Review · 2026-W51');
    (root.querySelector('[data-testid="eow-apply-btn"]') as HTMLButtonElement).click();
    expect(store.getState().data?.weeks['2026-W52'].rawWeeklyPlan).toContain('look for b');

    // AI & Data view
    (root.querySelector('[data-testid="nav-ai"]') as HTMLButtonElement).click();
    expect(root.textContent).toContain('tools/wpt-read.mjs');
    expect(root.textContent).toContain('workPlanntrack — AI Analysis Request');

    unmount();
  });
});
