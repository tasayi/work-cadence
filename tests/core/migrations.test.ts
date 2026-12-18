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
    expect(day).toEqual({ rawPlan: '', rawEod: '', rawNotes: '', attachments: [] });
  });

  it('migrates partial legacy payloads safely, preserves notes/attachments, and rejects future versions', () => {
    const migrated = migrateWorkspace({
      weeks: {
        '2026-W51': {
          rawWeeklyPlan: '- [ ] task a',
          days: {
            '2026-12-14': { rawPlan: 'prj1\n- [ ] call' },
            '2026-12-15': {
              rawPlan: '',
              rawEod: '',
              rawNotes: '## Highlight\nGood meeting',
              attachments: [
                {
                  id: 'att-1',
                  name: 'report.xlsx',
                  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  sizeBytes: 2048,
                  caption: 'Q4 sheet',
                  addedAt: '2026-12-15T10:00:00.000Z',
                },
              ],
            },
          },
        },
      },
    });
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.weeks['2026-W51'].days['2026-12-14']).toEqual({
      rawPlan: 'prj1\n- [ ] call',
      rawEod: '',
    });
    expect(migrated.weeks['2026-W51'].days['2026-12-15'].rawNotes).toBe('## Highlight\nGood meeting');
    expect(migrated.weeks['2026-W51'].days['2026-12-15'].attachments).toHaveLength(1);
    expect(migrated.weeks['2026-W51'].days['2026-12-15'].attachments?.[0].name).toBe('report.xlsx');

    expect(() => migrateWorkspace({ schemaVersion: 99 })).toThrow(/Unsupported workspace/);
    expect(() => migrateWorkspace(null)).toThrow(/Corrupted/);
  });
});
