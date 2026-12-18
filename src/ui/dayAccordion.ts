import { formatShortDate, getTodayDateKey, getWeekdayName } from '../core/calendar';
import { renderMarkdownToElement } from '../core/markdown';
import {
  appendHeadingToSection,
  appendTaskToSection,
  normalizeSectionMarkdown,
  parseSection,
} from '../core/parser';
import type { DayAttachmentMeta } from '../core/types';
import type { PlannerStore } from '../state/store';
import { triggerBinaryDownload } from '../storage/fileAdapter';
import { copyToClipboard, el, icons, projectToneClass } from './dom';

const previewUrlCache = new Map<string, string>();
const SOFT_FILE_WARN_BYTES = 10 * 1024 * 1024; // 10 MB soft warning

function getOrCreatePreviewUrl(att: DayAttachmentMeta, bytes: Uint8Array): string {
  const existing = previewUrlCache.get(att.id);
  if (existing) return existing;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy.buffer], { type: att.mimeType }));
  previewUrlCache.set(att.id, url);
  return url;
}

function revokePreviewUrl(id: string): void {
  const existing = previewUrlCache.get(id);
  if (existing && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(existing);
  }
  previewUrlCache.delete(id);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return 'FILE';
  return name.slice(idx + 1).slice(0, 5).toUpperCase();
}

function getFileBadgeTone(ext: string): string {
  if (['XLS', 'XLSX', 'CSV', 'ODS'].includes(ext)) return 'file-ext-sheet';
  if (['DOC', 'DOCX', 'RTF', 'ODT'].includes(ext)) return 'file-ext-doc';
  if (ext === 'PDF') return 'file-ext-pdf';
  if (['TXT', 'MD', 'LOG', 'JSON'].includes(ext)) return 'file-ext-text';
  if (['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF', 'SVG'].includes(ext)) return 'file-ext-img';
  return 'file-ext-other';
}

function openImageLightbox(name: string, src: string, caption?: string): void {
  const close = () => {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') close();
  };
  const backdrop = el(
    'div',
    {
      class: 'modal-backdrop lightbox-backdrop',
      'data-testid': 'image-lightbox',
      on: { click: close },
    },
    el(
      'div',
      {
        class: 'lightbox-panel',
        on: { click: (ev) => ev.stopPropagation() },
      },
      el(
        'div',
        { class: 'card-header' },
        el('div', { class: 'card-title-sm' }, name),
        el('button', { type: 'button', class: 'btn btn-sm btn-ghost', on: { click: close } }, 'Close'),
      ),
      (() => {
        const img = document.createElement('img');
        img.src = src;
        img.alt = caption || name;
        img.className = 'lightbox-img';
        return img;
      })(),
      caption ? el('div', { class: 'lightbox-caption' }, caption) : null,
    ),
  );
  window.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
}

