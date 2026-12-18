import { parseWeekKey } from '../core/calendar';
import { appendTaskToSection, normalizeSectionMarkdown, parseSection } from '../core/parser';
import type { PlannerStore } from '../state/store';
import { copyToClipboard, el, icons } from './dom';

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

  const header = el(
    'div',
    { class: 'card-header' },
    el(
      'div',
      { class: 'section-title-row' },
      el('h2', { class: 'section-title' }, `Top-Level Weekly Plan · Week ${weekNumber}`),
      parsed.items.length > 0
        ? el('span', { class: `badge${pct === 100 ? ' badge-done' : ' badge-accent'}` }, `${done}/${active} · ${pct}%`)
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
      placeholder: 'Write weekly goals freely, one per line:\ncomplete task a\nlook for b\nfollow on c',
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
    body.appendChild(
      el(
        'div',
        { class: 'row-gap', 'data-hint': 'weekly-edit-hint' } as never,
        el(
          'span',
          { class: 'hint-text' },
          'Tip: Switch to "Checklist" to automatically turn each line into a start-of-sentence [ ] checkbox.',
        ),
        raw.trim()
          ? el(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-primary',
                on: { click: () => store.setSectionMode(sectionId, 'checklist') },
              },
              'Generate Checkboxes',
            )
          : null,
      ),
    );
    const hintRow = body.lastElementChild as HTMLElement | null;
    if (hintRow) {
      hintRow.style.marginTop = '8px';
      hintRow.style.justifyContent = 'space-between';
    }
  } else {
    const list = el('div', { class: 'checklist', 'data-testid': 'weekly-checklist' });
    if (parsed.items.length === 0) {
      list.appendChild(el('div', { class: 'empty-state' }, 'No weekly goals yet. Add one below or switch to Write mode.'));
    } else {
      for (const line of parsed.lines) {
        if (line.kind === 'blank') continue;
        if (line.kind === 'note') {
          list.appendChild(el('div', { class: 'note-line' }, line.text));
          continue;
        }
        const status = line.status ?? 'pending';
        const row = el(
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
            status === 'carried' ? el('span', { class: 'badge badge-carried' }, 'carried forward') : null,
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
        );
        list.appendChild(row);
      }
    }
    body.appendChild(list);

    const addInput = el('input', {
      type: 'text',
      class: 'input',
      placeholder: 'Add weekly goal and press Enter...',
      'data-testid': 'weekly-add-input',
    });
    const addForm = el(
      'form',
      {
        class: 'quick-add-row',
        on: {
          submit: (ev) => {
            ev.preventDefault();
            const val = addInput.value.trim();
            if (!val) return;
            store.updateWeeklyPlan(appendTaskToSection(raw, val, { mode: 'weekly' }));
            addInput.value = '';
          },
        },
      },
      addInput,
      el('button', { type: 'submit', class: 'btn btn-sm' }, '+ Add'),
    );
    body.appendChild(addForm);
  }

  return el('section', { class: 'card weekly-card' }, header, body);
}
