import type { PlannerStore } from '../state/store';
import { hasFileSystemAccess, pickOpenWptFile, pickSaveWptHandle } from '../storage/fileAdapter';
import { BRAND_NAME, BRAND_TAGLINE, brandLogoSvg, el } from './dom';

export function renderLockScreen(store: PlannerStore): HTMLElement {
  const state = store.getState();
  const hasBuffer = state.hasEncryptedBuffer;
  let activeTab: 'unlock' | 'create' = hasBuffer ? 'unlock' : 'create';
  let errorMsg: string | null = null;
  let busy = false;

  const root = el('div', { class: 'lock-screen' });

  const paint = () => {
    root.innerHTML = '';
    const card = el('div', { class: 'lock-card' });

    card.appendChild(
      el(
        'div',
        null,
        el(
          'div',
          { class: 'brand brand-hero' },
          brandLogoSvg(40),
          el(
            'div',
            null,
            el('div', { class: 'brand-hero-name' }, BRAND_NAME),
            el('div', { class: 'brand-hero-tagline' }, BRAND_TAGLINE),
          ),
        ),
        el('h1', { class: 'lock-title' }, activeTab === 'unlock' ? 'Unlock Workspace' : 'Create Encrypted Workspace'),
        el(
          'p',
          { class: 'lock-sub' },
          'Offline AES-256-GCM encrypted storage (.wpt) — human-opaque on disk and AI-readable via tools/wpt-read.mjs.',
        ),
      ),
    );

    const tabs = el(
      'div',
      { class: 'segmented', 'aria-label': 'Workspace access mode' },
      el(
        'button',
        {
          type: 'button',
          class: activeTab === 'unlock' ? 'active' : '',
          on: {
            click: () => {
              activeTab = 'unlock';
              errorMsg = null;
              paint();
            },
          },
        },
        'Unlock / Open',
      ),
      el(
        'button',
        {
          type: 'button',
          class: activeTab === 'create' ? 'active' : '',
          on: {
            click: () => {
              activeTab = 'create';
              errorMsg = null;
              paint();
            },
          },
        },
        'Create New',
      ),
    );
    card.appendChild(tabs);

    if (errorMsg) {
      card.appendChild(el('div', { class: 'error-box', 'data-testid': 'lock-error' }, errorMsg));
    }

    const passInput = el('input', {
      type: 'password',
      class: 'input',
      id: 'wpt-passphrase',
      placeholder: activeTab === 'create' ? 'Choose passphrase (min 4 chars)' : 'Enter workspace passphrase',
      'data-testid': 'passphrase-input',
    });

    const confirmInput = el('input', {
      type: 'password',
      class: 'input',
      id: 'wpt-passphrase-confirm',
      placeholder: 'Confirm passphrase',
      'data-testid': 'passphrase-confirm-input',
    });

    const form = el(
      'form',
      {
        on: {
          submit: async (ev) => {
            ev.preventDefault();
            if (busy) return;
            errorMsg = null;
            const pass = passInput.value;
            if (activeTab === 'create') {
              if (pass.length < 4) {
                errorMsg = 'Passphrase must be at least 4 characters.';
                paint();
                return;
              }
              if (pass !== confirmInput.value) {
                errorMsg = 'Passphrases do not match.';
                paint();
                return;
              }
              busy = true;
              try {
                const handle = hasFileSystemAccess() ? await pickSaveWptHandle('workplan.wpt') : null;
                await store.createWorkspace(pass, handle);
              } catch (err) {
                errorMsg = (err as Error).message;
                busy = false;
                paint();
              }
            } else {
              if (!pass) {
                errorMsg = 'Enter your passphrase.';
                paint();
                return;
              }
              busy = true;
              try {
                await store.unlockFromBuffer(pass);
              } catch (err) {
                errorMsg = (err as Error).message;
                busy = false;
                paint();
              }
            }
          },
        },
      },
      el(
        'div',
        { class: 'form-field' },
        el('label', null, 'Passphrase'),
        passInput,
      ),
      activeTab === 'create'
        ? el('div', { class: 'form-field', style: 'margin-top:10px' } as never, el('label', null, 'Confirm Passphrase'), confirmInput)
        : null,
      el(
        'div',
        { class: 'row-gap', style: 'margin-top:14px' } as never,
        el(
          'button',
          {
            type: 'submit',
            class: 'btn btn-primary',
            disabled: busy || (activeTab === 'unlock' && !hasBuffer),
            'data-testid': 'lock-submit-btn',
          },
          activeTab === 'unlock' ? 'Unlock Local Buffer' : hasFileSystemAccess() ? 'Create & Choose .wpt File' : 'Create Workspace',
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn',
            on: {
              click: async () => {
                errorMsg = null;
                const pass = passInput.value;
                if (!pass) {
                  errorMsg = 'Enter the passphrase first, then click "Open .wpt File".';
                  paint();
                  return;
                }
                try {
                  const picked = await pickOpenWptFile();
                  if (!picked) return;
                  await store.openDatabaseBytes(picked.bytes, pass, picked.name, picked.handle);
                } catch (err) {
                  errorMsg = (err as Error).message;
                  paint();
                }
              },
            },
          },
          'Open .wpt File',
        ),
      ),
    );

    // Ensure inline spacing works cleanly without relying on unsupported attrs cast
    const confirmWrap = form.querySelector('#wpt-passphrase-confirm')?.parentElement;
    if (confirmWrap) confirmWrap.style.marginTop = '10px';
    const actionWrap = form.querySelector('.row-gap') as HTMLElement | null;
    if (actionWrap) actionWrap.style.marginTop = '14px';

    card.appendChild(form);

    if (activeTab === 'unlock' && !hasBuffer) {
      card.appendChild(
        el(
          'p',
          { class: 'hint-text' },
          'No workspace cached in this browser yet. Switch to "Create New", or enter your passphrase and click "Open .wpt File".',
        ),
      );
    }

    if (state.linkedFileName) {
      card.appendChild(
        el('p', { class: 'hint-text' }, `Last linked file: ${state.linkedFileName}`),
      );
    }

    if (hasBuffer && activeTab === 'unlock') {
      card.appendChild(
        el(
          'div',
          { class: 'row-gap' },
          el(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm btn-danger',
              on: {
                click: async () => {
                  if (confirm('Clear the cached encrypted buffer in this browser? Make sure you have a .wpt backup file first.')) {
                    await store.resetLocalWorkspace();
                  }
                },
              },
            },
            'Reset cached buffer',
          ),
        ),
      );
    }

    root.appendChild(card);
    passInput.focus();
  };

  paint();
  return root;
}
