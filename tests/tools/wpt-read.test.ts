import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { encryptDatabaseZip, encryptWorkspace } from '../../src/core/crypto';
import { createEmptyWorkspace, ensureDay, ensureWeek } from '../../src/core/migrations';

const execFileAsync = promisify(execFile);

describe('tools/wpt-read.mjs CLI interop', () => {
  it('decrypts both legacy JSON and ZIP .wpt databases (skipping binary attachments)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wpt-cli-test-'));
    const legacyPath = path.join(tmpDir, 'legacy.wpt');
    const zipPath = path.join(tmpDir, 'database.wpt');

    try {
      const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
      const w = ensureWeek(ws, '2026-W51');
      w.rawWeeklyPlan = '- [ ] complete task a\n- [x] follow on c';
      const mon = ensureDay(ws, '2026-W51', '2026-12-14');
      mon.rawPlan = 'prj1\n- [x] submit report - emp2\nprj2\n- [ ] review parts';
      mon.rawEod = '- [x] work done for unrelated proj3';
      mon.rawNotes = 'Key takeaway: vendor committed to Jan delivery';
      mon.attachments = [
        {
          id: 'att-xlsx',
          name: 'sheet.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          sizeBytes: 12,
          addedAt: '2026-12-14T10:00:00.000Z',
        },
      ];

      const cliScript = path.resolve(process.cwd(), 'tools/wpt-read.mjs');

      // Legacy JSON envelope
      const encryptedLegacy = await encryptWorkspace(ws, 'CliPass#99', 10000);
      await fs.writeFile(legacyPath, encryptedLegacy, 'utf8');
      const mdLegacy = await execFileAsync(
        process.execPath,
        [cliScript, legacyPath, '--week', '2026-W51', '--format', 'markdown'],
        { env: { ...process.env, WPT_PASSPHRASE: 'CliPass#99' } },
      );
      expect(mdLegacy.stdout).toContain('## 2026-W51');
      expect(mdLegacy.stdout).toContain('Planned: 1/2 (50%)');
      expect(mdLegacy.stdout).toContain('[prj1] submit report - emp2');
      expect(mdLegacy.stdout).toContain('[proj3] work done for unrelated proj3');
      expect(mdLegacy.stdout).toContain('#### Notes / Highlights');
      expect(mdLegacy.stdout).toContain('vendor committed to Jan delivery');

      // New ZIP database with binary attachment (CLI reads workspace.enc only)
      const attMap = new Map<string, Uint8Array>([
        ['att-xlsx', new TextEncoder().encode('SECRET-BINARY-ATTACHMENT-CONTENT')],
      ]);
      const encryptedZip = await encryptDatabaseZip(ws, attMap, 'ZipCli#99', 10000);
      await fs.writeFile(zipPath, encryptedZip);

      const mdZip = await execFileAsync(
        process.execPath,
        [cliScript, zipPath, '--week', '2026-W51', '--format', 'markdown'],
        { env: { ...process.env, WPT_PASSPHRASE: 'ZipCli#99' } },
      );
      expect(mdZip.stdout).toContain('Key takeaway: vendor committed to Jan delivery');
      expect(mdZip.stdout).not.toContain('SECRET-BINARY-ATTACHMENT-CONTENT');
      expect(mdZip.stdout).not.toContain('sheet.xlsx');

      const jsonRes = await execFileAsync(
        process.execPath,
        [cliScript, zipPath, '--project', 'prj1', '--format', 'json'],
        { env: { ...process.env, WPT_PASSPHRASE: 'ZipCli#99' } },
      );
      const parsed = JSON.parse(jsonRes.stdout);
      expect(parsed.weeks[0].days['2026-12-14'].plan).toHaveLength(1);
      expect(parsed.weeks[0].days['2026-12-14'].plan[0].assignees).toEqual(['emp2']);

      await expect(
        execFileAsync(process.execPath, [cliScript, zipPath], {
          env: { ...process.env, WPT_PASSPHRASE: 'WrongPassword' },
        }),
      ).rejects.toThrow();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