export function renderDayAccordion(store: PlannerStore, dateKey: string): HTMLElement {
  const state = store.getState();
  const weekKey = state.activeWeekKey;
  const dayRec = state.data?.weeks[weekKey]?.days[dateKey] ?? {
    rawPlan: '',
    rawEod: '',
    rawNotes: '',
    attachments: [],
  };
  const rawNotes = dayRec.rawNotes ?? '';
  const attachments = dayRec.attachments ?? [];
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
      rawNotes.trim()
        ? el('span', { class: 'badge badge-amber', 'data-testid': `day-note-badge-${dateKey}` }, 'Note')
        : null,
      attachments.length > 0
        ? el(
            'span',
            { class: 'badge badge-violet', 'data-testid': `day-file-badge-${dateKey}` },
            `${attachments.length} ${attachments.length === 1 ? 'file' : 'files'}`,
          )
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

  // --- NOTES & HIGHLIGHTS + ATTACHMENTS SUBSECTION ---
  const notesSectionId = `notes:${dateKey}`;
  const notesMode = store.getSectionMode(notesSectionId, rawNotes);

  const fileInput = el('input', {
    type: 'file',
    class: 'sr-only',
    'data-testid': `notes-file-input-${dateKey}`,
    on: {
      change: async () => {
        const files = fileInput.files;
        if (!files || files.length === 0) return;
        for (const file of Array.from(files)) {
          if (file.size > SOFT_FILE_WARN_BYTES) {
            store.showToast(
              `Attached large file (${formatBytes(file.size)}): ${file.name}. Keeping large files in .wpt increases save time.`,
              'info',
            );
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          store.addDayAttachment(dateKey, {
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            bytes,
          });
        }
        fileInput.value = '';
      },
    },
  });
  fileInput.setAttribute('multiple', '');

  const notesHeader = el(
    'div',
    { class: 'subsection-header' },
    el(
      'div',
      { class: 'subsection-label' },
      'Notes & Highlights',
      el('span', { class: 'hint-text' }, '(Markdown reference log & files — not counted in tasks)'),
    ),
    el(
      'div',
      { class: 'row-gap' },
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm',
          'data-testid': `notes-attach-btn-${dateKey}`,
          on: { click: () => fileInput.click() },
        },
        '+ Attach File',
      ),
      rawNotes.trim()
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-ghost',
              on: {
                click: async () => {
                  const ok = await copyToClipboard(rawNotes);
                  store.showToast(ok ? 'Notes Markdown copied' : 'Copy failed', ok ? 'success' : 'error');
                },
              },
            },
            icons.copy(),
            'MD',
          )
        : null,
      el(
        'div',
        { class: 'segmented' },
        el(
          'button',
          {
            type: 'button',
            class: notesMode === 'edit' ? 'active' : '',
            'data-testid': `notes-mode-edit-${dateKey}`,
            on: { click: () => store.setSectionMode(notesSectionId, 'edit') },
          },
          'Write',
        ),
        el(
          'button',
          {
            type: 'button',
            class: notesMode === 'checklist' ? 'active' : '',
            'data-testid': `notes-mode-preview-${dateKey}`,
            on: { click: () => store.setSectionMode(notesSectionId, 'checklist') },
          },
          'Preview',
        ),
      ),
    ),
  );

  const notesBox = el('div', { class: 'subsection-box notes-box' }, fileInput, notesHeader);

  if (notesMode === 'edit') {
    notesBox.appendChild(
      el('textarea', {
        class: 'notebook-textarea compact',
        placeholder:
          '## Highlight of the day\nRecord key decisions, references, meeting notes, or links (**Markdown** supported)...',
        value: rawNotes,
        'data-focus-key': notesSectionId,
        'data-testid': `notes-textarea-${dateKey}`,
        on: {
          input: (ev) => {
            store.updateDayNotes(dateKey, (ev.target as HTMLTextAreaElement).value);
          },
        },
      }),
    );
    const tipRow = el(
      'div',
      { class: 'row-gap' },
      el(
        'span',
        { class: 'hint-text' },
        'Supports # headings, **bold**, *italic*, lists, > quotes, tables, `code`, and links. Files stay encrypted in the .wpt ZIP (excluded from AI analysis).',
      ),
      rawNotes.trim()
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-primary',
              'data-testid': `notes-preview-cta-${dateKey}`,
              on: { click: () => store.setSectionMode(notesSectionId, 'checklist') },
            },
            'Preview Markdown',
          )
        : null,
    );
    tipRow.style.marginTop = '7px';
    tipRow.style.justifyContent = 'space-between';
    notesBox.appendChild(tipRow);
  } else {
    if (!rawNotes.trim()) {
      notesBox.appendChild(
        el('div', { class: 'empty-state' }, 'No notes for this day yet. Switch to Write mode to add Markdown notes.'),
      );
    } else {
      const preview = renderMarkdownToElement(rawNotes);
      preview.setAttribute('data-testid', `notes-preview-${dateKey}`);
      notesBox.appendChild(preview);
    }
  }

  // Attachments grid (any file type: images preview inline, others show crisp file cards)
  if (attachments.length > 0) {
    const grid = el('div', { class: 'attachment-grid', 'data-testid': `attachments-grid-${dateKey}` });
    for (const att of attachments) {
      const bytes = store.getAttachmentBytes(att.id);
      const isImage = att.mimeType.startsWith('image/');
      const ext = getFileExtension(att.name);
      const previewUrl = isImage && bytes ? getOrCreatePreviewUrl(att, bytes) : '';

      const topVisual = isImage && previewUrl
        ? (() => {
            const img = document.createElement('img');
            img.src = previewUrl;
            img.alt = att.caption || att.name;
            img.className = 'att-thumb';
            return el(
              'button',
              {
                type: 'button',
                class: 'att-thumb-btn',
                title: `View ${att.name}`,
                'data-testid': `att-view-${att.id}`,
                on: { click: () => openImageLightbox(att.name, previewUrl, att.caption) },
              },
              img,
            );
          })()
        : el(
            'div',
            { class: `att-file-icon ${getFileBadgeTone(ext)}` },
            ext,
          );

      const captionInput = el('input', {
        type: 'text',
        class: 'input att-caption-input',
        placeholder: 'Add note/caption...',
        value: att.caption ?? '',
        'data-focus-key': `att-cap:${att.id}`,
        'data-testid': `att-caption-${att.id}`,
        on: {
          change: (ev) => {
            store.updateDayAttachmentCaption(dateKey, att.id, (ev.target as HTMLInputElement).value);
          },
        },
      });

      grid.appendChild(
        el(
          'div',
          { class: 'att-card', 'data-testid': `att-card-${att.id}` },
          topVisual,
          el(
            'div',
            { class: 'att-meta' },
            el('div', { class: 'att-name', title: att.name }, att.name),
            el('div', { class: 'hint-text' }, formatBytes(att.sizeBytes)),
            captionInput,
            el(
              'div',
              { class: 'row-gap att-actions' },
              el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  disabled: !bytes,
                  'data-testid': `att-download-${att.id}`,
                  on: {
                    click: () => {
                      if (!bytes) {
                        store.showToast('Attachment binary missing from database.', 'error');
                        return;
                      }
                      triggerBinaryDownload(att.name, bytes, att.mimeType);
                    },
                  },
                },
                'Download',
              ),
              el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm btn-ghost btn-danger',
                  'data-testid': `att-remove-${att.id}`,
                  on: {
                    click: () => {
                      revokePreviewUrl(att.id);
                      store.removeDayAttachment(dateKey, att.id);
                    },
                  },
                },
                'Remove',
              ),
            ),
          ),
        ),
      );
    }
    notesBox.appendChild(grid);
  }

  const body = el('div', { class: 'day-body' }, planBox, eodBox, notesBox);
  card.appendChild(body);
  return card;
}
