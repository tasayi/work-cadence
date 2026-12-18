#!/usr/bin/env node
/**
 * Zero-dependency CLI reader for workPlanntrack encrypted (.wpt) files.
 * Designed so an AI agent or script can decrypt in memory and emit clean Markdown or JSON.
 *
 * Usage:
 *   WPT_PASSPHRASE="..." node tools/wpt-read.mjs workplan.wpt [options]
 *
 * Options:
 *   --week YYYY-Www           Filter to one ISO week
 *   --range YYYY-MM-DD:YYYY-MM-DD  Filter daily logs to an inclusive date range
 *   --project <name>          Filter items to a project label (e.g. prj1, proj3)
 *   --format markdown|json    Output format (default: markdown)
 *   --stdin-passphrase        Read passphrase from stdin (first line)
 *   --help                    Show help
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import readline from 'node:readline';

const CHECKBOX_RE = /^\s*(?:[-*•]\s+)?\[([ xX>\-])\]\s*(.*)$/;
const BULLET_RE = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/;
const MD_HEADING_RE = /^#{1,4}\s+(.+?)\s*$/;
const STANDALONE_PROJECT_RE = /^(?:prj|proj|project)(?:[\s_-]*[a-zA-Z0-9]+)?$/i;
const INLINE_PROJECT_RE = /\b((?:prj|proj)\s*[-_]?\d+|(?:prj|proj)[-_][a-zA-Z0-9]+|project\s*[-_]?\d+)\b/i;
const HASH_TAG_RE = /#([a-zA-Z][a-zA-Z0-9_-]*)/;
const TRAILING_ASSIGNEE_RE = /\s-\s+([a-zA-Z][a-zA-Z0-9._-]*(?:\s*,\s*[a-zA-Z][a-zA-Z0-9._-]*)*)\s*$/;
const INLINE_MENTION_RE = /@([a-zA-Z][a-zA-Z0-9._-]*)/g;
const PAREN_HINT_RE = /^\([^()]{3,80}\)$/;

function symbolToStatus(s) {
  const c = String(s).toLowerCase();
  if (c === 'x') return 'done';
  if (c === '>') return 'carried';
  if (c === '-') return 'dropped';
  return 'pending';
}

function statusToMark(status) {
  if (status === 'done') return '[x]';
  if (status === 'carried') return '[>]';
  if (status === 'dropped') return '[-]';
  return '[ ]';
}

function normalizeProject(raw) {
  return raw.trim().replace(/^#+\s*/, '').replace(/:+$/, '').replace(/\s+/g, '').toLowerCase();
}

function detectProjectHeader(trimmed) {
  if (!trimmed || CHECKBOX_RE.test(trimmed) || BULLET_RE.test(trimmed)) return null;
  const h = MD_HEADING_RE.exec(trimmed);
  if (h) return normalizeProject(h[1]);
  if (STANDALONE_PROJECT_RE.test(trimmed)) return normalizeProject(trimmed);
  if (trimmed.endsWith(':') && trimmed.length <= 42 && !/[.?!]/.test(trimmed)) {
    const label = trimmed.slice(0, -1).trim();
    if (label && label.split(/\s+/).length <= 4) return label.toLowerCase().replace(/\s+/g, '-');
  }
  if (/^#[a-zA-Z][a-zA-Z0-9_-]*$/.test(trimmed)) return trimmed.slice(1).toLowerCase();
  return null;
}

function detectInlineProject(text) {
  const hm = HASH_TAG_RE.exec(text);
  if (hm) return hm[1].toLowerCase();
  const pm = INLINE_PROJECT_RE.exec(text);
  if (pm) return normalizeProject(pm[1]);
  return null;
}

function extractAssignees(text) {
  const seen = new Map();
  const tm = TRAILING_ASSIGNEE_RE.exec(text);
  if (tm) {
    for (const part of tm[1].split(',')) {
      const cleaned = part.trim();
      if (cleaned && !seen.has(cleaned.toLowerCase())) seen.set(cleaned.toLowerCase(), cleaned);
    }
  }
  INLINE_MENTION_RE.lastIndex = 0;
  let m;
  while ((m = INLINE_MENTION_RE.exec(text)) !== null) {
    const cleaned = m[1].trim();
    if (cleaned && !seen.has(cleaned.toLowerCase())) seen.set(cleaned.toLowerCase(), cleaned);
  }
  return Array.from(seen.values());
}

function parseLines(rawText, mode) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const items = [];
  let currentProject = mode === 'weekly' ? 'weekly' : 'general';
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('> ') || trimmed.startsWith('// ')) continue;
    if (mode === 'eod' && PAREN_HINT_RE.test(trimmed)) continue;
    if (mode === 'plan') {
      const hdr = detectProjectHeader(trimmed);
      if (hdr) {
        currentProject = hdr;
        continue;
      }
    }
    let status = mode === 'eod' ? 'done' : 'pending';
    let text = trimmed;
    const cb = CHECKBOX_RE.exec(rawLine);
    if (cb) {
      status = symbolToStatus(cb[1]);
      text = cb[2].trim();
    } else {
      const b = BULLET_RE.exec(rawLine);
      if (b) text = b[1].trim();
    }
    if (!text) continue;
    const inlineProj = detectInlineProject(text);
    const project =
      mode === 'weekly' ? inlineProj || 'weekly' : mode === 'eod' ? inlineProj || 'general' : inlineProj || currentProject;
    items.push({ text, status, project, assignees: extractAssignees(text), isAdHoc: mode === 'eod' });
  }
  return items;
}

