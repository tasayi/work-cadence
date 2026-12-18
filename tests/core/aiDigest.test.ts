import { describe, expect, it } from 'vitest';
import { buildAiDigestJson, buildAiDigestMarkdown } from '../../src/core/aiDigest';
import { createEmptyWorkspace, ensureDay, ensureWeek } from '../../src/core/migrations';

describe('aiDigest', () => {
  it('builds filtered Markdown and JSON digests cleanly', () => {
    const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
    const w = ensureWeek(ws, '2026-W51');
    w.rawWeeklyPlan = '- [ ] complete task a #prj1\n- [x] follow on c';
    const mon = ensureDay(ws, '2026-W51', '2026-12-14');
    mon.rawPlan = 'prj1\n- [x] call vendor\nprj2\n- [ ] review parts';
    mon.rawEod = '- [x] work done for unrelated proj3';

    const md = buildAiDigestMarkdown(ws, { weekKeys: ['2026-W51'] });
    expect(md).toContain('# workPlanntrack — AI Analysis Request');
    expect(md).toContain('## Top-Level Weekly Plan');
    expect(md).toContain('[prj1] call vendor');
    expect(md).toContain('[proj3] work done for unrelated proj3');
    expect(md).toContain('## 2026-W51 Analytics Summary');

    const filteredJson = buildAiDigestJson(ws, { weekKeys: ['2026-W51'], projectFilter: 'prj1' });
    expect(filteredJson.projectFilter).toBe('prj1');
    expect(filteredJson.weeks[0].weeklyPlan).toHaveLength(1);
    expect(filteredJson.weeks[0].days['2026-12-14'].plan).toHaveLength(1);
    expect(filteredJson.weeks[0].days['2026-12-14'].eod).toHaveLength(0);
  });
});
