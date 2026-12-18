import { parseQuickImport } from '../core/parser';
import type { PlannerStore } from '../state/store';
import { el } from './dom';

const SAMPLE_PLACEHOLDER = `week 51
complete task a
look for b
follow on c

monday
Plan
prj1
discuss with abc employee for procurement status
submit report
bring the item and call xyz - emp2
prj2
things are to be done - emp1
review parts

EOD
work done for unrelated proj3
training on pos`;

export function renderQuickImportModal(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const ta = el('textarea', {
    class: 'notebook-textarea',
    rows: '14',
    placeholder: SAMPLE_PLACEHOLDER,
    'data-testid': 'quick-import-textarea',
  });
  ta.style.minHeight = '260px';

  const preview = el('div', { class: 'hint-text' }, 'Paste raw weekly/daily notes to preview detected week & days.');
  preview.style.marginTop = '8px';

  ta.addEventListener('input', () => {
    const val = ta.value.trim();
    if (!val) {
      preview.textContent = 'Paste raw weekly/daily notes to preview detected week & days.';
      return;
    }
    const parsed = parseQuickImport(val, state.activeWeekKey);
    const dayCount = Object.keys(parsed.days).length;
    const weeklyCount = parsed.rawWeeklyPlan ? parsed.rawWeeklyPlan.split('\n').length : 0;
    preview.textContent = `Detected target ${parsed.targetWeekKey}: ${weeklyCount} weekly goal(s), ${dayCount} day section(s).`;
  });

  const panel = el(
    'div',
    {
      class: 'modal-panel',
      on: { click: (ev) => ev.stopPropagation() },
    },
    el(
      'div',
      { class: 'card-header' },
      el('h2', { class: 'section-title' }, 'Quick Paste Notes'),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          on: { click: () => store.setQuickImportOpen(false) },
        },
        'Close',
      ),
    ),
    el(
      'div',
      { class: 'card-body' },
      el(
        'p',
        { class: 'hint-text' },
        'Paste your free-form weekly & daily text. Lines automatically become start-of-sentence [ ] checkboxes (and [x] in EOD).',
      ),
      ta,
      preview,
      (() => {
        const bar = el(
          'div',
          { class: 'row-gap' },
          el(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary',
              'data-testid': 'quick-import-submit',
              on: {
                click: () => {
                  if (!ta.value.trim()) return;
                  store.applyQuickImport(ta.value);
                },
              },
            },
            'Import into Planner',
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost',
              on: { click: () => store.setQuickImportOpen(false) },
            },
            'Cancel',
          ),
        );
        bar.style.marginTop = '12px';
        return bar;
      })(),
    ),
  );

  return el(
    'div',
    {
      class: 'modal-backdrop',
      on: { click: () => store.setQuickImportOpen(false) },
    },
    panel,
  );
}
