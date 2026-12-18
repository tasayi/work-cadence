// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderMarkdownToElement } from '../../src/core/markdown';

describe('markdown renderer', () => {
  it('renders headings, formatting, lists, blockquote, code block, table, and safe links', () => {
    const md = [
      '# Highlight',
      '',
      'Shipped **v2** with *zero* downtime and `fast` sync.',
      '',
      '- item one',
      '- item two',
      '',
      '1. first',
      '2. second',
      '',
      '> Great team demo',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      '| Col | Val |',
      '| --- | --- |',
      '| A | 10 |',
      '',
      'Read [docs](https://example.com) and mail [team](mailto:team@example.com).',
    ].join('\n');

    const el = renderMarkdownToElement(md);
    expect(el.querySelector('h1')?.textContent).toBe('Highlight');
    expect(el.querySelector('strong')?.textContent).toBe('v2');
    expect(el.querySelector('em')?.textContent).toBe('zero');
    expect(el.querySelector('code')?.textContent).toBe('fast');
    expect(el.querySelectorAll('ul li')).toHaveLength(2);
    expect(el.querySelectorAll('ol li')).toHaveLength(2);
    expect(el.querySelector('blockquote')?.textContent).toBe('Great team demo');
    expect(el.querySelector('pre code')?.textContent).toBe('const x = 1;');
    expect(el.querySelector('table td')?.textContent).toBe('A');
    const links = el.querySelectorAll('a');
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toBe('https://example.com');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('escapes raw HTML and blocks javascript: URLs', () => {
    const el = renderMarkdownToElement(
      '<script>alert(1)</script> [click](javascript:alert(2)) <img src=x onerror=alert(3)>',
    );
    expect(el.querySelector('script')).toBeNull();
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('a')).toBeNull();
    expect(el.textContent).toContain('<script>alert(1)</script>');
    expect(el.textContent).toContain('click');
  });
});
