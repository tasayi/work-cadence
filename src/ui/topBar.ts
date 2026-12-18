import { formatWeekRangeLabel, parseWeekKey } from '../core/calendar';
import type { ViewId } from '../core/types';
import type { PlannerStore } from '../state/store';
import { renderCalendarPopover } from './calendarPopover';
import { BRAND_NAME, brandLogoSvg, el, icons } from './dom';

const NAV_TABS: Array<{ id: ViewId; label: string }> = [
  { id: 'planner', label: 'Planner' },
  { id: 'eow', label: 'EOW Review' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'ai', label: 'AI & Data' },
];

export function renderTopBar(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const { isoYear, weekNumber } = parseWeekKey(state.activeWeekKey);
  const rangeLabel = formatWeekRangeLabel(state.activeWeekKey);
  const theme = state.data?.settings.theme ?? 'light';

  const hasSaveError = state.saveState === 'error' || Boolean(state.lastError);

  const weekNav = el(
    'div',
    { class: 'week-nav' },
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-icon',
        'aria-label': 'Previous week',
        title: 'Previous week',
        'data-testid': 'prev-week-btn',
        on: { click: () => store.shiftWeek(-1) },
      },
      icons.chevronLeft(),
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'week-label-btn',
        'data-testid': 'calendar-toggle-btn',
        title: 'Open calendar navigator',
        on: {
          click: (ev) => {
            ev.stopPropagation();
            store.setCalendarOpen(!state.calendarOpen);
          },
        },
      },
      icons.calendar(),
      el('span', null, `${isoYear} · W${weekNumber}`),
      el('span', { class: 'week-range-text' }, `(${rangeLabel})`),
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-icon',
        'aria-label': 'Next week',
        title: 'Next week',
        'data-testid': 'next-week-btn',
        on: { click: () => store.shiftWeek(1) },
      },
      icons.chevronRight(),
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm btn-ghost',
        on: { click: () => store.jumpToToday() },
      },
      'Today',
    ),
    state.calendarOpen ? renderCalendarPopover(store) : null,
  );

  const navTabs = el(
    'div',
    { class: 'nav-tabs' },
    ...NAV_TABS.map((t) =>
      el(
        'button',
        {
          type: 'button',
          class: `nav-tab${state.activeView === t.id ? ' active' : ''}`,
          'data-testid': `nav-${t.id}`,
          on: { click: () => store.setView(t.id) },
        },
        t.label,
      ),
    ),
  );

  const actions = el(
    'div',
    { class: 'topbar-actions' },
    hasSaveError
      ? el(
          'button',
          {
            type: 'button',
            class: 'badge badge-danger',
            'data-testid': 'save-error-badge',
            title: state.lastError ?? 'Save failed — click to retry',
            on: { click: () => void store.saveNow(true, false) },
          },
          'Save Error · Retry',
        )
      : state.linkedFileName
        ? el(
            'span',
            {
              class: 'chip file-chip',
              title: `Auto-saving encrypted changes quietly to ${state.linkedFileName}`,
            },
            state.linkedFileName,
          )
        : null,
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm',
        title: 'Paste raw week/day notes',
        'data-testid': 'quick-import-btn',
        on: { click: () => store.setQuickImportOpen(true) },
      },
      icons.paste(),
      'Paste Notes',
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-icon btn-sm',
        title: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        'aria-label': 'Toggle theme',
        on: { click: () => store.toggleTheme() },
      },
      theme === 'dark' ? icons.sun() : icons.moon(),
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-icon btn-sm',
        title: 'Lock workspace',
        'aria-label': 'Lock workspace',
        on: { click: () => void store.lock() },
      },
      icons.lock(),
    ),
  );

  return el(
    'header',
    { class: 'topbar' },
    el(
      'div',
      { class: 'topbar-inner' },
      el(
        'div',
        { class: 'brand-group' },
        el('div', { class: 'brand' }, brandLogoSvg(28), BRAND_NAME),
        weekNav,
      ),
      navTabs,
      actions,
    ),
  );
}
