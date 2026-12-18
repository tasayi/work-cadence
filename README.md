# Work Cadence

> Weekly-to-daily work rhythm, effortlessly tracked.

Offline-first, zero-server **Weekly → Daily Work Planner & Tracker** compiled into a single self-contained [`dist/app.html`](dist/app.html) file. (Internal `.wpt` envelope & schema remain 100% backward compatible with `workPlanntrack` files.)

## Highlights
- **Zero-server deployment**: Open `dist/app.html` directly in any modern browser (no local server, no cloud accounts, zero external CDN requests).
- **Notebook-first workflow**:
  - **Top-Level Weekly Plan** with automatic plain-text/bullet → start-of-sentence `[ ]` / `[x]` / `[>]` / `[-]` Markdown checkboxes.
  - **Collapsible Day Accordions** (Mon–Fri, optional weekend toggle) split into **Plan** (project headings like `prj1` / `prj2`, inline assignees like `- emp1`) and **EOD** (check off completed items + log unplanned work like `proj3`).
  - **End-of-Day (EOD)** & **End-of-Week (EOW)** review flows to carry forward unfinished items (with inline rewrite before moving into next week).
  - **Calendar Navigator** to browse past and future weeks with activity indicators.
  - **Analytics & Tables** showing completion `%` by day, week, project, and assignee (exportable as Markdown or CSV).
  - **Daily Notes & Highlights**: Markdown-enabled reference section (with live `Write` / `Preview` toggle) and **any-file attachments** (`.png`, `.jpg`, `.xlsx`, `.docx`, `.pdf`, `.txt`, etc.) — separate from tasks and analytics.
- **Human-opaque, AI-accessible ZIP database (`.wpt`)**:
  - Single portable **standard ZIP archive** containing `manifest.json`, `workspace.enc` (AES-256-GCM JSON envelope), and individually AES-256-GCM encrypted `attachments/<id>.enc` blobs. Legacy JSON `WPT1` `.wpt` files remain supported on open.
  - Linked directly to disk via File System Access API on Chromium browsers (with IndexedDB encrypted buffer + Import/Export fallback everywhere else).
  - Readable by AI agents or scripts via the zero-dependency Node CLI (reads **only** `workspace.enc` and skips binary attachments):

```bash
WPT_PASSPHRASE="<your-passphrase>" node tools/wpt-read.mjs workplan.wpt --week 2026-W51 --format markdown
```

Options: `--week YYYY-Www`, `--range YYYY-MM-DD:YYYY-MM-DD`, `--project prj1`, `--format markdown|json`, `--stdin-passphrase`.

## Project Structure
```text
src/
  core/       Pure domain logic (types, calendar, parser, rollover, analytics, crypto, migrations, aiDigest)
  storage/    IndexedDB buffer + File System Access / download fallback adapters
  state/      Central reactive store & autosave coordinator
  ui/         Modular DOM views & safe element helpers
  styles/     CSS custom properties (light/dark notebook themes + print styles)
tools/
  wpt-read.mjs  Zero-dependency Node 18+ CLI decryptor for AI agents
tests/
  core/ storage/ ui/ tools/  Vitest unit & integration tests
dist/
  app.html    Final single-file deployable application
```

## Commands
```bash
npm install        # Install dev dependencies (Node 18+)
npm run typecheck  # Strict TypeScript check
npm test           # Run all Vitest unit, CLI interop & jsdom UI tests
npm run build      # Typecheck + bundle into single-file dist/app.html
```
