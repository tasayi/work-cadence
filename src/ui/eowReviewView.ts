import { formatShortDate, getWeekdayName } from '../core/calendar';
import { buildEowReviewSnapshot, type EowCarryEntry } from '../core/rollover';
import type { PlannerStore } from '../state/store';
import { el, icons, projectToneClass } from './dom';

export function renderEowReviewView(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const data = state.data!;
  const weekKey = state.activeWeekKey;
  const snap = buildEowReviewSnapshot(data, weekKey);
  const reviewedAt = data.weeks[weekKey]?.eowReviewedAt;

  const container = el('div', { class: 'main-container' });

  const headerCard = el(
    'section',
    { class: 'card card-accent-eow' },
    el(
      'div',
      { class: 'card-header' },
      el(
        'div',
        { class: 'section-title-row' },
        el('h2', { class: 'card-title' }, `End-of-Week Review · ${weekKey}`),
        reviewedAt ? el('span', { class: 'badge badge-done' }, `Reviewed`) : el('span', { class: 'badge badge-carried' }, 'Pending review'),
      ),
      el(
        'span',
        { class: 'hint-text' },
        `Review completed work and rewrite/select remaining items to carry forward to ${snap.nextWeekKey}.`,
      ),
    ),
  );
  container.appendChild(headerCard);

  // Completed summary
  const totalDone =
    snap.completedWeekly.length + snap.completedPlanned.length + snap.completedAdHoc.length;
  const completedBody = el('div', { class: 'card-body grid-2' });

  const makeDoneList = (title: string, items: typeof snap.completedWeekly) => {
    const box = el('div', { class: 'subsection-box' });
    box.appendChild(el('div', { class: 'subsection-label' }, `${title} (${items.length})`));
    if (items.length === 0) {
      box.appendChild(el('div', { class: 'empty-state' }, 'None yet.'));
    } else {
      const ul = el('div', { class: 'checklist' });
      for (const item of items) {
        const meta = item.dateKey
          ? `${getWeekdayName(item.dateKey).slice(0, 3)} ${formatShortDate(item.dateKey)}`
          : 'Weekly';
        ul.appendChild(
          el(
            'div',
            { class: 'task-row done' },
            el('span', { class: 'task-check-btn done' }, '✓'),
            el(
              'div',
              { class: 'task-text-wrap' },
              el('span', { class: 'task-text' }, item.text),
              el('span', { class: 'chip' }, meta),
              item.project && item.project !== 'weekly' && item.project !== 'general'
                ? el('span', { class: `chip ${projectToneClass(item.project)}` }, item.project)
                : null,
            ),
          ),
        );
      }
      box.appendChild(ul);
    }
    return box;
  };

  completedBody.appendChild(
    makeDoneList('Completed Weekly & Planned', [...snap.completedWeekly, ...snap.completedPlanned]),
  );
  completedBody.appendChild(makeDoneList('Completed Unplanned / EOD', snap.completedAdHoc));

  container.appendChild(
    el(
      'section',
      { class: 'card card-accent-done' },
      el('div', { class: 'card-header' }, el('h3', { class: 'card-title-sm' }, `Completed This Week (${totalDone})`)),
      completedBody,
    ),
  );

  // Remaining & rewrite queue
  const remainingAll = [...snap.remainingWeekly, ...snap.remainingDaily];
  const draftStates = remainingAll.map((item) => ({
    checked: true,
    source: item.source,
    dateKey: item.dateKey,
    lineIndex: item.lineIndex,
    text: item.text,
    project: item.project,
    target: (item.source === 'weekly' ? 'next_weekly' : 'next_monday') as
      | 'next_weekly'
      | 'next_monday',
  }));

  const queueBody = el('div', { class: 'card-body' });

  if (remainingAll.length === 0) {
    queueBody.appendChild(
      el('div', { class: 'empty-state' }, 'All weekly and daily items are resolved. Nice work!'),
    );
  } else {
    for (const draft of draftStates) {
      const cb = el('input', {
        type: 'checkbox',
        checked: true,
        'aria-label': `Carry forward ${draft.text}`,
        on: {
          change: (ev) => {
            draft.checked = (ev.target as HTMLInputElement).checked;
          },
        },
      });
      const textInput = el('input', {
        type: 'text',
        class: 'input',
        value: draft.text,
        'aria-label': 'Rewrite item text before carry forward',
        on: {
          input: (ev) => {
            draft.text = (ev.target as HTMLInputElement).value;
          },
        },
      });
      const targetSelect = el(
        'select',
        {
          class: 'select inline',
          on: {
            change: (ev) => {
              draft.target = (ev.target as HTMLSelectElement).value as
                | 'next_weekly'
                | 'next_monday';
            },
          },
        },
        el('option', { value: 'next_weekly', selected: draft.target === 'next_weekly' }, `${snap.nextWeekKey} Weekly Plan`),
        el('option', { value: 'next_monday', selected: draft.target === 'next_monday' }, `${snap.nextWeekKey} Monday Plan`),
      );

      queueBody.appendChild(
        el(
          'div',
          { class: 'eow-edit-row' },
          cb,
          textInput,
          targetSelect,
        ),
      );
    }
  }

  const actionsBar = el(
    'div',
    { class: 'row-gap' },
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        'data-testid': 'eow-apply-btn',
        on: {
          click: () => {
            const entries: EowCarryEntry[] = draftStates
              .filter((d) => d.checked && d.text.trim())
              .map((d) => ({
                source: d.source,
                dateKey: d.dateKey,
                lineIndex: d.lineIndex,
                text: d.text.trim(),
                project: d.project,
                target: d.target,
              }));
            store.applyEowCarry(entries);
          },
        },
      },
      icons.arrowRight(),
      remainingAll.length > 0
        ? `Carry Selected to ${snap.nextWeekKey} & Complete EOW`
        : 'Mark EOW Review Complete',
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'btn',
        on: { click: () => store.setWeek(snap.nextWeekKey) },
      },
      `Open ${snap.nextWeekKey}`,
    ),
  );
  actionsBar.style.marginTop = '12px';
  queueBody.appendChild(actionsBar);

  container.appendChild(
    el(
      'section',
      { class: 'card card-accent-carry' },
      el(
        'div',
        { class: 'card-header' },
        el('h3', { class: 'card-title-sm' }, `Remaining / Rewrite for Carry Forward (${remainingAll.length})`),
      ),
      queueBody,
    ),
  );

  return container;
}
