/**
 * Allowlist HTML sanitizer & structured text converters for MS-Word-like rich
 * product descriptions in E-Katalog. Works identically in Node.js (unit tests)
 * and the browser without needing unsafe raw HTML passthrough.
 */

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'span',
  'div',
]);

const STRIP_WITH_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'noscript',
  'template',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const RGB_COLOR_RE = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeStyleAttribute(rawStyle: string): string {
  if (!rawStyle) return '';
  const safeParts: string[] = [];
  for (const decl of rawStyle.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!val || /url\(|expression\(|javascript:/i.test(val)) continue;

    if (prop === 'color' || prop === 'background-color') {
      if (HEX_COLOR_RE.test(val) || RGB_COLOR_RE.test(val)) {
        safeParts.push(`${prop}:${val}`);
      }
    } else if (prop === 'font-weight' && (val === 'bold' || val === '600' || val === '700')) {
      safeParts.push(`font-weight:${val}`);
    } else if (prop === 'font-style' && val === 'italic') {
      safeParts.push('font-style:italic');
    } else if (prop === 'text-decoration' && val === 'underline') {
      safeParts.push('text-decoration:underline');
    }
  }
  return safeParts.join(';');
}

function sanitizeHtmlWithRegexTokenizer(rawHtml: string): string {
  // Remove comments first
  let cleaned = rawHtml.replace(/<!--[\s\S]*?-->/g, '');

  // Strip dangerous tags WITH their inner text content (script, style, svg, iframe...)
  for (const tag of STRIP_WITH_CONTENT_TAGS) {
    const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    cleaned = cleaned.replace(pairRe, '');
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(selfRe, '');
  }

  // Process remaining tags via an allowlist tokenizer
  return cleaned.replace(/<\/?([a-zA-Z0-9:-]+)([^>]*)>/g, (_full, rawTagName: string, rawAttrs: string) => {
    const isClosing = _full.startsWith('</');
    const tag = rawTagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }
    const normalizedTag = tag === 'div' ? 'p' : tag;
    if (normalizedTag === 'br') {
      return isClosing ? '' : '<br />';
    }
    if (isClosing) {
      return `</${normalizedTag}>`;
    }
    if (normalizedTag === 'span' && rawAttrs) {
      const styleMatch =
        rawAttrs.match(/\bstyle\s*=\s*"([^"]*)"/i) ||
        rawAttrs.match(/\bstyle\s*=\s*'([^']*)'/i);
      const safeStyle = styleMatch ? sanitizeStyleAttribute(styleMatch[1]) : '';
      return safeStyle ? `<span style="${safeStyle}">` : '<span>';
    }
    return `<${normalizedTag}>`;
  });
}

function sanitizeNodeInBrowser(node: Node): string {
  if (node.nodeType === 3) {
    return escapeHtmlText(node.textContent || '');
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (STRIP_WITH_CONTENT_TAGS.has(tag)) {
    return '';
  }

  const childrenHtml = Array.from(el.childNodes).map(sanitizeNodeInBrowser).join('');
  if (!ALLOWED_TAGS.has(tag)) {
    return childrenHtml;
  }

  const normalizedTag = tag === 'div' ? 'p' : tag;
  if (normalizedTag === 'br') {
    return '<br />';
  }
  if (normalizedTag === 'span') {
    const safeStyle = sanitizeStyleAttribute(el.getAttribute('style') || '');
    return safeStyle ? `<span style="${safeStyle}">${childrenHtml}</span>` : childrenHtml;
  }
  return `<${normalizedTag}>${childrenHtml}</${normalizedTag}>`;
}

/**
 * Strictly sanitizes rich HTML produced by RichTextDescriptionEditor.
 * Strips dangerous elements, event handlers, scripts, and unsafe styles.
 */
export function sanitizeRichHtml(rawHtml: string | undefined | null): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';

  // Plain-text fallback if there are no HTML tags
  if (!/<[a-zA-Z]/.test(trimmed)) {
    return plainTextToRichHtml(trimmed);
  }

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<div>${trimmed}</div>`, 'text/html');
      const root = doc.body.firstElementChild;
      if (root) {
        const sanitized = Array.from(root.childNodes).map(sanitizeNodeInBrowser).join('').trim();
        return sanitized;
      }
    } catch {
      // Fallback to tokenizer sanitizer
    }
  }

  return sanitizeHtmlWithRegexTokenizer(trimmed).trim();
}

export function plainTextToRichHtml(text: string | undefined | null): string {
  if (!text || typeof text !== 'string') return '';
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      continue;
    }
    const bulletMatch = trimmed.match(/^(?:[-•*]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${escapeHtmlText(bulletMatch[1])}</li>`);
    } else {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<p>${escapeHtmlText(trimmed)}</p>`);
    }
  }

  if (inList) {
    out.push('</ul>');
  }
  return out.join('');
}

export function richHtmlToPlainText(rawHtml: string | undefined | null): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  if (!/<[a-zA-Z]/.test(rawHtml)) {
    return rawHtml.trim();
  }
  const safe = sanitizeRichHtml(rawHtml);
  return decodeBasicEntities(
    safe
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/(?:p|h3|h4|li|ul|ol)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface RichStructuredLine {
  kind: 'heading' | 'bullet' | 'paragraph';
  text: string;
}

/**
 * Converts rich description HTML into structured blocks suitable for PDF brochures
 * and card previews while preserving headings & bullet structure cleanly.
 */
export function richHtmlToStructuredLines(
  rawHtml: string | undefined | null,
  plainFallback?: string
): RichStructuredLine[] {
  const source = (rawHtml || '').trim() ? sanitizeRichHtml(rawHtml) : plainTextToRichHtml(plainFallback || '');
  if (!source) return [];

  const blocks: RichStructuredLine[] = [];
  const blockRe = /<(h3|h4|li|p)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(source)) !== null) {
    if (match.index > lastIndex) {
      const stray = decodeBasicEntities(source.slice(lastIndex, match.index).replace(/<[^>]+>/g, '')).trim();
      if (stray) {
        blocks.push({ kind: 'paragraph', text: stray });
      }
    }
    const tag = match[1].toLowerCase();
    const inner = decodeBasicEntities(
      match[2]
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, '')
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (inner) {
      blocks.push({
        kind: tag === 'h3' || tag === 'h4' ? 'heading' : tag === 'li' ? 'bullet' : 'paragraph',
        text: inner,
      });
    }
    lastIndex = blockRe.lastIndex;
  }

  if (lastIndex < source.length) {
    const trailing = decodeBasicEntities(source.slice(lastIndex).replace(/<[^>]+>/g, '')).trim();
    if (trailing) {
      blocks.push({ kind: 'paragraph', text: trailing });
    }
  }

  return blocks;
}
