import { parseWeekKey } from '../core/calendar';
import {
  appendHeadingToSection,
  appendTaskToSection,
  normalizeSectionMarkdown,
  parseSection,
} from '../core/parser';
import type { PlannerStore } from '../state/store';
import { copyToClipboard, el, icons, projectToneClass } from './dom';

export function renderWeeklyPlanCard(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const weekKey = state.activeWeekKey;
  const { weekNumber } = parseWeekKey(weekKey);
  const raw = state.data?.weeks[weekKey]?.rawWeeklyPlan ?? '';
  const sectionId = `weekly:${weekKey}`;
  const mode = store.getSectionMode(sectionId, raw);
  const parsed = parseSection(raw, { mode: 'weekly', weekKey });

  const done = parsed.items.filter((i) => i.status === 'done').length;
  const dropped = parsed.items.filter((i) => i.status === 'dropped').length;
  const active = parsed.items.length - dropped;
  const pct = active > 0 ? Math.round((done / active) * 100) : 0;

  const progressFill = el('div', { class: 'mini-progress-fill weekly-fill' });
  progressFill.style.width = `${pct}%`;

  const header = el(
    'div',
    { class: 'card-header weekly-header' },
    el(
      'div',
      { class: 'section-title-row' },
      el('h2', { class: 'card-title' }, `Week ${weekNumber} · Top-Level Plan`),
      parsed.items.length > 0
        ? el(
            'div',
            { class: 'row-gap' },
            el('div', { class: 'mini-progress', title: `${pct}% complete` }, progressFill),
            el(
              'span',
              { class: `badge${pct === 100 ? ' badge-done' : ' badge-indigo'}` },
              `${done}/${active} · ${pct}%`,
            ),
          )
        : null,
    ),
    el(
      'div',
      { class: 'row-gap' },
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          title: 'Copy normalized Markdown checklist',
          on: {
            click: async () => {
              const md = normalizeSectionMarkdown(raw, 'weekly');
              const ok = await copyToClipboard(`# Week ${weekNumber}\n${md}`);
              store.showToast(ok ? 'Weekly Markdown copied' : 'Copy failed', ok ? 'success' : 'error');
            },
          },
        },
        icons.copy(),
        'Copy MD',
      ),
      el(
        'div',
        { class: 'segmented' },
        el(
          'button',
          {
            type: 'button',
            class: mode === 'edit' ? 'active' : '',
            'data-testid': 'weekly-mode-edit',
            on: { click: () => store.setSectionMode(sectionId, 'edit') },
          },
          'Write',
        ),
        el(
          'button',
          {
            type: 'button',
            class: mode === 'checklist' ? 'active' : '',
            'data-testid': 'weekly-mode-checklist',
            on: { click: () => store.setSectionMode(sectionId, 'checklist') },
          },
          'Checklist',
        ),
      ),
    ),
  );

  const body = el('div', { class: 'card-body' });

  if (mode === 'edit') {
    const ta = el('textarea', {
      class: 'notebook-textarea',
      placeholder:
        'prj1\ncomplete task a\nlook for b - emp1\nHiring:\nfollow on c',
      value: raw,
      'data-focus-key': sectionId,
      'data-testid': 'weekly-textarea',
      on: {
        input: (ev) => {
          store.updateWeeklyPlan((ev.target as HTMLTextAreaElement).value);
        },
      },
    });
    body.appendChild(ta);

    const hintRow = el(
      'div',
      { class: 'row-gap', 'data-hint': 'weekly-edit-hint' } as never,
      el(
        'span',
        { class: 'hint-text' },
        'Use standalone labels like prj1 / prj2 (or "Hiring:") for project headings and "- emp1" for assignees.',
      ),
      raw.trim()
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-primary',
              'data-testid': 'weekly-generate-checkboxes',
              on: { click: () => store.setSectionMode(sectionId, 'checklist') },
            },
            'Generate Checkboxes',
          )
        : null,
    );
    hintRow.style.marginTop = '8px';
    hintRow.style.justifyContent = 'space-between';
    body.appendChild(hintRow);
  } else {
    const list = el('div', { class: 'checklist', 'data-testid': 'weekly-checklist' });
    const hasVisibleLines = parsed.lines.some((l) => l.kind !== 'blank');
    if (!hasVisibleLines) {
      list.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          'No weekly goals yet. Add a project heading or task below, or switch to Write mode.',
        ),
      );
    } else {
      for (const line of parsed.lines) {
        if (line.kind === 'blank') continue;
        if (line.kind === 'project_header') {
          list.appendChild(
            el(
              'div',
              { class: `project-heading ${projectToneClass(line.project ?? '')}` },
              line.text,
            ),
          );
          continue;
        }
        if (line.kind === 'note') {
          list.appendChild(el('div', { class: 'note-line' }, line.text));
          continue;
        }
        const status = line.status ?? 'pending';
        list.appendChild(
          el(
            'div',
            { class: `task-row ${status}` },
            el(
              'button',
              {
                type: 'button',
                class: `task-check-btn ${status}`,
                title: status === 'done' ? 'Mark pending' : 'Mark completed',
                'aria-label': `Toggle ${line.text}`,
                on: {
                  click: () =>
                    store.setWeeklyItemStatus(line.lineIndex, status === 'done' ? 'pending' : 'done'),
                },
              },
              status === 'done' ? '✓' : status === 'carried' ? '→' : status === 'dropped' ? '–' : '',
            ),
            el(
              'div',
              { class: 'task-text-wrap' },
              el('span', { class: 'task-text' }, line.text),
              ...(line.assignees ?? []).map((a) => el('span', { class: 'chip chip-assignee' }, a)),
              status === 'carried'
                ? el('span', { class: 'badge badge-carried' }, 'carried forward')
                : null,
            ),
            el(
              'div',
              { class: 'task-actions' },
              status === 'pending'
                ? el(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-sm btn-ghost',
                      title: 'Carry forward to next week',
                      on: { click: () => store.carryWeeklyItem(line.lineIndex) },
                    },
                    icons.arrowRight(),
                    'Next Wk',
                  )
                : null,
              status !== 'dropped'
                ? el(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-sm btn-ghost',
                      title: 'Drop item',
                      on: { click: () => store.setWeeklyItemStatus(line.lineIndex, 'dropped') },
                    },
                    'Drop',
                  )
                : el(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-sm btn-ghost',
                      title: 'Restore item',
                      on: { click: () => store.setWeeklyItemStatus(line.lineIndex, 'pending') },
                    },
                    'Restore',
                  ),
            ),
          ),
        );
      }
    }
    body.appendChild(list);

    // Gather project headings from weekly plan and days within this week
    const projectOptions = new Map<string, string>();
    for (const line of parsed.lines) {
      if (line.kind === 'project_header' && line.project) {
        projectOptions.set(line.project, line.text.replace(/:+$/, ''));
      }
    }
    const weekDays = state.data?.weeks[weekKey]?.days ?? {};
    for (const [dk, dRec] of Object.entries(weekDays)) {
      if (!dRec.rawPlan.trim()) continue;
      const dParsed = parseSection(dRec.rawPlan, { mode: 'plan', weekKey, dateKey: dk });
      for (const line of dParsed.lines) {
        if (line.kind === 'project_header' && line.project && !projectOptions.has(line.project)) {
          projectOptions.set(line.project, line.text.replace(/:+$/, ''));
        }
      }
    }

    const activeProject = store.getSelectedWeeklyProject();
    const selectedValue =
      activeProject === 'weekly' || projectOptions.has(activeProject) ? activeProject : 'weekly';

    const projectSelect = el(
      'select',
      {
        class: 'select inline',
        'aria-label': 'Project heading for new weekly goal',
        'data-testid': 'weekly-project-select',
        on: {
          change: (ev) => {
            store.setSelectedWeeklyProject((ev.target as HTMLSelectElement).value);
          },
        },
      },
      el('option', { value: 'weekly', selected: selectedValue === 'weekly' }, 'Weekly'),
      ...Array.from(projectOptions.entries()).map(([key, label]) =>
        el('option', { value: key, selected: selectedValue === key }, label),
      ),
    );

    const addInput = el('input', {
      type: 'text',
      class: 'input',
      placeholder: 'Add weekly goal (or prefix prj1: goal)...',
      'data-testid': 'weekly-add-input',
    });
    body.appendChild(
      el(
        'form',
        {
          class: 'quick-add-row plan-task-add-row',
          on: {
            submit: (ev) => {
              ev.preventDefault();
              const val = addInput.value.trim();
              if (!val) return;
              const match = /^([a-zA-Z][a-zA-Z0-9_-]{1,20}):\s+(.+)$/.exec(val);
              const targetProj = match ? match[1] : projectSelect.value;
              const taskText = match ? match[2] : val;
              const nextRaw = appendTaskToSection(raw, taskText, {
                mode: 'weekly',
                project: targetProj === 'weekly' ? undefined : targetProj,
              });
              store.updateWeeklyPlan(nextRaw);
              if (match) {
                store.setSelectedWeeklyProject(match[1].toLowerCase());
              }
              addInput.value = '';
            },
          },
        },
        projectSelect,
        addInput,
        el('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, '+ Add'),
      ),
    );

    const headingInput = el('input', {
      type: 'text',
      class: 'input heading-input',
      placeholder: 'New project / heading (e.g. prj3, Hiring)...',
      'data-testid': 'weekly-heading-input',
    });
    body.appendChild(
      el(
        'form',
        {
          class: 'quick-add-row heading-add-row',
          on: {
            submit: (ev) => {
              ev.preventDefault();
              const val = headingInput.value.trim();
              if (!val) return;
              const res = appendHeadingToSection(raw, val);
              if (!res.project) return;
              if (res.added) {
                store.updateWeeklyPlan(res.rawText);
              }
              store.setSelectedWeeklyProject(res.project);
              headingInput.value = '';
              store.showToast(
                res.added ? `Added weekly heading "${res.project}"` : `Selected existing heading "${res.project}"`,
                res.added ? 'success' : 'info',
              );
            },
          },
        },
        headingInput,
        el(
          'button',
          { type: 'submit', class: 'btn btn-sm btn-ghost', 'data-testid': 'weekly-heading-btn' },
          '+ Heading',
        ),
      ),
    );
  }

  return el('section', { class: 'card weekly-card' }, header, body);
}
