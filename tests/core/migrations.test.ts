import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  createEmptyWorkspace,
  ensureDay,
  ensureWeek,
  migrateWorkspace,
} from '../../src/core/migrations';

describe('migrations', () => {
  it('creates valid empty workspace and ensures week/day entries', () => {
    const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
    expect(ws.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const week = ensureWeek(ws, '2026-W51');
    expect(week.rawWeeklyPlan).toBe('');
    const day = ensureDay(ws, '2026-W51', '2026-12-14');
    expect(day).toEqual({ rawPlan: '', rawEod: '' });
  });

  it('migrates partial legacy payloads safely and rejects future versions', () => {
    const migrated = migrateWorkspace({
      weeks: {
        '2026-W51': {
          rawWeeklyPlan: '- [ ] task a',
          days: {
            '2026-12-14': { rawPlan: 'prj1\n- [ ] call' },
          },
        },
      },
    });
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.weeks['2026-W51'].days['2026-12-14']).toEqual({
      rawPlan: 'prj1\n- [ ] call',
      rawEod: '',
    });

    expect(() => migrateWorkspace({ schemaVersion: 99 })).toThrow(/Unsupported workspace/);
    expect(() => migrateWorkspace(null)).toThrow(/Corrupted/);
  });
});