function extractWorkspaceEnvelopeFromZip(buf) {
  const EOCD_SIG = 0x06054b50;
  const CD_SIG = 0x02014b50;
  const LOCAL_SIG = 0x04034b50;
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid .wpt ZIP database: missing End of Central Directory.');
  const entryCount = buf.readUInt16LE(eocdOffset + 10);
  let pos = buf.readUInt32LE(eocdOffset + 16);
  for (let i = 0; i < entryCount; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== CD_SIG) {
      throw new Error('Invalid .wpt ZIP database: corrupted Central Directory.');
    }
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;
    if (name !== 'workspace.enc') continue; // Skip manifest & binary attachments
    if (method !== 0) throw new Error(`Unsupported ZIP method ${method} for workspace.enc.`);
    if (buf.readUInt32LE(localOffset) !== LOCAL_SIG) {
      throw new Error('Invalid .wpt ZIP database: corrupted local header for workspace.enc.');
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    return buf.subarray(start, start + compSize).toString('utf8');
  }
  throw new Error('Invalid .wpt ZIP database: workspace.enc entry not found.');
}

function decryptWpt(envelopeText, passphrase) {
  let env;
  try {
    env = JSON.parse(envelopeText);
  } catch {
    throw new Error('Invalid .wpt file: not valid JSON.');
  }
  if (
    env.magic !== 'WPT1' ||
    env.version !== 1 ||
    env.kdf !== 'PBKDF2-SHA256' ||
    env.cipher !== 'AES-256-GCM'
  ) {
    throw new Error('Invalid .wpt file: unsupported envelope header.');
  }
  const salt = Buffer.from(env.salt, 'base64');
  const iv = Buffer.from(env.iv, 'base64');
  const combined = Buffer.from(env.ciphertext, 'base64');
  if (combined.length < 16) {
    throw new Error('Invalid .wpt file: truncated ciphertext.');
  }
  const ciphertext = combined.subarray(0, combined.length - 16);
  const authTag = combined.subarray(combined.length - 16);

  const key = crypto.pbkdf2Sync(passphrase, salt, env.iterations, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  try {
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(plain);
  } catch {
    throw new Error('Decryption failed: wrong passphrase or tampered .wpt file.');
  }
}

function parseArgs(argv) {
  const opts = {
    file: null,
    week: null,
    range: null,
    project: null,
    format: 'markdown',
    stdinPassphrase: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--week') opts.week = argv[++i];
    else if (arg === '--range') opts.range = argv[++i];
    else if (arg === '--project') opts.project = argv[++i];
    else if (arg === '--format') opts.format = argv[++i];
    else if (arg === '--stdin-passphrase') opts.stdinPassphrase = true;
    else if (!opts.file) opts.file = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

async function readPassphraseFromStdin() {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    rl.once('line', (line) => {
      rl.close();
      resolve(line);
    });
    rl.once('close', () => resolve(''));
  });
}

function formatOutput(data, opts) {
  const [rangeStart, rangeEnd] = opts.range ? opts.range.split(':') : [null, null];
  const projFilter = opts.project ? opts.project.toLowerCase() : null;
  const keepProject = (item) => !projFilter || item.project.toLowerCase() === projFilter;

  const weekKeys = Object.keys(data.weeks || {})
    .sort()
    .filter((wk) => !opts.week || wk === opts.week);

  const resultWeeks = [];
  for (const weekKey of weekKeys) {
    const week = data.weeks[weekKey];
    const weeklyPlan = parseLines(week.rawWeeklyPlan, 'weekly').filter(keepProject);
    const days = {};
    const dayKeys = Object.keys(week.days || {}).sort();
    let planned = 0;
    let done = 0;
    let dropped = 0;
    let carried = 0;
    let adHoc = 0;

    for (const dk of dayKeys) {
      if (rangeStart && dk < rangeStart) continue;
      if (rangeEnd && dk > rangeEnd) continue;
      const d = week.days[dk];
      const plan = parseLines(d.rawPlan, 'plan').filter(keepProject);
      const eod = parseLines(d.rawEod, 'eod').filter(keepProject);
      for (const item of plan) {
        planned++;
        if (item.status === 'done') done++;
        else if (item.status === 'dropped') dropped++;
        else if (item.status === 'carried') carried++;
      }
      for (const item of eod) {
        if (item.status === 'done') adHoc++;
      }
      const notes = !projFilter && d.rawNotes ? String(d.rawNotes).trim() : '';
      if (plan.length > 0 || eod.length > 0 || notes) {
        days[dk] = notes ? { plan, eod, notes } : { plan, eod };
      }
    }

    const active = planned - dropped;
    const completionPct = active > 0 ? Math.round((done / active) * 100) : 0;
    resultWeeks.push({
      weekKey,
      eowReviewedAt: week.eowReviewedAt || null,
      weeklyPlan,
      days,
      stats: { planned, done, carried, dropped, adHoc, completionPct },
    });
  }

  if (opts.format === 'json') {
    return JSON.stringify(
      {
        app: 'workPlanntrack',
        schemaVersion: data.schemaVersion,
        updatedAt: data.meta?.updatedAt || null,
        weeks: resultWeeks,
      },
      null,
      2,
    );
  }

  const lines = ['# Work Cadence Export'];
  for (const w of resultWeeks) {
    lines.push('', `## ${w.weekKey}`);
    lines.push(
      `Planned: ${w.stats.done}/${w.stats.planned - w.stats.dropped} (${w.stats.completionPct}%) | Carry Fwd: ${w.stats.carried} | Ad-hoc EOD: ${w.stats.adHoc}`,
    );
    if (w.weeklyPlan.length > 0) {
      lines.push('', '### Weekly Plan');
      for (const item of w.weeklyPlan) {
        lines.push(`- ${statusToMark(item.status)} ${item.text}`);
      }
    }
    for (const [dk, day] of Object.entries(w.days)) {
      lines.push('', `### ${dk}`);
      if (day.plan.length > 0) {
        lines.push('#### Plan');
        for (const item of day.plan) {
          lines.push(`- ${statusToMark(item.status)} [${item.project}] ${item.text}`);
        }
      }
      if (day.eod.length > 0) {
        lines.push('#### EOD');
        for (const item of day.eod) {
          lines.push(`- ${statusToMark(item.status)} [${item.project}] ${item.text}`);
        }
      }
      if (day.notes) {
        lines.push('#### Notes / Highlights', day.notes);
      }
    }
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.file) {
    console.log(
      'Usage: WPT_PASSPHRASE="..." node tools/wpt-read.mjs <file.wpt> [--week YYYY-Www] [--range START:END] [--project prj1] [--format markdown|json] [--stdin-passphrase]',
    );
    process.exit(opts.help ? 0 : 1);
  }
  if (opts.format !== 'markdown' && opts.format !== 'json') {
    throw new Error(`Invalid --format "${opts.format}". Expected "markdown" or "json".`);
  }
  const passphrase = opts.stdinPassphrase
    ? await readPassphraseFromStdin()
    : process.env.WPT_PASSPHRASE || '';
  if (!passphrase) {
    throw new Error('Missing passphrase. Provide WPT_PASSPHRASE env var or --stdin-passphrase.');
  }
  const rawBuf = fs.readFileSync(opts.file);
  const isZip =
    rawBuf.length >= 4 &&
    rawBuf[0] === 0x50 &&
    rawBuf[1] === 0x4b &&
    rawBuf[2] === 0x03 &&
    rawBuf[3] === 0x04;
  const envelopeText = isZip ? extractWorkspaceEnvelopeFromZip(rawBuf) : rawBuf.toString('utf8');
  const data = decryptWpt(envelopeText, passphrase);
  process.stdout.write(formatOutput(data, opts));
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
