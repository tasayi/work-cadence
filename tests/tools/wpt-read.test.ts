import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { encryptWorkspace } from '../../src/core/crypto';
import { createEmptyWorkspace, ensureDay, ensureWeek } from '../../src/core/migrations';

const execFileAsync = promisify(execFile);

describe('tools/wpt-read.mjs CLI interop', () => {
  it('decrypts a Web-Crypto-encrypted .wpt file into Markdown and JSON', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wpt-cli-test-'));
    const wptPath = path.join(tmpDir, 'workplan.wpt');

    try {
      const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
      const w = ensureWeek(ws, '2026-W51');
      w.rawWeeklyPlan = '- [ ] complete task a\n- [x] follow on c';
      const mon = ensureDay(ws, '2026-W51', '2026-12-14');
      mon.rawPlan = 'prj1\n- [x] submit report - emp2\nprj2\n- [ ] review parts';
      mon.rawEod = '- [x] work done for unrelated proj3';

      const encrypted = await encryptWorkspace(ws, 'CliPass#99', 10000);
      await fs.writeFile(wptPath, encrypted, 'utf8');

      const cliScript = path.resolve(process.cwd(), 'tools/wpt-read.mjs');
      const mdRes = await execFileAsync(
        process.execPath,
        [cliScript, wptPath, '--week', '2026-W51', '--format', 'markdown'],
        { env: { ...process.env, WPT_PASSPHRASE: 'CliPass#99' } },
      );
      expect(mdRes.stdout).toContain('## 2026-W51');
      expect(mdRes.stdout).toContain('Planned: 1/2 (50%)');
      expect(mdRes.stdout).toContain('[prj1] submit report - emp2');
      expect(mdRes.stdout).toContain('[proj3] work done for unrelated proj3');

      const jsonRes = await execFileAsync(
        process.execPath,
        [cliScript, wptPath, '--project', 'prj1', '--format', 'json'],
        { env: { ...process.env, WPT_PASSPHRASE: 'CliPass#99' } },
      );
      const parsed = JSON.parse(jsonRes.stdout);
      expect(parsed.weeks[0].days['2026-12-14'].plan).toHaveLength(1);
      expect(parsed.weeks[0].days['2026-12-14'].plan[0].assignees).toEqual(['emp2']);

      await expect(
        execFileAsync(process.execPath, [cliScript, wptPath], {
          env: { ...process.env, WPT_PASSPHRASE: 'WrongPassword' },
        }),
      ).rejects.toThrow();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
