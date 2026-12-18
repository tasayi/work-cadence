import { formatWeekKey, getWeekDates, parseWeekKey } from './calendar';
import type { ParsedItem, ParsedLine, SectionMode, TaskStatus } from './types';

export interface ParsedSection {
  lines: ParsedLine[];
  items: ParsedItem[];
  normalizedMarkdown: string;
}

export interface QuickImportResult {
  detectedWeekNumber: number | null;
  targetWeekKey: string;
  rawWeeklyPlan: string;
  days: Record<string, { rawPlan: string; rawEod: string }>;
}

const CHECKBOX_RE = /^\s*(?:[-*•]\s+)?\[([ xX>\-])\]\s*(.*)$/;
const BULLET_RE = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/;
const MD_HEADING_RE = /^#{1,4}\s+(.+?)\s*$/;
const STANDALONE_PROJECT_RE = /^(?:prj|proj|project)(?:[\s_-]*[a-zA-Z0-9]+)?$/i;
const INLINE_PROJECT_RE = /\b((?:prj|proj)\s*[-_]?\d+|(?:prj|proj)[-_][a-zA-Z0-9]+|project\s*[-_]?\d+)\b/i;
const HASH_TAG_RE = /#([a-zA-Z][a-zA-Z0-9_-]*)/;
const TRAILING_ASSIGNEE_RE = /\s-\s+([a-zA-Z][a-zA-Z0-9._-]*(?:\s*,\s*[a-zA-Z][a-zA-Z0-9._-]*)*)\s*$/;
const INLINE_MENTION_RE = /@([a-zA-Z][a-zA-Z0-9._-]*)/g;
const PAREN_HINT_RE = /^\([^()]{3,80}\)$/;

const WEEKDAY_INDEX: Record<string, number> = {
  monday: 0,
  mon: 0,
  tuesday: 1,
  tue: 1,
  tues: 1,
  wednesday: 2,
  wed: 2,
  thursday: 3,
  thu: 3,
  thur: 3,
  thurs: 3,
  friday: 4,
  fri: 4,
  saturday: 5,
  sat: 5,
  sunday: 6,
  sun: 6,
};

export function statusToSymbol(status: TaskStatus): string {
  switch (status) {
    case 'done':
      return 'x';
    case 'carried':
      return '>';
    case 'dropped':
      return '-';
    case 'pending':
    default:
      return ' ';
  }
}

export function symbolToStatus(symbol: string): TaskStatus {
  const s = symbol.toLowerCase();
  if (s === 'x') return 'done';
  if (s === '>') return 'carried';
  if (s === '-') return 'dropped';
  return 'pending';
}

export function defaultStatusForMode(mode: SectionMode): TaskStatus {
  return mode === 'eod' ? 'done' : 'pending';
}

export function normalizeProjectLabel(raw: string): string {
  return raw
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/:+$/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function detectProjectHeader(trimmed: string): string | null {
  if (!trimmed) return null;
  if (CHECKBOX_RE.test(trimmed) || BULLET_RE.test(trimmed)) return null;

  const headingMatch = MD_HEADING_RE.exec(trimmed);
  if (headingMatch) {
    return normalizeProjectLabel(headingMatch[1]);
  }

  if (STANDALONE_PROJECT_RE.test(trimmed)) {
    return normalizeProjectLabel(trimmed);
  }

  // Short standalone label ending with ":" (e.g. "Hiring:", "Vendor Sync:")
  if (trimmed.endsWith(':') && trimmed.length <= 42 && !/[.?!]/.test(trimmed)) {
    const label = trimmed.slice(0, -1).trim();
    if (label && label.split(/\s+/).length <= 4) {
      return label.toLowerCase().replace(/\s+/g, '-');
    }
  }

  // Standalone #project tag on its own line
  if (/^#[a-zA-Z][a-zA-Z0-9_-]*$/.test(trimmed)) {
    return trimmed.slice(1).toLowerCase();
  }

  return null;
}

export function detectInlineProject(text: string): string | null {
  const hashMatch = HASH_TAG_RE.exec(text);
  if (hashMatch) return hashMatch[1].toLowerCase();

  const projMatch = INLINE_PROJECT_RE.exec(text);
  if (projMatch) return normalizeProjectLabel(projMatch[1]);

  return null;
}

export function extractAssignees(text: string): string[] {
  const seen = new Map<string, string>();

  const trailingMatch = TRAILING_ASSIGNEE_RE.exec(text);
  if (trailingMatch) {
    const parts = trailingMatch[1].split(',');
    for (const part of parts) {
      const cleaned = part.trim();
      if (cleaned) {
        const key = cleaned.toLowerCase();
        if (!seen.has(key)) seen.set(key, cleaned);
      }
    }
  }

  INLINE_MENTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_MENTION_RE.exec(text)) !== null) {
    const cleaned = m[1].trim();
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) seen.set(key, cleaned);
  }

  return Array.from(seen.values());
}

