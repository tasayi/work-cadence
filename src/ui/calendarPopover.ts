import {
  getMonthCalendarWeeks,
  getMonthName,
  getTodayDateKey,
  getWeekDates,
  parseDateKey,
} from '../core/calendar';
import type { PlannerStore } from '../state/store';
import { el, icons } from './dom';

export function renderCalendarPopover(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const activeDates = getWeekDates(state.activeWeekKey, true);
  const initial = parseDateKey(activeDates[3]); // Thursday keeps month aligned with ISO week
  let viewYear = initial.year;
  let viewMonth = initial.month;

  const weekKeysWithData = new Set<string>();
  const dateKeysWithData = new Set<string>();
  if (state.data) {
    for (const [wk, w] of Object.entries(state.data.weeks)) {
      if (w.rawWeeklyPlan.trim()) weekKeysWithData.add(wk);
      for (const [dk, d] of Object.entries(w.days)) {
        if (d.rawPlan.trim() || d.rawEod.trim()) {
          weekKeysWithData.add(wk);
          dateKeysWithData.add(dk);
        }
      }
    }
  }

  const popover = el('div', {
    class: 'calendar-popover',
    'data-testid': 'calendar-popover',
    on: {
      click: (ev) => ev.stopPropagation(),
    },
  });

  const paint = () => {
    popover.innerHTML = '';
    const prevBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-icon btn-sm',
        'aria-label': 'Previous month',
        on: {
          click: () => {
            viewMonth--;
            if (viewMonth < 1) {
              viewMonth = 12;
              viewYear--;
            }
            paint();
          },
        },
      },
      icons.chevronLeft(),
    );

    const nextBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-icon btn-sm',
        'aria-label': 'Next month',
        on: {
          click: () => {
            viewMonth++;
            if (viewMonth > 12) {
              viewMonth = 1;
              viewYear++;
            }
            paint();
          },
        },
      },
      icons.chevronRight(),
    );

    popover.appendChild(
      el(
        'div',
        { class: 'cal-header' },
        prevBtn,
        el('div', { class: 'cal-title' }, `${getMonthName(viewMonth)} ${viewYear}`),
        nextBtn,
      ),
    );

    const grid = el('div', { class: 'cal-grid' });
    for (const h of ['Wk', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']) {
      grid.appendChild(el('div', { class: 'cal-head' }, h));
    }

    const rows = getMonthCalendarWeeks(
      viewYear,
      viewMonth,
      weekKeysWithData,
      dateKeysWithData,
      getTodayDateKey(),
    );

    for (const row of rows) {
      const isActiveWeek = row.weekKey === state.activeWeekKey;
      grid.appendChild(
        el(
          'button',
          {
            type: 'button',
            class: `cal-wk-btn${isActiveWeek ? ' active' : ''}`,
            title: `Jump to ${row.weekKey}`,
            on: { click: () => store.setWeek(row.weekKey) },
          },
          `W${row.weekNumber}`,
        ),
      );
      for (const day of row.days) {
        const cls = [
          'cal-day-btn',
          !day.inMonth ? 'muted' : '',
          day.isToday ? 'today' : '',
          isActiveWeek ? 'selected-week' : '',
          day.hasData ? 'has-data' : '',
        ]
          .filter(Boolean)
          .join(' ');
        grid.appendChild(
          el(
            'button',
            {
              type: 'button',
              class: cls,
              title: day.dateKey,
              on: { click: () => store.setWeek(row.weekKey, day.dateKey) },
            },
            String(day.day),
          ),
        );
      }
    }

    popover.appendChild(grid);
    const footer = el(
      'div',
      { class: 'row-gap' },
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-primary',
          on: { click: () => store.jumpToToday() },
        },
        'Jump to Today',
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          on: { click: () => store.setCalendarOpen(false) },
        },
        'Close',
      ),
    );
    footer.style.marginTop = '10px';
    footer.style.justifyContent = 'space-between';
    popover.appendChild(footer);
  };

  paint();
  return popover;
}
