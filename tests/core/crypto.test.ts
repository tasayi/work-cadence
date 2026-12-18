import { describe, expect, it } from 'vitest';
import {
  decryptDatabase,
  decryptWorkspace,
  encryptDatabaseZip,
  encryptWorkspace,
  isValidWptEnvelope,
} from '../../src/core/crypto';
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

  it('packs and decrypts ZIP .wpt database with arbitrary binary attachments byte-for-byte', async () => {
    const ws = createEmptyWorkspace('2026-12-18T00:00:00.000Z');
    const mon = ensureDay(ws, '2026-W51', '2026-12-14');
    mon.rawNotes = '## Highlight\nSensitive meeting notes';
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef]);
    const xlsxBytes = new TextEncoder().encode('FAKE-EXCEL-CONTENT-FOR-TEST');

    mon.attachments = [
      {
        id: 'att-png',
        name: 'whiteboard.png',
        mimeType: 'image/png',
        sizeBytes: pngBytes.length,
        addedAt: '2026-12-14T09:00:00.000Z',
      },
      {
        id: 'att-xlsx',
        name: 'budget.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeBytes: xlsxBytes.length,
        caption: 'Q4 tracker',
        addedAt: '2026-12-14T09:05:00.000Z',
      },
    ];

    const attMap = new Map<string, Uint8Array>([
      ['att-png', pngBytes],
      ['att-xlsx', xlsxBytes],
      ['att-orphan', new Uint8Array([1, 2, 3])], // unreferenced -> must not be packed
    ]);

    const zipBytes = await encryptDatabaseZip(ws, attMap, 'ZipPass!99', 10000);
    const asLatin1 = Buffer.from(zipBytes).toString('latin1');
    expect(asLatin1).not.toContain('Sensitive meeting notes');
    expect(asLatin1).not.toContain('FAKE-EXCEL-CONTENT-FOR-TEST');

    const full = await decryptDatabase(zipBytes, 'ZipPass!99');
    expect(full.format).toBe('zip');
    expect(full.data.weeks['2026-W51'].days['2026-12-14'].rawNotes).toBe(
      '## Highlight\nSensitive meeting notes',
    );
    expect(full.attachments.size).toBe(2);
    expect(full.attachments.has('att-orphan')).toBe(false);
    expect(Array.from(full.attachments.get('att-png')!)).toEqual(Array.from(pngBytes));
    expect(new TextDecoder().decode(full.attachments.get('att-xlsx'))).toBe(
      'FAKE-EXCEL-CONTENT-FOR-TEST',
    );

    // Metadata-only mode skips attachment decryption
    const metaOnly = await decryptDatabase(zipBytes, 'ZipPass!99', { includeAttachments: false });
    expect(metaOnly.format).toBe('zip');
    expect(metaOnly.attachments.size).toBe(0);

    // Wrong passphrase fails
    await expect(decryptDatabase(zipBytes, 'WrongPass!')).rejects.toThrow(/Decryption failed/);

    // Legacy JSON WPT1 envelope still opens cleanly via decryptDatabase
    const legacyText = await encryptWorkspace(ws, 'LegacyPass', 10000);
    const legacyRes = await decryptDatabase(new TextEncoder().encode(legacyText), 'LegacyPass');
    expect(legacyRes.format).toBe('legacy-json');
    expect(legacyRes.attachments.size).toBe(0);
    expect(legacyRes.data.weeks['2026-W51'].days['2026-12-14'].rawNotes).toContain('meeting notes');
  });
});
