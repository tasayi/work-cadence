import { describe, expect, it } from 'vitest';
import { PlannerStore, type PersistenceDriver } from '../../src/state/store';
import type { MinimalFileHandle } from '../../src/storage/fileAdapter';

function createMockDriver() {
  let buffer: string | null = null;
  let handle: { handle: MinimalFileHandle; name: string } | null = null;
  const writes: string[] = [];

  const driver: PersistenceDriver = {
    saveBuffer: async (txt) => {
      buffer = txt;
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
});
