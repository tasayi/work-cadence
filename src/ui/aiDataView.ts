import { buildAiDigestJson, buildAiDigestMarkdown } from '../core/aiDigest';
import { computeWeekAnalytics } from '../core/analytics';
import type { PlannerStore } from '../state/store';
import {
  hasFileSystemAccess,
  pickOpenWptFile,
  pickSaveWptHandle,
  triggerBinaryDownload,
  triggerFileDownload,
} from '../storage/fileAdapter';
import { copyToClipboard, el, icons } from './dom';

export function renderAiDataView(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const data = state.data!;
  let scope: 'week' | 'all' = 'week';
  let format: 'markdown' | 'json' = 'markdown';
  let projectFilter = 'all';

  const container = el('div', { class: 'main-container' });

  // --- Encrypted File Controls ---
  const fileCardBody = el('div', { class: 'card-body' });
  fileCardBody.appendChild(
    el(
      'p',
      { class: 'hint-text' },
      state.linkedFileName
        ? `Linked file: ${state.linkedFileName} (encrypted AES-256-GCM ZIP .wpt database with attachments).`
        : hasFileSystemAccess()
          ? 'No disk file linked yet. Link a .wpt file to auto-save encrypted changes and attachments directly on disk.'
          : 'This browser does not support direct File System Access API. Changes save encrypted in IndexedDB — use Export .wpt to save a disk backup.',
    ),
  );

  if (state.lastError) {
    fileCardBody.appendChild(el('div', { class: 'error-box' }, state.lastError));
  }

  const fileBtns = el(
    'div',
    { class: 'row-gap' },
    hasFileSystemAccess()
      ? el(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            on: {
              click: async () => {
                const handle = await pickSaveWptHandle(state.linkedFileName ?? 'workplan.wpt');
                if (!handle) return;
                await store.attachFileHandle(handle);
                store.showToast(`Linked & saved to ${handle.name}`, 'success');
              },
            },
          },
          state.linkedFileName ? 'Relink .wpt File' : 'Link .wpt File',
        )
      : null,
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm',
        on: {
          click: async () => {
            const ok = await store.saveNow(true);
            store.showToast(
              ok ? 'Encrypted workspace saved' : 'Saved locally (re-authorize file handle if needed)',
              ok ? 'success' : 'info',
            );
          },
        },
      },
      'Save Now',
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm',
        on: {
          click: async () => {
            const bytes = await store.exportDatabaseBytes();
            const filename = state.linkedFileName ?? 'workplan.wpt';
            triggerBinaryDownload(filename, bytes, 'application/zip');
            store.showToast(`Exported encrypted ${filename}`, 'success');
          },
        },
      },
      'Export .wpt Backup',
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm',
        on: {
          click: async () => {
            const pass = prompt('Enter passphrase for the .wpt file to open:');
            if (!pass) return;
            try {
              const picked = await pickOpenWptFile();
              if (!picked) return;
              await store.openDatabaseBytes(picked.bytes, pass, picked.name, picked.handle);
            } catch (err) {
              store.showToast((err as Error).message, 'error');
            }
          },
        },
      },
      'Import / Open .wpt',
    ),
    state.linkedFileName
      ? el(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            on: {
              click: async () => {
                await store.detachFileHandle();
                store.showToast('Unlinked disk file', 'info');
              },
            },
          },
          'Unlink File',
        )
      : null,
  );
  fileBtns.style.marginTop = '10px';
  fileCardBody.appendChild(fileBtns);

  const newPassInput = el('input', {
    type: 'password',
    class: 'input',
    placeholder: 'New passphrase (min 4 chars)',
  });
  const passForm = el(
    'form',
    {
      class: 'quick-add-row',
      on: {
        submit: async (ev) => {
          ev.preventDefault();
          try {
            await store.changePassphrase(newPassInput.value);
            newPassInput.value = '';
          } catch (err) {
            store.showToast((err as Error).message, 'error');
          }
        },
      },
    },
    newPassInput,
    el('button', { type: 'submit', class: 'btn btn-sm' }, 'Change Passphrase'),
  );
  passForm.style.marginTop = '14px';
  fileCardBody.appendChild(passForm);

  container.appendChild(
    el(
      'section',
      { class: 'card card-accent-storage' },
      el('div', { class: 'card-header' }, el('h2', { class: 'card-title' }, 'Encrypted Data Storage (.wpt)')),
      fileCardBody,
    ),
  );

  // --- AI Digest Builder ---
  const projectSet = new Set<string>();
  for (const wk of Object.keys(data.weeks)) {
    const a = computeWeekAnalytics(data, wk, true);
    for (const p of a.projects) projectSet.add(p.project);
  }
  const projectList = ['all', ...Array.from(projectSet).sort()];

  const digestCardBody = el('div', { class: 'card-body' });
  const controls = el('div', { class: 'row-gap' });
  const previewPre = el('pre', { class: 'code-block' });
  previewPre.style.marginTop = '10px';

  const getWeekKeys = () =>
    scope === 'week' ? [state.activeWeekKey] : Object.keys(data.weeks).sort();

  const computeDigest = () => {
    const weekKeys = getWeekKeys();
    return format === 'markdown'
      ? buildAiDigestMarkdown(data, { weekKeys, projectFilter, includeInstructions: true })
      : JSON.stringify(buildAiDigestJson(data, { weekKeys, projectFilter }), null, 2);
  };

  const refreshPreview = () => {
    previewPre.textContent = computeDigest();
  };

  controls.appendChild(
    el(
      'select',
      {
        class: 'select inline',
        on: {
          change: (ev) => {
            scope = (ev.target as HTMLSelectElement).value as 'week' | 'all';
            refreshPreview();
          },
        },
      },
      el('option', { value: 'week', selected: true }, `Active Week (${state.activeWeekKey})`),
      el('option', { value: 'all' }, `All Weeks (${Object.keys(data.weeks).length})`),
    ),
  );

  controls.appendChild(
    el(
      'select',
      {
        class: 'select inline',
        on: {
          change: (ev) => {
            projectFilter = (ev.target as HTMLSelectElement).value;
            refreshPreview();
          },
        },
      },
      ...projectList.map((p) =>
        el('option', { value: p, selected: p === 'all' }, p === 'all' ? 'All Projects' : p),
      ),
    ),
  );

  controls.appendChild(
    el(
      'select',
      {
        class: 'select inline',
        on: {
          change: (ev) => {
            format = (ev.target as HTMLSelectElement).value as 'markdown' | 'json';
            refreshPreview();
          },
        },
      },
      el('option', { value: 'markdown', selected: true }, 'Markdown Prompt'),
      el('option', { value: 'json' }, 'Structured JSON'),
    ),
  );

  controls.appendChild(
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        on: {
          click: async () => {
            const ok = await copyToClipboard(computeDigest());
            store.showToast(ok ? 'AI digest copied' : 'Copy failed', ok ? 'success' : 'error');
          },
        },
      },
      icons.copy(),
      'Copy AI Digest',
    ),
  );

  controls.appendChild(
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm',
        on: {
          click: () => {
            const ext = format === 'markdown' ? 'md' : 'json';
            triggerFileDownload(
              `workplan-digest-${scope === 'week' ? state.activeWeekKey : 'all'}.${ext}`,
              computeDigest(),
              format === 'markdown' ? 'text/markdown' : 'application/json',
            );
          },
        },
      },
      'Download Digest',
    ),
  );

  digestCardBody.appendChild(controls);
  digestCardBody.appendChild(previewPre);
  refreshPreview();

  const cliHint = el(
    'div',
    null,
    el('p', { class: 'hint-text' }, 'External AI agent CLI access (zero npm dependencies, Node 18+):'),
    el(
      'pre',
      { class: 'code-block' },
      `WPT_PASSPHRASE="<your-passphrase>" node tools/wpt-read.mjs ${state.linkedFileName ?? 'workplan.wpt'} --week ${state.activeWeekKey} --format markdown`,
    ),
  );
  cliHint.style.marginTop = '14px';
  digestCardBody.appendChild(cliHint);

  container.appendChild(
    el(
      'section',
      { class: 'card card-accent-ai' },
      el('div', { class: 'card-header' }, el('h2', { class: 'card-title' }, 'AI Summary & Agent Access')),
      digestCardBody,
    ),
  );

  return container;
}
