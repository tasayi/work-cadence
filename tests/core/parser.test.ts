import { describe, expect, it } from 'vitest';
import {
  appendHeadingToSection,
  appendTaskToSection,
  detectInlineProject,
  detectProjectHeader,
  extractAssignees,
  formatProjectHeadingLine,
  normalizeSectionMarkdown,
  parseQuickImport,
  parseSection,
  setLineStatus,
  updateLineText,
} from '../../src/core/parser';

describe('parser', () => {
  it('parses weekly plain bullets into start-of-sentence checkboxes', () => {
    const raw = `complete task a\n- look for b\n* [x] follow on c`;
    const parsed = parseSection(raw, { mode: 'weekly', weekKey: '2026-W51' });

    expect(parsed.items).toHaveLength(3);
    expect(parsed.items.map((i) => i.status)).toEqual(['pending', 'pending', 'done']);
    expect(parsed.items.map((i) => i.text)).toEqual([
      'complete task a',
      'look for b',
      'follow on c',
    ]);
    expect(parsed.normalizedMarkdown).toBe(
      '- [ ] complete task a\n- [ ] look for b\n- [x] follow on c',
    );
  });

  it('detects project headers and assignees in daily Plan matching user format', () => {
    const raw = [
      'prj1',
      'discuss with abc employe for procurmenet status',
      'submit report',
      'bring the item and call xyz - emp2',
      'prj2',
      'things are to be done - emp1',
      'review parts',
    ].join('\n');

    const parsed = parseSection(raw, {
      mode: 'plan',
      weekKey: '2026-W51',
      dateKey: '2026-12-14',
    });

    expect(parsed.lines.filter((l) => l.kind === 'project_header').map((l) => l.project)).toEqual([
      'prj1',
      'prj2',
    ]);
    expect(parsed.items).toHaveLength(5);
    expect(parsed.items[0]).toMatchObject({
      project: 'prj1',
      status: 'pending',
      text: 'discuss with abc employe for procurmenet status',
      assignees: [],
    });
    expect(parsed.items[2]).toMatchObject({
      project: 'prj1',
      assignees: ['emp2'],
    });
    expect(parsed.items[3]).toMatchObject({
      project: 'prj2',
      assignees: ['emp1'],
    });
    expect(parsed.normalizedMarkdown).toContain('prj1\n- [ ] discuss with abc');
  });

  it('defaults EOD ad-hoc lines to done and extracts inline project labels', () => {
    const raw = `(check the completed)\nwork done for unrelated proj3\ntraining on pos`;
    const parsed = parseSection(raw, {
      mode: 'eod',
      weekKey: '2026-W51',
      dateKey: '2026-12-14',
    });

    expect(parsed.lines[0].kind).toBe('note');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      status: 'done',
      project: 'proj3',
      isAdHoc: true,
    });
    expect(parsed.items[1]).toMatchObject({
      status: 'done',
      project: 'general',
      isAdHoc: true,
    });
  });

  it('does not treat prose containing "project status" as an inline project', () => {
    expect(detectInlineProject('talk about project status')).toBeNull();
    expect(detectInlineProject('completed item for proj3')).toBe('proj3');
    expect(detectInlineProject('fix bug #backend')).toBe('backend');
    expect(detectProjectHeader('Hiring:')).toBe('hiring');
    expect(detectProjectHeader('## Infra Upgrade')).toBe('infraupgrade');
    expect(detectProjectHeader('work done for unrelated proj3')).toBeNull();
  });

  it('extracts multiple assignees via trailing dash or @mention', () => {
    expect(extractAssignees('review doc - emp1, emp2')).toEqual(['emp1', 'emp2']);
    expect(extractAssignees('sync with @Alex and @emp2')).toEqual(['Alex', 'emp2']);
  });

  it('toggles status and updates text without losing original sentence wording', () => {
    const raw = 'prj1\nsubmit report\nbring the item and call xyz - emp2';
    const done = setLineStatus(raw, 1, 'done', 'plan');
    expect(done).toBe('prj1\n- [x] submit report\nbring the item and call xyz - emp2');

    const carried = setLineStatus(done, 2, 'carried', 'plan');
    expect(carried).toBe('prj1\n- [x] submit report\n- [>] bring the item and call xyz - emp2');

    const edited = updateLineText(carried, 1, 'submit final report', 'plan');
    expect(edited).toBe('prj1\n- [x] submit final report\n- [>] bring the item and call xyz - emp2');
  });

  it('appends carried tasks cleanly under matching project headings', () => {
    const existing = 'prj1\n- [ ] call vendor\nprj2\n- [ ] review parts';
    const updated = appendTaskToSection(existing, 'submit report', {
      mode: 'plan',
      project: 'prj1',
      status: 'pending',
    });
    expect(updated).toBe('prj1\n- [ ] call vendor\n- [ ] submit report\nprj2\n- [ ] review parts');

    const withNewProject = appendTaskToSection(updated, 'check budget', {
      mode: 'plan',
      project: 'prj3',
    });
    expect(withNewProject.endsWith('prj3\n- [ ] check budget')).toBe(true);
  });

  it('parses the full multi-section quick import matching the user example', () => {
    const paste = `week 51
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
(check the completed)
work done for unrelated proj3
training on pos`;

    const result = parseQuickImport(paste, '2026-W50');
    expect(result.detectedWeekNumber).toBe(51);
    expect(result.targetWeekKey).toBe('2026-W51');
    expect(result.rawWeeklyPlan).toBe(
      '- [ ] complete task a\n- [ ] look for b\n- [ ] follow on c',
    );
    expect(result.days['2026-12-14']).toBeDefined();
    expect(result.days['2026-12-14'].rawPlan).toContain('prj1\n- [ ] discuss with abc');
    expect(result.days['2026-12-14'].rawEod).toBe(
      '- [x] work done for unrelated proj3\n- [x] training on pos',
    );
    expect(normalizeSectionMarkdown('- a\n* b', 'weekly')).toBe('- [ ] a\n- [ ] b');
  });

  it('adds project headings cleanly without duplicating and round-trips custom headings', () => {
    expect(formatProjectHeadingLine('prj3')).toBe('prj3');
    expect(formatProjectHeadingLine('Hiring')).toBe('Hiring:');

    const h1 = appendHeadingToSection('', 'prj3');
    expect(h1).toEqual({ rawText: 'prj3', project: 'prj3', added: true });

    const h2 = appendHeadingToSection(h1.rawText, 'Hiring');
    expect(h2).toEqual({ rawText: 'prj3\nHiring:', project: 'hiring', added: true });

    const dup = appendHeadingToSection(h2.rawText, 'hiring');
    expect(dup.added).toBe(false);
    expect(dup.project).toBe('hiring');

    // Task appended under a custom heading on an empty day preserves valid heading syntax
    const customDay = appendTaskToSection('', 'schedule interview', {
      mode: 'plan',
      project: 'hiring',
    });
    expect(customDay).toBe('hiring:\n- [ ] schedule interview');
    const parsed = parseSection(customDay, {
      mode: 'plan',
      weekKey: '2026-W51',
      dateKey: '2026-12-15',
    });
    expect(parsed.lines[0]).toMatchObject({ kind: 'project_header', project: 'hiring' });
    expect(parsed.items[0]).toMatchObject({ project: 'hiring', text: 'schedule interview' });
  });

  it('supports project headings and grouping in weekly mode', () => {
    const raw = 'prj1\ncomplete task a\nHiring:\nfollow on c - emp1';
    const parsed = parseSection(raw, { mode: 'weekly', weekKey: '2026-W51' });
    expect(parsed.lines.filter((l) => l.kind === 'project_header').map((l) => l.project)).toEqual([
      'prj1',
      'hiring',
    ]);
    expect(parsed.items[0]).toMatchObject({ project: 'prj1', text: 'complete task a' });
    expect(parsed.items[1]).toMatchObject({
      project: 'hiring',
      text: 'follow on c - emp1',
      assignees: ['emp1'],
    });

    const appended = appendTaskToSection(raw, 'review offers', {
      mode: 'weekly',
      project: 'hiring',
    });
    expect(appended).toBe(
      'prj1\ncomplete task a\nHiring:\nfollow on c - emp1\n- [ ] review offers',
    );
  });
});
