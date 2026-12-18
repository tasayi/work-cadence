import { describe, expect, it } from 'vitest';
import { decryptWorkspace, encryptWorkspace, isValidWptEnvelope } from '../../src/core/crypto';
import { createEmptyWorkspace, ensureDay, ensureWeek } from '../../src/core/migrations';

describe('crypto', () => {
  it('encrypts to an opaque WPT1 envelope and round-trips accurately', async () => {
    const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
    const w = ensureWeek(ws, '2026-W51');
    w.rawWeeklyPlan = '- [ ] secret executive review';
    const mon = ensureDay(ws, '2026-W51', '2026-12-14');
    mon.rawPlan = 'prj1\n- [x] confidential procurement - emp2';

    const encrypted = await encryptWorkspace(ws, 'StrongPass!23', 10000);
    expect(encrypted).not.toContain('secret executive review');
    expect(encrypted).not.toContain('confidential procurement');
    expect(encrypted).not.toContain('emp2');

    const envelope = JSON.parse(encrypted);
    expect(isValidWptEnvelope(envelope)).toBe(true);

    const decrypted = await decryptWorkspace(encrypted, 'StrongPass!23');
    expect(decrypted.weeks['2026-W51'].rawWeeklyPlan).toBe('- [ ] secret executive review');
    expect(decrypted.weeks['2026-W51'].days['2026-12-14'].rawPlan).toContain('emp2');
  });

  it('rejects wrong passphrase, tampered ciphertext, and invalid envelopes', async () => {
    const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
    const encrypted = await encryptWorkspace(ws, 'CorrectHorse', 10000);

    await expect(decryptWorkspace(encrypted, 'WrongHorse')).rejects.toThrow(/Decryption failed/);

    const env = JSON.parse(encrypted);
    const bytes = Buffer.from(env.ciphertext, 'base64');
    bytes[0] ^= 0xff;
    env.ciphertext = bytes.toString('base64');
    await expect(decryptWorkspace(JSON.stringify(env), 'CorrectHorse')).rejects.toThrow(
      /Decryption failed/,
    );

    await expect(decryptWorkspace('not json', 'CorrectHorse')).rejects.toThrow(/not valid JSON/);
    await expect(encryptWorkspace(ws, 'ab')).rejects.toThrow(/at least 4/);
  });
});
