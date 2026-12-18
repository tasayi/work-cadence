import {
  analyticsToCsv,
  analyticsToMarkdown,
  computeWeekAnalytics,
} from '../core/analytics';
import type { PlannerStore } from '../state/store';
import { triggerFileDownload } from '../storage/fileAdapter';
import { copyToClipboard, el, icons, projectToneClass } from './dom';

export function renderAnalyticsView(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const data = state.data!;
  const a = computeWeekAnalytics(data, state.activeWeekKey, data.settings.showWeekend);

  const container = el('div', { class: 'main-container' });

  // Toolbar
  container.appendChild(
    el(
      'div',
      { class: 'section-toolbar' },
      el('h2', { class: 'page-title' }, `Analytics & Completion Tables · ${a.weekKey}`),
      el(
        'div',
        { class: 'row-gap' },
        el(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            on: {
              click: async () => {
                const ok = await copyToClipboard(analyticsToMarkdown(a));
                store.showToast(
                  ok ? 'Markdown tables copied' : 'Copy failed',
                  ok ? 'success' : 'error',
                );
              },
            },
          },
          icons.copy(),
          'Copy Markdown Tables',
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            on: {
              click: () => {
                triggerFileDownload(`workplan-${a.weekKey}.csv`, analyticsToCsv(a), 'text/csv');
                store.showToast(`Downloaded workplan-${a.weekKey}.csv`, 'success');
              },
            },
          },
          'Download CSV',
        ),
      ),
    ),
  );

  // KPIs
  const kpis = el(
    'div',
    { class: 'kpi-grid' },
    el(
      'div',
      { class: 'kpi-card kpi-blue' },
      el('div', { class: 'kpi-label' }, 'Daily Plan Completion'),
      el('div', { class: 'kpi-value' }, `${a.totals.completionPct}%`),
      el('div', { class: 'kpi-sub' }, `${a.totals.done} of ${a.totals.planned - a.totals.dropped} active planned`),
    ),
    el(
      'div',
      { class: 'kpi-card kpi-indigo' },
      el('div', { class: 'kpi-label' }, 'Weekly Goals'),
      el('div', { class: 'kpi-value' }, `${a.weeklyGoals.completionPct}%`),
      el('div', { class: 'kpi-sub' }, `${a.weeklyGoals.done} of ${a.weeklyGoals.total - a.weeklyGoals.dropped} goals done`),
    ),
    el(
      'div',
      { class: 'kpi-card kpi-teal' },
      el('div', { class: 'kpi-label' }, 'Unplanned / EOD Done'),
      el('div', { class: 'kpi-value' }, `+${a.totals.adHocEod}`),
      el('div', { class: 'kpi-sub' }, `${a.totals.carried} carried forward`),
    ),
    el(
      'div',
      { class: 'kpi-card kpi-violet' },
      el('div', { class: 'kpi-label' }, 'Active Projects'),
      el('div', { class: 'kpi-value' }, String(a.totals.activeProjects)),
      el('div', { class: 'kpi-sub' }, `${a.assignees.length} team assignee(s) tagged`),
    ),
  );
  container.appendChild(kpis);

  // Day-by-Day Table
  const dayTable = el(
    'table',
    { class: 'data-table' },
    el(
      'thead',
      null,
      el(
        'tr',
        null,
        el('th', null, 'Day'),
        el('th', { class: 'num' }, 'Planned'),
        el('th', { class: 'num' }, 'Done'),
        el('th', { class: 'num' }, 'Pending'),
        el('th', { class: 'num' }, 'Carry Fwd'),
        el('th', { class: 'num' }, 'Dropped'),
        el('th', { class: 'num' }, 'Ad-hoc EOD'),
        el('th', { class: 'num' }, '% Complete'),
      ),
    ),
    el(
      'tbody',
      null,
      ...a.days.map((d) =>
        el(
          'tr',
          null,
          el('td', null, `${d.weekday} (${d.shortDate})`),
          el('td', { class: 'num' }, d.planned),
          el('td', { class: 'num' }, d.done),
          el('td', { class: 'num' }, d.pending),
          el('td', { class: 'num' }, d.carried),
          el('td', { class: 'num' }, d.dropped),
          el('td', { class: 'num' }, d.adHocEod),
          el('td', { class: 'num' }, el('span', { class: `badge${d.completionPct === 100 && d.planned > 0 ? ' badge-done' : ''}` }, `${d.completionPct}%`)),
        ),
      ),
    ),
  );

  container.appendChild(
    el(
      'section',
      { class: 'card' },
      el('div', { class: 'card-header' }, el('h3', { class: 'card-title-sm' }, 'Day-by-Day Progress')),
      el('div', { class: 'card-body table-wrap' }, dayTable),
    ),
  );

  // Project Breakdown Table
  const projBody =
    a.projects.length === 0
      ? el('div', { class: 'empty-state' }, 'No project items recorded for this week yet.')
      : el(
          'div',
          { class: 'table-wrap' },
          el(
            'table',
            { class: 'data-table' },
            el(
              'thead',
              null,
              el(
                'tr',
                null,
                el('th', null, 'Project'),
                el('th', { class: 'num' }, 'Total'),
                el('th', { class: 'num' }, 'Planned'),
                el('th', { class: 'num' }, 'Ad-hoc'),
                el('th', { class: 'num' }, 'Done'),
                el('th', { class: 'num' }, 'Pending'),
                el('th', { class: 'num' }, 'Carry Fwd'),
                el('th', { class: 'num' }, '% Complete'),
              ),
            ),
            el(
              'tbody',
              null,
              ...a.projects.map((p) =>
                el(
                  'tr',
                  null,
                  el('td', null, el('span', { class: `chip ${projectToneClass(p.project)}` }, p.project)),
                  el('td', { class: 'num' }, p.total),
                  el('td', { class: 'num' }, p.planned),
                  el('td', { class: 'num' }, p.adHoc),
                  el('td', { class: 'num' }, p.done),
                  el('td', { class: 'num' }, p.pending),
                  el('td', { class: 'num' }, p.carried),
                  el('td', { class: 'num' }, `${p.completionPct}%`),
                ),
              ),
            ),
          ),
        );

  container.appendChild(
    el(
      'section',
      { class: 'card' },
      el('div', { class: 'card-header' }, el('h3', { class: 'card-title-sm' }, 'Project Breakdown')),
      el('div', { class: 'card-body' }, projBody),
    ),
  );

  // Assignee Follow-up Table
  const assigneeBody =
    a.assignees.length === 0
      ? el('div', { class: 'empty-state' }, 'No assignees tagged yet. Add "- emp1" or "@name" at the end of a task.')
      : el(
          'div',
          { class: 'table-wrap' },
          el(
            'table',
            { class: 'data-table' },
            el(
              'thead',
              null,
              el(
                'tr',
                null,
                el('th', null, 'Assignee'),
                el('th', { class: 'num' }, 'Total'),
                el('th', { class: 'num' }, 'Done'),
                el('th', { class: 'num' }, 'Pending'),
                el('th', { class: 'num' }, 'Carry Fwd'),
              ),
            ),
            el(
              'tbody',
              null,
              ...a.assignees.map((as) =>
                el(
                  'tr',
                  null,
                  el('td', null, el('span', { class: 'chip chip-assignee' }, as.assignee)),
                  el('td', { class: 'num' }, as.total),
                  el('td', { class: 'num' }, as.done),
                  el('td', { class: 'num' }, as.pending),
                  el('td', { class: 'num' }, as.carried),
                ),
              ),
            ),
          ),
        );

  container.appendChild(
    el(
      'section',
      { class: 'card' },
      el('div', { class: 'card-header' }, el('h3', { class: 'card-title-sm' }, 'Team / Assignee Follow-ups')),
      el('div', { class: 'card-body' }, assigneeBody),
    ),
  );

  return container;
}
