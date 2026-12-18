import { getWeekDates } from '../core/calendar';
import type { PlannerStore } from '../state/store';
import { renderAiDataView } from './aiDataView';
import { renderAnalyticsView } from './analyticsView';
import { renderDayAccordion } from './dayAccordion';
import { el } from './dom';
import { renderEowReviewView } from './eowReviewView';
import { renderLockScreen } from './lockModal';
import { renderQuickImportModal } from './quickImportModal';
import { renderTopBar } from './topBar';
import { renderWeeklyPlanCard } from './weeklyPlanCard';

function renderPlannerView(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const showWeekend = state.data?.settings.showWeekend ?? false;
  const dates = getWeekDates(state.activeWeekKey, showWeekend);

  const main = el('main', { class: 'main-container' });
  main.appendChild(renderWeeklyPlanCard(store));

  const toolbar = el(
    'div',
    { class: 'section-toolbar' },
    el('h2', { class: 'section-title' }, 'Daily Work Log'),
    el(
      'div',
      { class: 'row-gap' },
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          on: { click: () => store.toggleWeekend() },
        },
        showWeekend ? 'Hide Weekend' : '+ Show Weekend',
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          on: { click: () => store.setAllDaysExpanded(true) },
        },
        'Expand All',
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          on: { click: () => store.setAllDaysExpanded(false) },
        },
        'Collapse All',
      ),
    ),
  );
  main.appendChild(toolbar);

  for (const dateKey of dates) {
    main.appendChild(renderDayAccordion(store, dateKey));
  }

  return main;
}

export function mountApp(root: HTMLElement, store: PlannerStore): () => void {
  const render = () => {
    const state = store.getState();
    const theme = state.data?.settings.theme ?? 'light';
    document.documentElement.setAttribute('data-theme', theme);

    // Preserve active textarea focus & cursor across live re-renders (e.g., autosave pill updates)
    const active = document.activeElement as HTMLTextAreaElement | null;
    const focusKey = active?.getAttribute?.('data-focus-key') ?? null;
    const selStart = active && 'selectionStart' in active ? active.selectionStart : null;
    const selEnd = active && 'selectionEnd' in active ? active.selectionEnd : null;

    if (!state.initialized) {
      root.innerHTML = '';
      root.appendChild(el('div', { class: 'lock-screen' }, el('div', { class: 'hint-text' }, 'Loading workPlanntrack...')));
      return;
    }

    if (!state.unlocked || !state.data) {
      // Only re-render lock screen when transitioning to locked state or buffer status changes
      if (!root.querySelector('.lock-screen') || root.getAttribute('data-has-buf') !== String(state.hasEncryptedBuffer)) {
        root.setAttribute('data-has-buf', String(state.hasEncryptedBuffer));
        root.innerHTML = '';
        root.appendChild(renderLockScreen(store));
      }
      return;
    }

    root.removeAttribute('data-has-buf');
    root.innerHTML = '';

    const shell = el('div', { class: 'app-shell' });
    shell.appendChild(renderTopBar(store));

    if (state.activeView === 'planner') shell.appendChild(renderPlannerView(store));
    else if (state.activeView === 'eow') shell.appendChild(renderEowReviewView(store));
    else if (state.activeView === 'analytics') shell.appendChild(renderAnalyticsView(store));
    else if (state.activeView === 'ai') shell.appendChild(renderAiDataView(store));

    if (state.quickImportOpen) {
      shell.appendChild(renderQuickImportModal(store));
    }

    if (state.toast) {
      shell.appendChild(
        el('div', { class: `toast ${state.toast.kind}`, 'data-testid': 'toast' }, state.toast.message),
      );
    }

    root.appendChild(shell);

    if (focusKey) {
      const next = root.querySelector(`[data-focus-key="${focusKey}"]`) as HTMLTextAreaElement | null;
      if (next) {
        next.focus();
        if (selStart !== null && selEnd !== null && typeof next.setSelectionRange === 'function') {
          next.setSelectionRange(selStart, selEnd);
        }
      }
    }
  };

  const onDocClick = () => {
    if (store.getState().calendarOpen) {
      store.setCalendarOpen(false);
    }
  };
  document.addEventListener('click', onDocClick);

  const unsubscribe = store.subscribe(render);
  render();

  return () => {
    unsubscribe();
    document.removeEventListener('click', onDocClick);
  };
}
