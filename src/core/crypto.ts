import { migrateWorkspace } from './migrations';
import type { WorkspaceData, WptEnvelope } from './types';

export const WPT_MAGIC = 'WPT1';
export const WPT_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 310000;

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error(
      'Web Crypto API (crypto.subtle) is unavailable in this browser context. Please open app.html in a modern Chromium/Firefox/Safari browser.',
    );
  }
  return c.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(passphrase)),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export function isValidWptEnvelope(value: unknown): value is WptEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.magic === WPT_MAGIC &&
    v.version === WPT_VERSION &&
    v.kdf === 'PBKDF2-SHA256' &&
    typeof v.iterations === 'number' &&
    v.iterations >= 10000 &&
    typeof v.salt === 'string' &&
    v.cipher === 'AES-256-GCM' &&
    typeof v.iv === 'string' &&
    typeof v.ciphertext === 'string'
  );
}

export async function encryptWorkspace(
  data: WorkspaceData,
  passphrase: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<string> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }
  const subtle = getSubtleCrypto();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext),
  );

  const envelope: WptEnvelope = {
    magic: WPT_MAGIC,
    version: WPT_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    cipher: 'AES-256-GCM',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuf)),
  };

  return JSON.stringify(envelope, null, 2);
}

export async function decryptWorkspace(
  envelopeText: string,
  passphrase: string,
): Promise<WorkspaceData> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(envelopeText);
  } catch {
    throw new Error('Invalid .wpt file: contents are not valid JSON envelope data.');
  }

  if (!isValidWptEnvelope(parsed)) {
    throw new Error('Invalid .wpt file: unrecognized format or unsupported version.');
  }

  const subtle = getSubtleCrypto();
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const ciphertext = base64ToBytes(parsed.ciphertext);

  const key = await deriveAesKey(passphrase, salt, parsed.iterations, ['decrypt']);

  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
  } catch {
    throw new Error('Decryption failed: wrong passphrase or tampered .wpt file.');
  }

  const jsonText = new TextDecoder().decode(new Uint8Array(decryptedBuf));
  const payload = JSON.parse(jsonText) as unknown;
  return migrateWorkspace(payload);
}
