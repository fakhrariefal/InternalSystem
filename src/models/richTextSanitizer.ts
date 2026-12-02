/**
 * Allowlist-based HTML sanitizer & plain-text converter for product rich text descriptions.
 * Designed to prevent XSS while preserving formatting (bold, italic, underline, headers, lists, colors).
 */

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'h3',
  'h4',
  'h5',
  'ul',
  'ol',
  'li',
  'span',
]);

const ALLOWED_INLINE_COLORS = new Set([
  '#0b1b3a',
  '#1b5e99',
  '#0284c7',
  '#10b981',
  '#d97706',
  '#dc2626',
  '#475569',
  '#1e293b',
  'rgb(11, 27, 58)',
  'rgb(27, 94, 153)',
  'rgb(2, 132, 199)',
  'rgb(16, 185, 129)',
  'rgb(217, 119, 6)',
  'rgb(220, 38, 38)',
  'rgb(71, 85, 105)',
]);

/**
 * Sanitizes rich HTML string using an allowlist of tags and styles.
 * Strips script, iframe, object, on* handlers, and unsafe URLs.
 */
export function sanitizeRichHtml(rawHtml: string = ''): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';

  if (typeof DOMParser === 'undefined') {
    // Basic regex fallback for non-browser environments
    return trimmed
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
      .replace(/\son\w+="[^"]*"/gi, '')
      .replace(/\son\w+='[^']*'/gi, '');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'text/html');

  function cleanNode(node: Node): Node | null {
    if (node.nodeType === Node.TEXT_NODE) {
      return node;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tagName = el.tagName.toLowerCase();

      if (!ALLOWED_TAGS.has(tagName)) {
        // Tag is not allowed. Convert its children into fragment or text
        const fragment = document.createDocumentFragment();
        while (el.firstChild) {
          const cleanedChild = cleanNode(el.firstChild);
          if (cleanedChild) {
            fragment.appendChild(cleanedChild);
          } else {
            el.removeChild(el.firstChild);
          }
        }
        return fragment;
      }

      // Allowed tag. Create pristine element and copy only safe attributes
      const safeEl = document.createElement(tagName);

      if (tagName === 'span' || tagName === 'p' || tagName.startsWith('h')) {
        const color = el.style.color?.trim()?.toLowerCase();
        if (color && (ALLOWED_INLINE_COLORS.has(color) || /^#[0-9a-f]{3,6}$/i.test(color))) {
          safeEl.style.color = color;
        }
      }

      // Process children
      const childNodes = Array.from(el.childNodes);
      for (const child of childNodes) {
        const cleanedChild = cleanNode(child);
        if (cleanedChild) {
          safeEl.appendChild(cleanedChild);
        }
      }
      return safeEl;
    }
    return null;
  }

  const resultFragment = document.createDocumentFragment();
  Array.from(doc.body.childNodes).forEach((child) => {
    const cleaned = cleanNode(child);
    if (cleaned) {
      resultFragment.appendChild(cleaned);
    }
  });

  const container = document.createElement('div');
  container.appendChild(resultFragment);
  return container.innerHTML;
}

/**
 * Strips all HTML tags and collapses whitespace into single lines without merging block words.
 */
export function richHtmlToPlainText(html: string = ''): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return html
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const parser = new DOMParser();
  const withGaps = html
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '</$1> ')
    .replace(/<br\s*\/?>/gi, ' ');
  const doc = parser.parseFromString(withGaps, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/**
 * Extracts structured lines (e.g. for PDF export paragraphs or bullet items).
 */
export function richHtmlToStructuredLines(html: string = ''): string[] {
  if (!html) return [];
  if (typeof DOMParser === 'undefined') {
    return html
      .replace(/<li\b[^>]*>/gi, '• ')
      .split(/<\/(?:p|li|h[1-6]|div)>/gi)
      .map((s) => s.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean);
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const lines: string[] = [];

  const walker = (node: Node) => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'li') {
        const text = (el.textContent || '').trim();
        if (text) lines.push(`• ${text}`);
        return;
      }
      if (tag === 'p' || tag === 'h3' || tag === 'h4' || tag === 'h5') {
        const text = (el.textContent || '').trim();
        if (text) lines.push(text);
        return;
      }
    }
    node.childNodes.forEach(walker);
  };

  walker(doc.body);

  if (lines.length === 0) {
    const text = (doc.body.textContent || '').trim();
    if (text) lines.push(text);
  }

  return lines;
}
