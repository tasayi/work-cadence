import { formatShortDate, getTodayDateKey, getWeekdayName } from '../core/calendar';
import {
  appendHeadingToSection,
  appendTaskToSection,
  normalizeSectionMarkdown,
  parseSection,
} from '../core/parser';
import type { PlannerStore } from '../state/store';
import { copyToClipboard, el, icons, projectToneClass } from './dom';

export function renderDayAccordion(store: PlannerStore, dateKey: string): HTMLElement {
  const state = store.getState();
  const weekKey = state.activeWeekKey;
  const dayRec = state.data?.weeks[weekKey]?.days[dateKey] ?? { rawPlan: '', rawEod: '' };
  const expanded = state.expandedDays.has(dateKey);
  const isToday = dateKey === getTodayDateKey();

  const planParsed = parseSection(dayRec.rawPlan, { mode: 'plan', weekKey, dateKey });
  const eodParsed = parseSection(dayRec.rawEod, { mode: 'eod', weekKey, dateKey });

  const plannedTotal = planParsed.items.length;
  const dropped = planParsed.items.filter((i) => i.status === 'dropped').length;
  const done = planParsed.items.filter((i) => i.status === 'done').length;
  const pending = planParsed.items.filter((i) => i.status === 'pending').length;
  const active = plannedTotal - dropped;
  const pct = active > 0 ? Math.round((done / active) * 100) : 0;
  const adHocDone = eodParsed.items.filter((i) => i.status === 'done').length;

  const progressFill = el('div', { class: 'mini-progress-fill' });
  progressFill.style.width = `${pct}%`;

  const headerBtn = el(
    'button',
    {
      type: 'button',
      class: 'day-header',
      'aria-expanded': String(expanded),
      'data-testid': `day-toggle-${dateKey}`,
      on: { click: () => store.toggleDayExpanded(dateKey) },
    },
    el(
      'div',
      { class: 'day-header-left' },
      el('span', { class: 'day-chevron' }, icons.chevronRight()),
      el('span', { class: 'day-name' }, getWeekdayName(dateKey)),
      el('span', { class: 'day-date' }, formatShortDate(dateKey)),
      isToday ? el('span', { class: 'badge badge-accent' }, 'Today') : null,
    ),
    el(
      'div',
      { class: 'day-header-right' },
      active > 0
        ? el('div', { class: 'mini-progress', title: `${pct}% complete` }, progressFill)
        : null,
      el(
        'span',
        { class: `badge${active > 0 && pct === 100 ? ' badge-done' : ''}` },
        active > 0 ? `Plan ${done}/${active} · ${pct}%` : 'No plan',
      ),
      adHocDone > 0
        ? el('span', { class: 'badge badge-done' }, `EOD +${adHocDone}`)
        : null,
    ),
  );

  const card = el(
    'article',
    {
      class: `day-card${expanded ? ' expanded' : ''}${isToday ? ' today' : ''}`,
      'data-testid': `day-card-${dateKey}`,
    },
    headerBtn,
  );

  if (!expanded) return card;

  // --- PLAN SUBSECTION ---
  const planSectionId = `plan:${dateKey}`;
  const planMode = store.getSectionMode(planSectionId, dayRec.rawPlan);

  const planHeader = el(
    'div',
    { class: 'subsection-header' },
    el('div', { class: 'subsection-label' }, 'Plan'),
    el(
      'div',
      { class: 'row-gap' },
      pending > 0
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              title: 'Carry all pending planned items to next workday',
              'data-testid': `carry-all-${dateKey}`,
              on: { click: () => store.carryAllPendingForDay(dateKey) },
            },
            icons.arrowRight(),
            `Carry ${pending} Pending`,
          )
        : null,
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          on: {
            click: async () => {
              const md = normalizeSectionMarkdown(dayRec.rawPlan, 'plan');
              const ok = await copyToClipboard(`### ${getWeekdayName(dateKey)} Plan\n${md}`);
              store.showToast(ok ? 'Day plan copied' : 'Copy failed', ok ? 'success' : 'error');
            },
          },
        },
        icons.copy(),
        'MD',
      ),
      el(
        'div',
        { class: 'segmented' },
        el(
          'button',
          {
            type: 'button',
            class: planMode === 'edit' ? 'active' : '',
            on: { click: () => store.setSectionMode(planSectionId, 'edit') },
          },
          'Write',
        ),
        el(
          'button',
          {
            type: 'button',
            class: planMode === 'checklist' ? 'active' : '',
            on: { click: () => store.setSectionMode(planSectionId, 'checklist') },
          },
          'Checklist',
        ),
      ),
    ),
  );

  const planBox = el('div', { class: 'subsection-box plan-box' }, planHeader);

  if (planMode === 'edit') {
    planBox.appendChild(
      el('textarea', {
        class: 'notebook-textarea',
        placeholder:
          'prj1\ndiscuss with abc employee for procurement status\nsubmit report\nbring the item and call xyz - emp2\nprj2\nthings are to be done - emp1\nreview parts',
        value: dayRec.rawPlan,
        'data-focus-key': planSectionId,
        on: {
          input: (ev) => {
            store.updateDaySection(dateKey, 'rawPlan', (ev.target as HTMLTextAreaElement).value);
          },
        },
      }),
    );
    const hintRow = el(
      'div',
      { class: 'row-gap' },
      el(
        'span',
        { class: 'hint-text' },
        'Use standalone labels like prj1 / prj2 (or "Hiring:") for project headings and "- emp1" for assignees.',
      ),
      dayRec.rawPlan.trim()
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-primary',
              'data-testid': `plan-generate-checkboxes-${dateKey}`,
              on: { click: () => store.setSectionMode(planSectionId, 'checklist') },
            },
            'Generate Checkboxes',
          )
        : null,
    );
    hintRow.style.marginTop = '8px';
    hintRow.style.justifyContent = 'space-between';
    planBox.appendChild(hintRow);
  } else {
    const list = el('div', { class: 'checklist', 'data-testid': `plan-checklist-${dateKey}` });
    const hasVisibleLines = planParsed.lines.some((l) => l.kind !== 'blank');
    if (!hasVisibleLines) {
      list.appendChild(el('div', { class: 'empty-state' }, 'Nothing planned yet. Add a project heading or task below.'));
    } else {
      for (const line of planParsed.lines) {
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
                'aria-label': `Toggle ${line.text}`,
                on: {
                  click: () =>
                    store.setDayItemStatus(
                      dateKey,
                      'rawPlan',
                      line.lineIndex,
                      status === 'done' ? 'pending' : 'done',
                    ),
                },
              },
              status === 'done' ? '✓' : status === 'carried' ? '→' : status === 'dropped' ? '–' : '',
            ),
            el(
              'div',
              { class: 'task-text-wrap' },
              el('span', { class: 'task-text' }, line.text),
              ...(line.assignees ?? []).map((a) => el('span', { class: 'chip chip-assignee' }, a)),
              status === 'carried' ? el('span', { class: 'badge badge-carried' }, 'carried') : null,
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
                      title: 'Carry forward to next workday',
                      on: { click: () => store.carryDailyItem(dateKey, line.lineIndex) },
                    },
                    icons.arrowRight(),
                    'Carry',
                  )
                : null,
              status !== 'dropped'
                ? el(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-sm btn-ghost',
                      on: {
                        click: () => store.setDayItemStatus(dateKey, 'rawPlan', line.lineIndex, 'dropped'),
                      },
                    },
                    'Drop',
                  )
                : el(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-sm btn-ghost',
                      on: {
                        click: () => store.setDayItemStatus(dateKey, 'rawPlan', line.lineIndex, 'pending'),
                      },
                    },
                    'Restore',
                  ),
            ),
          ),
        );
      }
    }
    planBox.appendChild(list);

    // Gather project headings from today and other days in the active week
    const projectOptions = new Map<string, string>();
    for (const line of planParsed.lines) {
      if (line.kind === 'project_header' && line.project) {
        projectOptions.set(line.project, line.text.replace(/:+$/, ''));
      }
    }
    const weekDays = state.data?.weeks[weekKey]?.days ?? {};
    for (const [otherDk, otherRec] of Object.entries(weekDays)) {
      if (otherDk === dateKey || !otherRec.rawPlan.trim()) continue;
      const otherParsed = parseSection(otherRec.rawPlan, {
        mode: 'plan',
        weekKey,
        dateKey: otherDk,
      });
      for (const line of otherParsed.lines) {
        if (line.kind === 'project_header' && line.project && !projectOptions.has(line.project)) {
          projectOptions.set(line.project, line.text.replace(/:+$/, ''));
        }
      }
    }

    const activeProject = store.getSelectedPlanProject(dateKey);
    const selectedValue =
      activeProject === 'general' || projectOptions.has(activeProject) ? activeProject : 'general';

    const projectSelect = el(
      'select',
      {
        class: 'select inline',
        'aria-label': 'Project heading for new task',
        'data-testid': `plan-project-select-${dateKey}`,
        on: {
          change: (ev) => {
            store.setSelectedPlanProject(dateKey, (ev.target as HTMLSelectElement).value);
          },
        },
      },
      el('option', { value: 'general', selected: selectedValue === 'general' }, 'General'),
      ...Array.from(projectOptions.entries()).map(([key, label]) =>
        el('option', { value: key, selected: selectedValue === key }, label),
      ),
    );

    const addInput = el('input', {
      type: 'text',
      class: 'input',
      placeholder: 'Add planned task (or prefix prj1: task)...',
      'data-testid': `plan-add-input-${dateKey}`,
    });
    planBox.appendChild(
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
              const nextRaw = appendTaskToSection(dayRec.rawPlan, taskText, {
                mode: 'plan',
                project: targetProj === 'general' ? undefined : targetProj,
              });
              store.updateDaySection(dateKey, 'rawPlan', nextRaw);
              if (match) {
                store.setSelectedPlanProject(dateKey, match[1].toLowerCase());
              }
              addInput.value = '';
            },
          },
        },
        projectSelect,
        addInput,
        el(
          'button',
          { type: 'submit', class: 'btn btn-sm', 'data-testid': `plan-add-btn-${dateKey}` },
          '+ Add',
        ),
      ),
    );

    const headingInput = el('input', {
      type: 'text',
      class: 'input heading-input',
      placeholder: 'New project / heading (e.g. prj3, Hiring)...',
      'data-testid': `plan-heading-input-${dateKey}`,
    });
    planBox.appendChild(
      el(
        'form',
        {
          class: 'quick-add-row heading-add-row',
          on: {
            submit: (ev) => {
              ev.preventDefault();
              const val = headingInput.value.trim();
              if (!val) return;
              const res = appendHeadingToSection(dayRec.rawPlan, val);
              if (!res.project) return;
              if (res.added) {
                store.updateDaySection(dateKey, 'rawPlan', res.rawText);
              }
              store.setSelectedPlanProject(dateKey, res.project);
              headingInput.value = '';
              store.showToast(
                res.added ? `Added heading "${res.project}"` : `Selected existing heading "${res.project}"`,
                res.added ? 'success' : 'info',
              );
            },
          },
        },
        headingInput,
        el(
          'button',
          {
            type: 'submit',
            class: 'btn btn-sm btn-ghost',
            'data-testid': `plan-heading-btn-${dateKey}`,
          },
          '+ Heading',
        ),
      ),
    );
  }

  // --- EOD SUBSECTION ---
  const eodSectionId = `eod:${dateKey}`;
  const eodMode = store.getSectionMode(eodSectionId, dayRec.rawEod);

  const eodHeader = el(
    'div',
    { class: 'subsection-header' },
    el(
      'div',
      { class: 'subsection-label' },
      'EOD',
      el('span', { class: 'hint-text' }, '(Unplanned / Ad-hoc Work Done)'),
    ),
    el(
      'div',
      { class: 'segmented' },
      el(
        'button',
        {
          type: 'button',
          class: eodMode === 'edit' ? 'active' : '',
          on: { click: () => store.setSectionMode(eodSectionId, 'edit') },
        },
        'Write',
      ),
      el(
        'button',
        {
          type: 'button',
          class: eodMode === 'checklist' ? 'active' : '',
          on: { click: () => store.setSectionMode(eodSectionId, 'checklist') },
        },
        'Checklist',
      ),
    ),
  );

  const eodBox = el('div', { class: 'subsection-box eod' }, eodHeader);

  if (eodMode === 'edit') {
    eodBox.appendChild(
      el('textarea', {
        class: 'notebook-textarea compact',
        placeholder: 'work done for unrelated proj3\ntraining on pos',
        value: dayRec.rawEod,
        'data-focus-key': eodSectionId,
        on: {
          input: (ev) => {
            store.updateDaySection(dateKey, 'rawEod', (ev.target as HTMLTextAreaElement).value);
          },
        },
      }),
    );
  } else {
    const list = el('div', { class: 'checklist' });
    if (eodParsed.items.length === 0) {
      list.appendChild(el('div', { class: 'empty-state' }, 'No extra EOD items logged.'));
    } else {
      for (const line of eodParsed.lines) {
        if (line.kind === 'blank') continue;
        if (line.kind === 'note') {
          list.appendChild(el('div', { class: 'note-line' }, line.text));
          continue;
        }
        const status = line.status ?? 'done';
        list.appendChild(
          el(
            'div',
            { class: `task-row ${status}` },
            el(
              'button',
              {
                type: 'button',
                class: `task-check-btn ${status}`,
                'aria-label': `Toggle ${line.text}`,
                on: {
                  click: () =>
                    store.setDayItemStatus(
                      dateKey,
                      'rawEod',
                      line.lineIndex,
                      status === 'done' ? 'pending' : 'done',
                    ),
                },
              },
              status === 'done' ? '✓' : '',
            ),
            el(
              'div',
              { class: 'task-text-wrap' },
              el('span', { class: 'task-text' }, line.text),
              line.project && line.project !== 'general'
                ? el('span', { class: `chip ${projectToneClass(line.project)}` }, line.project)
                : null,
            ),
          ),
        );
      }
    }
    eodBox.appendChild(list);

    const addEodInput = el('input', {
      type: 'text',
      class: 'input',
      placeholder: 'Log unplanned completed work...',
    });
    eodBox.appendChild(
      el(
        'form',
        {
          class: 'quick-add-row',
          on: {
            submit: (ev) => {
              ev.preventDefault();
              const val = addEodInput.value.trim();
              if (!val) return;
              store.updateDaySection(
                dateKey,
                'rawEod',
                appendTaskToSection(dayRec.rawEod, val, { mode: 'eod', status: 'done' }),
              );
              addEodInput.value = '';
            },
          },
        },
        addEodInput,
        el('button', { type: 'submit', class: 'btn btn-sm' }, '+ Log'),
      ),
    );
  }

  const body = el('div', { class: 'day-body' }, planBox, eodBox);
  card.appendChild(body);
  return card;
}
