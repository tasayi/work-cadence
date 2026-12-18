/**
 * Zero-dependency, XSS-safe Markdown-to-DOM renderer for Daily Notes & Highlights.
 * Supports: headings (#..######), paragraphs, bold (** or __), italic (* or _),
 * inline code (`code`), fenced code blocks (```), unordered/ordered lists,
 * blockquotes (>), horizontal rules (---), pipe tables, and safe links (http/https/mailto).
 */

function isSafeUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (/^(https?:|mailto:)/i.test(trimmed)) return true;
  if (trimmed.startsWith('#')) return true;
  return false;
}

function appendInline(parent: HTMLElement, text: string): void {
  // Ordered inline tokens: code, link, bold, italic
  const re =
    /(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*]+)\*\*|__([^_]+)__)|(\*([^*\n]+)\*|_([^_\n]+)_)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    if (match[1] !== undefined) {
      const code = document.createElement('code');
      code.textContent = match[2];
      parent.appendChild(code);
    } else if (match[3] !== undefined) {
      const label = match[4];
      const href = match[5];
      if (isSafeUrl(href)) {
        const a = document.createElement('a');
        a.textContent = label;
        a.setAttribute('href', href);
        if (/^https?:/i.test(href)) {
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
        }
        parent.appendChild(a);
      } else {
        parent.appendChild(document.createTextNode(label));
      }
    } else if (match[6] !== undefined) {
      const strong = document.createElement('strong');
      strong.textContent = match[7] ?? match[8] ?? '';
      parent.appendChild(strong);
    } else if (match[9] !== undefined) {
      const em = document.createElement('em');
      em.textContent = match[10] ?? match[11] ?? '';
      parent.appendChild(em);
    }
    lastIndex = re.lastIndex;
  }

  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

export function renderMarkdownToElement(markdown: string): HTMLElement {
  const container = document.createElement('div');
  container.className = 'md-preview';

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const pre = document.createElement('pre');
      pre.className = 'md-code-block';
      const code = document.createElement('code');
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      container.appendChild(document.createElement('hr'));
      i++;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(headingMatch[1].length, 6);
      const h = document.createElement(`h${level}`);
      appendInline(h, headingMatch[2]);
      container.appendChild(h);
      i++;
      continue;
    }

    // Pipe table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headerCells = splitTableRow(trimmed);
      const table = document.createElement('table');
      table.className = 'md-table';
      const thead = document.createElement('thead');
      const headTr = document.createElement('tr');
      for (const cell of headerCells) {
        const th = document.createElement('th');
        appendInline(th, cell);
        headTr.appendChild(th);
      }
      thead.appendChild(headTr);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|')) {
        const rowCells = splitTableRow(lines[i]);
        const tr = document.createElement('tr');
        for (let c = 0; c < headerCells.length; c++) {
          const td = document.createElement('td');
          appendInline(td, rowCells[c] ?? '');
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
        i++;
      }
      table.appendChild(tbody);
      container.appendChild(table);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const bq = document.createElement('blockquote');
      appendInline(bq, quoteLines.join(' '));
      container.appendChild(bq);
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const ul = document.createElement('ul');
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const li = document.createElement('li');
        appendInline(li, lines[i].trim().replace(/^[-*•]\s+/, ''));
        ul.appendChild(li);
        i++;
      }
      container.appendChild(ul);
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const ol = document.createElement('ol');
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        const li = document.createElement('li');
        appendInline(li, lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        ol.appendChild(li);
        i++;
      }
      container.appendChild(ol);
      continue;
    }

    // Paragraph (coalesce contiguous plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !/^(?:---+|\*\*\*+|___+)$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    const p = document.createElement('p');
    for (let idx = 0; idx < paraLines.length; idx++) {
      if (idx > 0) p.appendChild(document.createElement('br'));
      appendInline(p, paraLines[idx]);
    }
    container.appendChild(p);
  }

  return container;
}