export function formatCheckboxLine(status: TaskStatus, text: string): string {
  return `- [${statusToSymbol(status)}] ${text.trim()}`;
}

export function parseSection(
  rawText: string,
  options: { mode: SectionMode; weekKey: string; dateKey?: string },
): ParsedSection {
  const { mode, weekKey, dateKey } = options;
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  const lines: ParsedLine[] = [];
  const items: ParsedItem[] = [];
  const normalizedOut: string[] = [];

  let currentProject = mode === 'weekly' ? 'weekly' : 'general';

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      lines.push({ lineIndex: i, kind: 'blank', rawLine, text: '' });
      normalizedOut.push('');
      continue;
    }

    // Explicit note line ("> comment" or "// comment") or parenthetical hint like "(check the completed)"
    if (trimmed.startsWith('> ') || trimmed.startsWith('// ')) {
      lines.push({ lineIndex: i, kind: 'note', rawLine, text: trimmed });
      normalizedOut.push(trimmed);
      continue;
    }
    if (mode === 'eod' && PAREN_HINT_RE.test(trimmed)) {
      lines.push({ lineIndex: i, kind: 'note', rawLine, text: trimmed });
      normalizedOut.push(trimmed);
      continue;
    }

    // Project headings supported in Plan and Weekly Plan
    if (mode === 'plan' || mode === 'weekly') {
      const projHeader = detectProjectHeader(trimmed);
      if (projHeader) {
        currentProject = projHeader;
        lines.push({
          lineIndex: i,
          kind: 'project_header',
          rawLine,
          text: trimmed.replace(/^#+\s*/, ''),
          project: projHeader,
        });
        normalizedOut.push(trimmed);
        continue;
      }
    }

    let status: TaskStatus = defaultStatusForMode(mode);
    let text = trimmed;

    const cbMatch = CHECKBOX_RE.exec(rawLine);
    if (cbMatch) {
      status = symbolToStatus(cbMatch[1]);
      text = cbMatch[2].trim();
    } else {
      const bulletMatch = BULLET_RE.exec(rawLine);
      if (bulletMatch) {
        text = bulletMatch[1].trim();
      }
    }

    if (!text) {
      lines.push({ lineIndex: i, kind: 'blank', rawLine, text: '' });
      normalizedOut.push('');
      continue;
    }

    const inlineProj = detectInlineProject(text);
    const project =
      mode === 'eod' ? inlineProj ?? 'general' : inlineProj ?? currentProject;

    const assignees = extractAssignees(text);
    const scope = dateKey ? `${weekKey}:${dateKey}` : weekKey;
    const id = `${mode}:${scope}:${i}`;

    lines.push({
      lineIndex: i,
      kind: 'task',
      rawLine,
      text,
      status,
      project,
      assignees,
    });

    items.push({
      id,
      lineIndex: i,
      rawLine,
      text,
      status,
      project,
      assignees,
      isAdHoc: mode === 'eod',
      source: mode,
      weekKey,
      dateKey,
    });

    normalizedOut.push(formatCheckboxLine(status, text));
  }

  return {
    lines,
    items,
    normalizedMarkdown: normalizedOut.join('\n'),
  };
}

export function normalizeSectionMarkdown(rawText: string, mode: SectionMode): string {
  return parseSection(rawText, { mode, weekKey: '0000-W01' }).normalizedMarkdown;
}

