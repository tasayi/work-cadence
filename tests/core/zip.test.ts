import { describe, expect, it } from 'vitest';
import { crc32, createZip, isZipBytes, readZip } from '../../src/core/zip';

describe('zip codec', () => {
  it('computes standard CRC-32 checksum', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('packs and unpacks binary, text, UTF-8 filename, and empty entries accurately', () => {
    const bin = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x89, 0x50, 0x4e, 0x47]);
    const txt = new TextEncoder().encode('hello Work Cadence 🚀');
    const empty = new Uint8Array(0);

    const zipBytes = createZip([
      { name: 'manifest.json', data: txt },
      { name: 'attachments/file-ü.bin', data: bin },
      { name: 'empty.txt', data: empty },
    ]);

    expect(isZipBytes(zipBytes)).toBe(true);
    const entries = readZip(zipBytes);
    expect(entries.size).toBe(3);
    expect(new TextDecoder().decode(entries.get('manifest.json'))).toBe('hello Work Cadence 🚀');
    expect(Array.from(entries.get('attachments/file-ü.bin')!)).toEqual(Array.from(bin));
    expect(entries.get('empty.txt')?.length).toBe(0);
  });

  it('rejects non-ZIP input and detects CRC-32 tampering', () => {
    expect(isZipBytes(new TextEncoder().encode('{"magic":"WPT1"}'))).toBe(false);
    expect(() => readZip(new TextEncoder().encode('not a zip'))).toThrow(/missing PK signature/);

    const zipBytes = createZip([{ name: 'a.txt', data: new TextEncoder().encode('secret') }]);
    // Flip a byte inside the stored file payload (offset 30 + nameLen)
    zipBytes[35] ^= 0xff;
    expect(() => readZip(zipBytes)).toThrow(/CRC-32 mismatch/);
  });
});
