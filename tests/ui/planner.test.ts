// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PlannerStore, type PersistenceDriver } from '../../src/state/store';
import type { MinimalFileHandle } from '../../src/storage/fileAdapter';
import { mountApp } from '../../src/ui/app';

function createTestStore() {
  let buf: Uint8Array | null = null;
  const driver: PersistenceDriver = {
    saveBuffer: async (bytes) => {
      buf = bytes;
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

    // Lock screen visible with Work Cadence branding & Logo B SVG
    expect(root.querySelector('.lock-screen')).not.toBeNull();
    expect(root.textContent).toContain('Work Cadence');
    expect(root.textContent).toContain('Weekly-to-daily work rhythm, effortlessly tracked.');
    expect(root.querySelector('.brand-logo')).not.toBeNull();

    // Create encrypted workspace
    await store.createWorkspace('TestPass#1');
    expect(root.querySelector('.topbar')).not.toBeNull();
    expect(root.querySelector('.topbar .brand-logo')).not.toBeNull();
    expect(root.querySelector('.topbar')?.textContent).toContain('Work Cadence');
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
    expect(root.textContent).toContain('Work Cadence — AI Analysis Request');

    unmount();
  });

  it('keeps textarea active while typing first character and allows creating project headings in Daily Plan Checklist mode', async () => {
    const root = document.createElement('div');
    document.body.innerHTML = '';
    document.body.appendChild(root);

    const store = createTestStore();
    const unmount = mountApp(root, store);
    await store.init();
    await store.createWorkspace('TestPass#2');

    // Type first character into empty Weekly Plan textarea -> must stay in Write mode with focus
    const weeklyTa = root.querySelector('[data-testid="weekly-textarea"]') as HTMLTextAreaElement;
    expect(weeklyTa).not.toBeNull();
    weeklyTa.focus();
    weeklyTa.value = 'c';
    weeklyTa.dispatchEvent(new Event('input', { bubbles: true }));

    const weeklyTaAfterFirst = root.querySelector(
      '[data-testid="weekly-textarea"]',
    ) as HTMLTextAreaElement;
    expect(weeklyTaAfterFirst).not.toBeNull();
    expect(document.activeElement).toBe(weeklyTaAfterFirst);
    expect(root.querySelector('[data-testid="weekly-checklist"]')).toBeNull();

    // Continue typing multi-line goals, then explicitly convert to Checklist
    weeklyTaAfterFirst.value = 'complete task a\nlook for b';
    weeklyTaAfterFirst.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector('[data-testid="weekly-textarea"]')).not.toBeNull();
    (root.querySelector('[data-testid="weekly-mode-checklist"]') as HTMLButtonElement).click();
    expect(root.querySelector('[data-testid="weekly-checklist"]')?.textContent).toContain(
      'complete task a',
    );

    // Same first-character stability for Daily Plan textarea
    const dk = '2026-12-18';
    const planTa = root.querySelector(`[data-focus-key="plan:${dk}"]`) as HTMLTextAreaElement;
    expect(planTa).not.toBeNull();
    planTa.focus();
    planTa.value = 'p';
    planTa.dispatchEvent(new Event('input', { bubbles: true }));
    const planTaAfterFirst = root.querySelector(
      `[data-focus-key="plan:${dk}"]`,
    ) as HTMLTextAreaElement;
    expect(planTaAfterFirst).not.toBeNull();
    expect(document.activeElement).toBe(planTaAfterFirst);

    // Switch Daily Plan to Checklist mode (via explicit button) and add custom heading "Hiring"
    (root.querySelector(`[data-testid="plan-generate-checkboxes-${dk}"]`) as HTMLButtonElement).click();
    // Clear the test char and test adding a heading on a fresh empty checklist
    store.updateDaySection(dk, 'rawPlan', '');
    store.setSectionMode(`plan:${dk}`, 'checklist');

    const headingInput = root.querySelector(
      `[data-testid="plan-heading-input-${dk}"]`,
    ) as HTMLInputElement;
    headingInput.value = 'Hiring';
    headingInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    // Heading appears immediately even before tasks are added, and is auto-selected
    expect(root.querySelector(`[data-testid="plan-checklist-${dk}"]`)?.textContent).toContain(
      'Hiring:',
    );
    const select = root.querySelector(
      `[data-testid="plan-project-select-${dk}"]`,
    ) as HTMLSelectElement;
    expect(select.value).toBe('hiring');

    // Add task under selected heading
    const taskInput = root.querySelector(
      `[data-testid="plan-add-input-${dk}"]`,
    ) as HTMLInputElement;
    taskInput.value = 'schedule interview';
    taskInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(store.getState().data?.weeks['2026-W51'].days[dk].rawPlan).toBe(
      'Hiring:\n- [ ] schedule interview',
    );

    // Prefix shorthand still works and creates prj3 heading
    const taskInput2 = root.querySelector(
      `[data-testid="plan-add-input-${dk}"]`,
    ) as HTMLInputElement;
    taskInput2.value = 'prj3: verify vendor quote';
    taskInput2.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(store.getState().data?.weeks['2026-W51'].days[dk].rawPlan).toBe(
      'Hiring:\n- [ ] schedule interview\nprj3\n- [ ] verify vendor quote',
    );

    // Verify both projects show up in Analytics
    (root.querySelector('[data-testid="nav-analytics"]') as HTMLButtonElement).click();
    expect(root.textContent).toContain('hiring');
    expect(root.textContent).toContain('prj3');

    unmount();
  });

  it('supports Weekly Plan headings/project dropdown and keeps Top Bar free of Saving/Unsaved flicker', async () => {
    const root = document.createElement('div');
    document.body.innerHTML = '';
    document.body.appendChild(root);

    const store = createTestStore();
    const unmount = mountApp(root, store);
    await store.init();
    await store.createWorkspace('TestPass#3');

    // Type into Weekly Plan -> Top Bar must not show "Saving..." or "Unsaved"
    const weeklyTa = root.querySelector('[data-testid="weekly-textarea"]') as HTMLTextAreaElement;
    weeklyTa.value = 'prep review';
    weeklyTa.dispatchEvent(new Event('input', { bubbles: true }));
    const topbarText = root.querySelector('.topbar')?.textContent ?? '';
    expect(topbarText).not.toContain('Saving...');
    expect(topbarText).not.toContain('Unsaved');
    expect(topbarText).not.toContain('Saved locally');

    // Switch Weekly Plan to Checklist and create heading "Roadmap"
    (root.querySelector('[data-testid="weekly-mode-checklist"]') as HTMLButtonElement).click();
    const wHeadingInput = root.querySelector('[data-testid="weekly-heading-input"]') as HTMLInputElement;
    wHeadingInput.value = 'Roadmap';
    wHeadingInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(root.querySelector('[data-testid="weekly-checklist"]')?.textContent).toContain('Roadmap:');
    const wSelect = root.querySelector('[data-testid="weekly-project-select"]') as HTMLSelectElement;
    expect(wSelect.value).toBe('roadmap');

    const wAddInput = root.querySelector('[data-testid="weekly-add-input"]') as HTMLInputElement;
    wAddInput.value = 'align Q1 milestones';
    wAddInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    const wAddInput2 = root.querySelector('[data-testid="weekly-add-input"]') as HTMLInputElement;
    wAddInput2.value = 'prj2: finalize specs';
    wAddInput2.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(store.getState().data?.weeks['2026-W51'].rawWeeklyPlan).toBe(
      'prep review\nRoadmap:\n- [ ] align Q1 milestones\nprj2\n- [ ] finalize specs',
    );

    unmount();
  });

  it('renders Daily Notes Markdown Write/Preview and manages image & non-image attachments without affecting Plan %', async () => {
    const root = document.createElement('div');
    document.body.innerHTML = '';
    document.body.appendChild(root);

    const store = createTestStore();
    const unmount = mountApp(root, store);
    await store.init();
    await store.createWorkspace('TestPass#4');

    const dk = '2026-12-18';
    const notesTa = root.querySelector(`[data-testid="notes-textarea-${dk}"]`) as HTMLTextAreaElement;
    expect(notesTa).not.toBeNull();
    notesTa.focus();
    notesTa.value = '#';
    notesTa.dispatchEvent(new Event('input', { bubbles: true }));
    // Still in Write mode after first character
    const notesTa2 = root.querySelector(`[data-testid="notes-textarea-${dk}"]`) as HTMLTextAreaElement;
    expect(notesTa2).not.toBeNull();
    notesTa2.value = '## Highlight\nMet **client** team.';
    notesTa2.dispatchEvent(new Event('input', { bubbles: true }));

    // Preview Markdown renders formatted elements
    (root.querySelector(`[data-testid="notes-mode-preview-${dk}"]`) as HTMLButtonElement).click();
    const preview = root.querySelector(`[data-testid="notes-preview-${dk}"]`);
    expect(preview?.querySelector('h2')?.textContent).toBe('Highlight');
    expect(preview?.querySelector('strong')?.textContent).toBe('client');

    // Attach Excel file and PNG image
    const xlsxMeta = store.addDayAttachment(dk, {
      name: 'summary.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    });
    const pngMeta = store.addDayAttachment(dk, {
      name: 'photo.png',
      mimeType: 'image/png',
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });

    expect(root.querySelector(`[data-testid="day-note-badge-${dk}"]`)?.textContent).toBe('Note');
    expect(root.querySelector(`[data-testid="day-file-badge-${dk}"]`)?.textContent).toBe('2 files');
    expect(root.querySelector(`[data-testid="att-card-${xlsxMeta.id}"]`)?.textContent).toContain('XLSX');
    expect(root.querySelector(`[data-testid="att-card-${pngMeta.id}"]`)?.textContent).toContain('photo.png');

    // Remove xlsx attachment updates badge
    (root.querySelector(`[data-testid="att-remove-${xlsxMeta.id}"]`) as HTMLButtonElement).click();
    expect(root.querySelector(`[data-testid="day-file-badge-${dk}"]`)?.textContent).toBe('1 file');

    // Plan badge unaffected by notes/attachments
    expect(root.querySelector(`[data-testid="day-card-${dk}"]`)?.textContent).toContain('No plan');

    unmount();
  });
});
