import { webcrypto } from 'node:crypto';

function toNodeBytes(input: unknown): Uint8Array {
  if (input instanceof ArrayBuffer) return Buffer.from(new Uint8Array(input));
  if (ArrayBuffer.isView(input)) {
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }
  // Cross-realm jsdom ArrayBuffer / TypedArray fallback
  const view = input as { byteLength?: number; byteOffset?: number; buffer?: ArrayBufferLike };
  if (view && view.buffer && typeof view.byteLength === 'number') {
    return Buffer.from(new Uint8Array(view.buffer, view.byteOffset ?? 0, view.byteLength));
  }
  if (view && typeof view.byteLength === 'number') {
    return Buffer.from(new Uint8Array(input as ArrayBufferLike));
  }
  return input as Uint8Array;
}

if (!globalThis.crypto || !globalThis.crypto.subtle) {
  const realSubtle = webcrypto.subtle;
  const subtleShim = {
    importKey: (
      format: string,
      keyData: unknown,
      algorithm: unknown,
      extractable: boolean,
      keyUsages: KeyUsage[],
    ) => realSubtle.importKey(format as 'raw', toNodeBytes(keyData) as never, algorithm as never, extractable, keyUsages),
    deriveKey: (
      algorithm: { name: string; salt?: unknown; iterations?: number; hash?: string },
      baseKey: CryptoKey,
      derivedKeyType: unknown,
      extractable: boolean,
      keyUsages: KeyUsage[],
    ) =>
      realSubtle.deriveKey(
        (algorithm.salt
          ? { ...algorithm, salt: toNodeBytes(algorithm.salt) }
          : algorithm) as never,
        baseKey,
        derivedKeyType as never,
        extractable,
        keyUsages,
      ),
    encrypt: (
      algorithm: { name: string; iv?: unknown },
      key: CryptoKey,
      data: unknown,
    ) =>
      realSubtle.encrypt(
        (algorithm.iv ? { ...algorithm, iv: toNodeBytes(algorithm.iv) } : algorithm) as never,
        key,
        toNodeBytes(data) as never,
      ),
    decrypt: (
      algorithm: { name: string; iv?: unknown },
      key: CryptoKey,
      data: unknown,
    ) =>
      realSubtle.decrypt(
        (algorithm.iv ? { ...algorithm, iv: toNodeBytes(algorithm.iv) } : algorithm) as never,
        key,
        toNodeBytes(data) as never,
      ),
  };

  Object.defineProperty(globalThis, 'crypto', {
    value: {
      getRandomValues: <T extends ArrayBufferView>(arr: T): T => {
        const tmp = new Uint8Array(arr.byteLength);
        webcrypto.getRandomValues(tmp);
        new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength).set(tmp);
        return arr;
      },
      subtle: subtleShim,
    },
    configurable: true,
  });
}
