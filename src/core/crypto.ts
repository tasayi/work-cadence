import { migrateWorkspace } from './migrations';
import type { WorkspaceData, WptEnvelope } from './types';
import { createZip, isZipBytes, readZip } from './zip';

export const WPT_MAGIC = 'WPT1';
export const WPT_VERSION = 1;
export const WPT_ZIP_FORMAT = 'wpt-zip';
export const WPT_BLOB_MAGIC = [0x57, 0x50, 0x54, 0x42, 0x31] as const; // "WPTB1"
export const DEFAULT_PBKDF2_ITERATIONS = 310000;

export interface WptZipManifest {
  format: 'wpt-zip';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  cipher: 'AES-256-GCM';
  updatedAt: string;
}

export interface DecryptedDatabase {
  data: WorkspaceData;
  attachments: Map<string, Uint8Array>;
  format: 'zip' | 'legacy-json';
}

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

async function encryptBinaryWithKey(key: CryptoKey, plaintext: Uint8Array): Promise<Uint8Array> {
  const subtle = getSubtleCrypto();
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext),
  );
  const encBytes = new Uint8Array(encBuf);
  const out = new Uint8Array(WPT_BLOB_MAGIC.length + iv.length + encBytes.length);
  out.set(WPT_BLOB_MAGIC, 0);
  out.set(iv, WPT_BLOB_MAGIC.length);
  out.set(encBytes, WPT_BLOB_MAGIC.length + iv.length);
  return out;
}

async function decryptBinaryWithKey(key: CryptoKey, blob: Uint8Array): Promise<Uint8Array> {
  if (blob.length < WPT_BLOB_MAGIC.length + 12 + 16) {
    throw new Error('Corrupted encrypted attachment blob.');
  }
  for (let i = 0; i < WPT_BLOB_MAGIC.length; i++) {
    if (blob[i] !== WPT_BLOB_MAGIC[i]) {
      throw new Error('Invalid encrypted attachment header.');
    }
  }
  const subtle = getSubtleCrypto();
  const iv = blob.subarray(WPT_BLOB_MAGIC.length, WPT_BLOB_MAGIC.length + 12);
  const ciphertext = blob.subarray(WPT_BLOB_MAGIC.length + 12);
  try {
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
    return new Uint8Array(plain);
  } catch {
    throw new Error('Attachment decryption failed: wrong passphrase or tampered file.');
  }
}

function collectReferencedAttachmentIds(data: WorkspaceData): Set<string> {
  const ids = new Set<string>();
  for (const week of Object.values(data.weeks)) {
    for (const day of Object.values(week.days)) {
      for (const att of day.attachments ?? []) {
        ids.add(att.id);
      }
    }
  }
  return ids;
}

/**
 * Packs the workspace JSON (as WPT1 envelope `workspace.enc`) and all referenced
 * binary attachments (`attachments/<id>.enc`, AES-256-GCM encrypted) into a single
 * standard ZIP `.wpt` database file.
 */
export async function encryptDatabaseZip(
  data: WorkspaceData,
  attachments: Map<string, Uint8Array>,
  passphrase: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<Uint8Array> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }
  const encoder = new TextEncoder();
  const workspaceEnvelope = await encryptWorkspace(data, passphrase, iterations);

  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const attKey = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);

  const manifest: WptZipManifest = {
    format: WPT_ZIP_FORMAT,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    cipher: 'AES-256-GCM',
    updatedAt: data.meta.updatedAt,
  };

  const zipEntries: Array<{ name: string; data: Uint8Array }> = [
    { name: 'manifest.json', data: encoder.encode(JSON.stringify(manifest, null, 2)) },
    { name: 'workspace.enc', data: encoder.encode(workspaceEnvelope) },
  ];

  const neededIds = collectReferencedAttachmentIds(data);
  for (const id of neededIds) {
    const raw = attachments.get(id);
    if (!raw) continue;
    const encryptedBlob = await encryptBinaryWithKey(attKey, raw);
    zipEntries.push({ name: `attachments/${id}.enc`, data: encryptedBlob });
  }

  return createZip(zipEntries);
}

/**
 * Decrypts either a ZIP-backed `.wpt` database (preferred) or a legacy JSON `WPT1` `.wpt` file.
 */
export async function decryptDatabase(
  rawBytes: Uint8Array,
  passphrase: string,
  options?: { includeAttachments?: boolean },
): Promise<DecryptedDatabase> {
  const decoder = new TextDecoder();
  const includeAttachments = options?.includeAttachments ?? true;

  if (!isZipBytes(rawBytes)) {
    const text = decoder.decode(rawBytes);
    const data = await decryptWorkspace(text, passphrase);
    return { data, attachments: new Map(), format: 'legacy-json' };
  }

  const entries = readZip(rawBytes);
  const manifestBytes = entries.get('manifest.json');
  const workspaceBytes = entries.get('workspace.enc');
  if (!manifestBytes || !workspaceBytes) {
    throw new Error('Invalid .wpt ZIP database: missing manifest.json or workspace.enc.');
  }

  let manifest: WptZipManifest;
  try {
    manifest = JSON.parse(decoder.decode(manifestBytes)) as WptZipManifest;
  } catch {
    throw new Error('Invalid .wpt ZIP database: manifest.json is malformed.');
  }
  if (
    manifest.format !== WPT_ZIP_FORMAT ||
    manifest.version !== 1 ||
    manifest.kdf !== 'PBKDF2-SHA256' ||
    manifest.cipher !== 'AES-256-GCM'
  ) {
    throw new Error('Unsupported .wpt ZIP database manifest format.');
  }

  const data = await decryptWorkspace(decoder.decode(workspaceBytes), passphrase);
  const attachments = new Map<string, Uint8Array>();

  if (includeAttachments) {
    const salt = base64ToBytes(manifest.salt);
    const attKey = await deriveAesKey(passphrase, salt, manifest.iterations, ['decrypt']);
    for (const [name, encryptedBlob] of entries.entries()) {
      const m = /^attachments\/([^/]+)\.enc$/.exec(name);
      if (!m) continue;
      const decryptedBlob = await decryptBinaryWithKey(attKey, encryptedBlob);
      attachments.set(m[1], decryptedBlob);
    }
  }

  return { data, attachments, format: 'zip' };
}
