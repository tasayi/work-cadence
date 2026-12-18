import { describe, expect, it } from 'vitest';
import { PlannerStore, type PersistenceDriver } from '../../src/state/store';
import type { MinimalFileHandle } from '../../src/storage/fileAdapter';

function createMockDriver() {
  let buffer: Uint8Array | null = null;
  let handle: { handle: MinimalFileHandle; name: string } | null = null;
  const writes: Uint8Array[] = [];

  const driver: PersistenceDriver = {
    saveBuffer: async (bytes) => {
      buffer = bytes;
    },
    loadBuffer: async () => buffer,
    clearBuffer: async () => {
      buffer = null;
    },
    saveHandle: async (h, name) => {
      handle = { handle: h, name };
    },
    loadHandle: async () => handle,
    clearHandle: async () => {
      handle = null;
    },
    writeHandle: async (_h, contents) => {
      writes.push(contents);
      return true;
    },
    iterations: 10000,
  };

  return { driver, getBuffer: () => buffer, writes };
}

describe('PlannerStore', () => {
  it('creates, locks, unlocks, edits, persists, and changes passphrase', async () => {
    const mock = createMockDriver();
    const store = new PlannerStore(mock.driver, '2026-12-18');
    await store.init();
    expect(store.getState().hasEncryptedBuffer).toBe(false);

    await store.createWorkspace('Pass1234');
    expect(store.getState().unlocked).toBe(true);
    expect(store.getState().activeWeekKey).toBe('2026-W51');
    expect(mock.getBuffer()).not.toBeNull();

    store.updateWeeklyPlan('complete task a\nlook for b');
    store.setWeeklyItemStatus(0, 'done');
    store.updateDaySection('2026-12-14', 'rawPlan', 'prj1\nsubmit report - emp2');
    store.updateDaySection('2026-12-14', 'rawEod', 'work done for unrelated proj3');
    store.carryDailyItem('2026-12-14', 1);

    expect(store.getState().data?.weeks['2026-W51'].days['2026-12-15'].rawPlan).toBe(
      'prj1\n- [ ] submit report - emp2',
    );

    const saved = await store.saveNow(true);
    expect(saved).toBe(true);
    expect(store.getState().dirty).toBe(false);

    await store.changePassphrase('NewPass5678');
    await store.lock();
    expect(store.getState().unlocked).toBe(false);
    expect(store.getState().data).toBeNull();

    await expect(store.unlockFromBuffer('Pass1234')).rejects.toThrow(/Decryption failed/);
    await store.unlockFromBuffer('NewPass5678');
    expect(store.getState().unlocked).toBe(true);
    expect(store.getState().data?.weeks['2026-W51'].rawWeeklyPlan).toBe(
      '- [x] complete task a\nlook for b',
    );
  });

  it('imports raw week notes and handles EOW carry-forward and theme/weekend toggles', async () => {
    const mock = createMockDriver();
    const store = new PlannerStore(mock.driver, '2026-12-18');
    await store.init();
    await store.createWorkspace('Pass1234');

    store.applyQuickImport(`week 51
complete task a
monday
Plan
prj1
submit report
EOD
training on pos`);

    expect(store.getState().activeWeekKey).toBe('2026-W51');
    expect(store.getState().data?.weeks['2026-W51'].rawWeeklyPlan).toBe('- [ ] complete task a');
    expect(store.getState().data?.weeks['2026-W51'].days['2026-12-14'].rawEod).toBe(
      '- [x] training on pos',
    );

    store.applyEowCarry([
      {
        source: 'weekly',
        lineIndex: 0,
        text: 'finish task a',
        project: 'weekly',
        target: 'next_weekly',
      },
    ]);
    expect(store.getState().data?.weeks['2026-W52'].rawWeeklyPlan).toBe('- [ ] finish task a');

    store.toggleTheme();
    store.toggleWeekend();
    expect(store.getState().data?.settings.theme).toBe('dark');
    expect(store.getState().data?.settings.showWeekend).toBe(true);
  });

  it('keeps empty sections in Write mode on first keystroke and re-opens saved content in Checklist mode', async () => {
    const mock = createMockDriver();
    const store = new PlannerStore(mock.driver, '2026-12-18');
    await store.init();
    await store.createWorkspace('Pass1234');

    // Weekly Plan starts empty -> Write mode, and stays in Write mode after typing first char
    expect(store.getSectionMode('weekly:2026-W51', '')).toBe('edit');
    store.updateWeeklyPlan('c');
    expect(store.getSectionMode('weekly:2026-W51', 'c')).toBe('edit');
    store.updateWeeklyPlan('complete task a\nlook for b');
    expect(store.getSectionMode('weekly:2026-W51', 'complete task a\nlook for b')).toBe('edit');

    // Daily Plan & EOD also stay in Write mode after typing first char
    store.updateDaySection('2026-12-18', 'rawPlan', 'p');
    expect(store.getSectionMode('plan:2026-12-18', 'p')).toBe('edit');
    store.updateDaySection('2026-12-18', 'rawEod', 'w');
    expect(store.getSectionMode('eod:2026-12-18', 'w')).toBe('edit');

    // Explicit switch works
    store.setSectionMode('weekly:2026-W51', 'checklist');
    expect(store.getSectionMode('weekly:2026-W51', 'complete task a\nlook for b')).toBe('checklist');

    // Saving, locking, and unlocking clears transient mode locks so populated sections open in Checklist mode
    await store.saveNow(false);
    await store.lock();
    await store.unlockFromBuffer('Pass1234');
    expect(store.getSectionMode('weekly:2026-W51', 'complete task a\nlook for b')).toBe('checklist');
    expect(store.getSectionMode('plan:2026-12-18', 'p')).toBe('checklist');
    expect(store.getSectionMode('eod:2026-12-18', 'w')).toBe('checklist');
  });

  it('saves silently in background without emitting Saving/Saved UI churn on success', async () => {
    const mock = createMockDriver();
    const store = new PlannerStore(mock.driver, '2026-12-18');
    await store.init();
    await store.createWorkspace('Pass1234');

    store.updateWeeklyPlan('silent save check');
    let emissions = 0;
    const unsub = store.subscribe(() => {
      emissions++;
    });

    const ok = await store.saveNow(false, true);
    expect(ok).toBe(true);
    expect(emissions).toBe(0);
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().saveState).toBe('saved');

    unsub();
  });

  it('stores daily notes and any-file attachments in encrypted ZIP across lock/unlock and passphrase change', async () => {
    const mock = createMockDriver();
    const store = new PlannerStore(mock.driver, '2026-12-18');
    await store.init();
    await store.createWorkspace('Pass1234');

    // First keystroke stays in Write mode for Notes too
    expect(store.getSectionMode('notes:2026-12-18', '')).toBe('edit');
    store.updateDayNotes('2026-12-18', '#');
    expect(store.getSectionMode('notes:2026-12-18', '#')).toBe('edit');
    store.updateDayNotes('2026-12-18', '## Day Highlight\nReviewed **budget** sheet.');

    const xlsxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5]);
    const att = store.addDayAttachment('2026-12-18', {
      name: 'budget.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: xlsxBytes,
      caption: 'Initial version',
    });
    store.updateDayAttachmentCaption('2026-12-18', att.id, 'Final approved');

    await store.changePassphrase('ReKey#2026');
    await store.lock();
    expect(store.getAttachmentBytes(att.id)).toBeNull();

    await store.unlockFromBuffer('ReKey#2026');
    const restoredDay = store.getState().data?.weeks['2026-W51'].days['2026-12-18'];
    expect(restoredDay?.rawNotes).toBe('## Day Highlight\nReviewed **budget** sheet.');
    expect(restoredDay?.attachments?.[0].caption).toBe('Final approved');
    expect(Array.from(store.getAttachmentBytes(att.id)!)).toEqual(Array.from(xlsxBytes));

    store.removeDayAttachment('2026-12-18', att.id);
    expect(store.getState().data?.weeks['2026-W51'].days['2026-12-18'].attachments).toHaveLength(0);
    expect(store.getAttachmentBytes(att.id)).toBeNull();
  });
});
