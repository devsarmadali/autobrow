/**
 * Safe DOM manipulation helpers with zero dynamic innerHTML assignments.
 * Complies with strict Mozilla AMO / Chrome Web Store static analysis (no UNSAFE_VAR_ASSIGNMENT)
 * while supporting both live DOM nodes and lightweight unit-test mocks.
 */

export interface RichSegment {
  text?: string;
  tag?: 'span' | 'b' | 'i' | 'br';
  style?: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * Clears all child nodes of an Element or ShadowRoot without using innerHTML.
 */
export function clearElement(el: Element | ShadowRoot | any | null | undefined): void {
  if (!el) return;
  if (typeof el.replaceChildren === 'function') {
    el.replaceChildren();
    return;
  }
  if (typeof el.removeChild === 'function') {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
    return;
  }
  if ('textContent' in el) {
    el.textContent = '';
  }
}

function segmentPlainText(segments: Array<string | RichSegment>): string {
  return segments
    .map((seg) => {
      if (typeof seg === 'string') return seg;
      if (seg.tag === 'br') return '\n';
      return seg.text || '';
    })
    .join('');
}

/**
 * Appends rich text/element segments safely into an Element via createElement/createTextNode.
 */
export function appendSegments(
  el: Element | any | null | undefined,
  segments: Array<string | RichSegment>
): void {
  if (!el || segments.length === 0) return;

  if (typeof el.appendChild !== 'function' || typeof document === 'undefined' || typeof document.createElement !== 'function') {
    const plain = segmentPlainText(segments);
    el.textContent = `${el.textContent || ''}${plain}`;
    return;
  }

  for (const seg of segments) {
    if (typeof seg === 'string') {
      if (typeof document.createTextNode === 'function') {
        el.appendChild(document.createTextNode(seg));
      } else {
        const span = document.createElement('span');
        span.textContent = seg;
        el.appendChild(span);
      }
      continue;
    }

    if (seg.tag === 'br') {
      el.appendChild(document.createElement('br'));
      continue;
    }

    const tag = seg.tag || (seg.bold ? 'b' : seg.italic ? 'i' : 'span');
    const node = document.createElement(tag);
    node.textContent = seg.text || '';
    if (seg.style) {
      if (typeof node.setAttribute === 'function') {
        node.setAttribute('style', seg.style);
      } else if (node.style) {
        node.style.cssText = seg.style;
      }
    }
    el.appendChild(node);
  }
}

/**
 * Replaces an element's contents with safely constructed text and inline element segments.
 */
export function renderSegments(
  el: Element | any | null | undefined,
  segments: Array<string | RichSegment>
): void {
  if (!el) return;

  if (typeof el.appendChild !== 'function' || typeof document === 'undefined' || typeof document.createElement !== 'function') {
    clearElement(el);
    el.textContent = segmentPlainText(segments);
    return;
  }

  clearElement(el);
  appendSegments(el, segments);
}

/**
 * Sets plain text with newline-to-<br> line breaks safely via DOM nodes (zero innerHTML).
 */
export function setMultilineText(el: Element | any | null | undefined, text: string): void {
  if (!el) return;
  const lines = String(text ?? '').split('\n');
  if (lines.length <= 1) {
    renderSegments(el, [lines[0] || '']);
    return;
  }
  const segments: Array<string | RichSegment> = [];
  lines.forEach((line, idx) => {
    if (idx > 0) segments.push({ tag: 'br' });
    if (line.length > 0) segments.push(line);
  });
  renderSegments(el, segments);
}