export function setLineStatus(
  rawText: string,
  lineIndex: number,
  nextStatus: TaskStatus,
  mode: SectionMode,
): string {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  if (lineIndex < 0 || lineIndex >= rawLines.length) return rawText;

  const line = rawLines[lineIndex];
  const trimmed = line.trim();
  if (!trimmed) return rawText;

  const leadingIndent = line.slice(0, line.length - line.trimStart().length);
  const cbMatch = CHECKBOX_RE.exec(line);
  let body = trimmed;
  if (cbMatch) {
    body = cbMatch[2].trim();
  } else {
    const bulletMatch = BULLET_RE.exec(line);
    if (bulletMatch) {
      body = bulletMatch[1].trim();
    } else if ((mode === 'plan' || mode === 'weekly') && detectProjectHeader(trimmed)) {
      return rawText;
    }
  }

  rawLines[lineIndex] = `${leadingIndent}${formatCheckboxLine(nextStatus, body)}`;
  return rawLines.join('\n');
}

export function updateLineText(
  rawText: string,
  lineIndex: number,
  newText: string,
  mode: SectionMode,
): string {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  if (lineIndex < 0 || lineIndex >= rawLines.length) return rawText;

  const line = rawLines[lineIndex];
  const cbMatch = CHECKBOX_RE.exec(line);
  const status = cbMatch ? symbolToStatus(cbMatch[1]) : defaultStatusForMode(mode);
  const cleaned = newText.trim();
  if (!cleaned) {
    rawLines.splice(lineIndex, 1);
    return rawLines.join('\n');
  }
  rawLines[lineIndex] = formatCheckboxLine(status, cleaned);
  return rawLines.join('\n');
}

export function formatProjectHeadingLine(heading: string): string {
  const cleaned = heading.trim().replace(/:+$/, '').trim();
  if (!cleaned) return '';
  if (detectProjectHeader(cleaned)) return cleaned;
  return `${cleaned}:`;
}

export function appendHeadingToSection(
  rawText: string,
  heading: string,
): { rawText: string; project: string; added: boolean } {
  const line = formatProjectHeadingLine(heading);
  const project = detectProjectHeader(line);
  if (!line || !project) {
    return { rawText, project: '', added: false };
  }

  const normalizedBase = rawText.replace(/\r\n/g, '\n');
  const rawLines = normalizedBase.trim() ? normalizedBase.split('\n') : [];

  for (const existing of rawLines) {
    if (detectProjectHeader(existing.trim()) === project) {
      return { rawText: normalizedBase, project, added: false };
    }
  }

  while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) {
    rawLines.pop();
  }
  rawLines.push(line);
  return { rawText: rawLines.join('\n'), project, added: true };
}

export function appendTaskToSection(
  rawText: string,
  taskText: string,
  options: { mode: SectionMode; project?: string; status?: TaskStatus },
): string {
  const cleaned = taskText.trim();
  if (!cleaned) return rawText;

  const status = options.status ?? defaultStatusForMode(options.mode);
  const formatted = formatCheckboxLine(status, cleaned);
  const normalizedBase = rawText.replace(/\r\n/g, '\n');

  if (!normalizedBase.trim()) {
    if (
      (options.mode === 'plan' || options.mode === 'weekly') &&
      options.project &&
      options.project !== 'general' &&
      options.project !== 'weekly'
    ) {
      return `${formatProjectHeadingLine(options.project)}\n${formatted}`;
    }
    return formatted;
  }

  const rawLines = normalizedBase.split('\n');
  const targetProject = options.project ? normalizeProjectLabel(options.project) : null;

  if (
    (options.mode === 'plan' || options.mode === 'weekly') &&
    targetProject &&
    targetProject !== 'general' &&
    targetProject !== 'weekly'
  ) {
    // Check if heading already exists
    let headingIdx = -1;
    for (let i = 0; i < rawLines.length; i++) {
      const detected = detectProjectHeader(rawLines[i].trim());
      if (detected === targetProject) {
        headingIdx = i;
        break;
      }
    }

    if (headingIdx >= 0) {
      let insertIdx = headingIdx + 1;
      while (insertIdx < rawLines.length) {
        const t = rawLines[insertIdx].trim();
        if (detectProjectHeader(t)) break;
        insertIdx++;
      }
      // Trim trailing blank lines right before next header so items stay grouped tightly
      while (insertIdx > headingIdx + 1 && !rawLines[insertIdx - 1].trim()) {
        insertIdx--;
      }
      rawLines.splice(insertIdx, 0, formatted);
      return rawLines.join('\n');
    }

    // Append new project section
    while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) {
      rawLines.pop();
    }
    rawLines.push(formatProjectHeadingLine(options.project ?? targetProject), formatted);
    return rawLines.join('\n');
  }

  while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) {
    rawLines.pop();
  }
  rawLines.push(formatted);
  return rawLines.join('\n');
}

