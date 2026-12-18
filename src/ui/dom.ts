export type Child = Node | string | number | null | undefined | false;

interface ElementAttrs {
  class?: string;
  title?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  name?: string;
  id?: string;
  rows?: string;
  checked?: boolean;
  disabled?: boolean;
  selected?: boolean;
  'aria-label'?: string;
  'aria-expanded'?: string;
  'data-testid'?: string;
  'data-focus-key'?: string;
  on?: Record<string, (ev: Event) => void>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: ElementAttrs | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'on' && typeof v === 'object') {
        for (const [event, handler] of Object.entries(v as Record<string, (ev: Event) => void>)) {
          node.addEventListener(event, handler);
        }
      } else if (k === 'checked' && node instanceof HTMLInputElement) {
        node.checked = Boolean(v);
      } else if (k === 'disabled' && 'disabled' in node) {
        (node as HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement).disabled = Boolean(v);
      } else if (k === 'selected' && node instanceof HTMLOptionElement) {
        node.selected = Boolean(v);
      } else if (k === 'value' && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement)) {
        node.value = String(v);
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  return node;
}

export function svgIcon(pathD: string, size = 14): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', pathD);
  svg.appendChild(path);
  return svg;
}

export const icons = {
  chevronLeft: () => svgIcon('M15 18l-6-6 6-6', 14),
  chevronRight: () => svgIcon('M9 18l6-6-6-6', 14),
  calendar: () => svgIcon('M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 14),
  lock: () => svgIcon('M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z', 13),
  sun: () => svgIcon('M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 14),
  moon: () => svgIcon('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z', 14),
  arrowRight: () => svgIcon('M5 12h14M13 5l7 7-7 7', 12),
  copy: () => svgIcon('M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1', 12),
  paste: () => svgIcon('M9 3h6v3H9zM5 5h4M15 5h4v16H5V5z', 13),
};

export const BRAND_NAME = 'Work Cadence';
export const BRAND_TAGLINE = 'Weekly-to-daily work rhythm, effortlessly tracked.';

let brandSvgSeq = 0;

/** Inline SVG mark: Concept B — Carry-Forward Arc looping into a completion check. */
export function brandLogoSvg(size = 26): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const uid = ++brandSvgSeq;
  const g1Id = `wc-arc-${uid}`;
  const g2Id = `wc-chk-${uid}`;

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('class', 'brand-logo');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(ns, 'defs');
  const makeGrad = (id: string, x1: string, y1: string, x2: string, y2: string, c1: string, c2: string) => {
    const g = document.createElementNS(ns, 'linearGradient');
    g.setAttribute('id', id);
    g.setAttribute('x1', x1);
    g.setAttribute('y1', y1);
    g.setAttribute('x2', x2);
    g.setAttribute('y2', y2);
    g.setAttribute('gradientUnits', 'userSpaceOnUse');
    const s1 = document.createElementNS(ns, 'stop');
    s1.setAttribute('offset', '0%');
    s1.setAttribute('stop-color', c1);
    const s2 = document.createElementNS(ns, 'stop');
    s2.setAttribute('offset', '100%');
    s2.setAttribute('stop-color', c2);
    g.append(s1, s2);
    return g;
  };

  defs.appendChild(makeGrad(g1Id, '6', '10', '40', '38', '#6366f1', '#2563eb'));
  defs.appendChild(makeGrad(g2Id, '16', '12', '42', '36', '#0d9488', '#10b981'));
  svg.appendChild(defs);

  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('x', '2');
  bg.setAttribute('y', '2');
  bg.setAttribute('width', '44');
  bg.setAttribute('height', '44');
  bg.setAttribute('rx', '12');
  bg.setAttribute('fill', '#181f33');
  svg.appendChild(bg);

  const makePath = (d: string, stroke: string, width: string, join?: string) => {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('stroke', stroke);
    p.setAttribute('stroke-width', width);
    p.setAttribute('stroke-linecap', 'round');
    if (join) p.setAttribute('stroke-linejoin', join);
    return p;
  };

  svg.appendChild(makePath('M11 26C11 17.7 17.4 11.5 25.5 11.5C30.4 11.5 34.7 13.7 37.2 17.3', `url(#${g1Id})`, '5.5'));
  svg.appendChild(makePath('M31.5 16.5L37.6 17.8L36.2 11.5', '#60a5fa', '3.6', 'round'));
  svg.appendChild(makePath('M14.5 29.5L21.5 36.2L36.5 22.8', `url(#${g2Id})`, '5.5', 'round'));

  return svg;
}

export function projectToneClass(project: string): string {
  const key = project.trim().toLowerCase();
  if (!key || key === 'general' || key === 'weekly') return 'proj-tone-0';
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % 6;
  return `proj-tone-${idx}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