export function parseQuickImport(rawPaste: string, fallbackWeekKey: string): QuickImportResult {
  const lines = rawPaste.replace(/\r\n/g, '\n').split('\n');
  let detectedWeekNumber: number | null = null;
  let targetWeekKey = fallbackWeekKey;

  const weeklyLines: string[] = [];
  const dayBuffers = new Map<number, { plan: string[]; eod: string[] }>();

  let currentDayIdx: number | null = null;
  let currentSubSection: 'weekly' | 'plan' | 'eod' = 'weekly';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Detect "week 51" or "W51"
    const weekMatch = /^(?:week|w)\s*[-_]?\s*(\d{1,2})\b/i.exec(trimmed);
    if (weekMatch && currentDayIdx === null && weeklyLines.length === 0) {
      const wn = Number(weekMatch[1]);
      if (wn >= 1 && wn <= 53) {
        detectedWeekNumber = wn;
        const { isoYear } = parseWeekKey(fallbackWeekKey);
        try {
          targetWeekKey = formatWeekKey(isoYear, wn);
        } catch {
          targetWeekKey = fallbackWeekKey;
        }
        currentSubSection = 'weekly';
        continue;
      }
    }

    // Detect day heading ("monday", "Monday:", "mon")
    const dayToken = trimmed.toLowerCase().replace(/:+$/, '').trim();
    if (dayToken in WEEKDAY_INDEX) {
      currentDayIdx = WEEKDAY_INDEX[dayToken];
      currentSubSection = 'plan';
      if (!dayBuffers.has(currentDayIdx)) {
        dayBuffers.set(currentDayIdx, { plan: [], eod: [] });
      }
      continue;
    }

    // Detect "Plan" / "EOD" sub-section header inside a day
    if (currentDayIdx !== null) {
      const secToken = trimmed.toLowerCase().replace(/:+$/, '').trim();
      if (secToken === 'plan' || secToken === 'plans') {
        currentSubSection = 'plan';
        continue;
      }
      if (secToken === 'eod' || secToken === 'end of day') {
        currentSubSection = 'eod';
        continue;
      }
    }

    if (currentDayIdx === null) {
      const cbMatch = CHECKBOX_RE.exec(trimmed);
      if (cbMatch) {
        weeklyLines.push(formatCheckboxLine(symbolToStatus(cbMatch[1]), cbMatch[2]));
      } else {
        const bulletMatch = BULLET_RE.exec(trimmed);
        weeklyLines.push(formatCheckboxLine('pending', bulletMatch ? bulletMatch[1] : trimmed));
      }
    } else {
      const buf = dayBuffers.get(currentDayIdx)!;
      if (currentSubSection === 'plan') {
        const proj = detectProjectHeader(trimmed);
        if (proj) {
          buf.plan.push(trimmed);
        } else {
          const cbMatch = CHECKBOX_RE.exec(trimmed);
          if (cbMatch) {
            buf.plan.push(formatCheckboxLine(symbolToStatus(cbMatch[1]), cbMatch[2]));
          } else {
            const bulletMatch = BULLET_RE.exec(trimmed);
            buf.plan.push(formatCheckboxLine('pending', bulletMatch ? bulletMatch[1] : trimmed));
          }
        }
      } else {
        if (PAREN_HINT_RE.test(trimmed)) {
          continue;
        }
        const cbMatch = CHECKBOX_RE.exec(trimmed);
        if (cbMatch) {
          buf.eod.push(formatCheckboxLine(symbolToStatus(cbMatch[1]), cbMatch[2]));
        } else {
          const bulletMatch = BULLET_RE.exec(trimmed);
          buf.eod.push(formatCheckboxLine('done', bulletMatch ? bulletMatch[1] : trimmed));
        }
      }
    }
  }

  const weekDates = getWeekDates(targetWeekKey, true);
  const days: Record<string, { rawPlan: string; rawEod: string }> = {};
  for (const [dayIdx, buf] of dayBuffers.entries()) {
    const dateKey = weekDates[dayIdx];
    days[dateKey] = {
      rawPlan: buf.plan.join('\n'),
      rawEod: buf.eod.join('\n'),
    };
  }

  return {
    detectedWeekNumber,
    targetWeekKey,
    rawWeeklyPlan: weeklyLines.join('\n'),
    days,
  };
}
