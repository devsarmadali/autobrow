import { ElementBlockRule, ElementBlockScope } from '../types/script';

export const ELEMENT_BLOCKER_STORAGE_KEY = 'autobrow_element_blocker_rules_v1';
export const ELEMENT_BLOCKER_DELETED_KEY = 'autobrow_element_blocker_deleted_v1';
export const ELEMENT_BLOCKER_STYLE_ID = 'autobrow-element-blocker-style';
export const ELEMENT_BLOCKER_PREVIEW_STYLE_ID = 'autobrow-element-blocker-preview-style';

/**
 * Returns true when a page URL supports cosmetic element blocking (HTTP, HTTPS, or local file:// pages,
 * excluding protected browser internal pages and extension stores).
 */
export function isBlockableUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol === 'file:') return true;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  if (hostname === 'chromewebstore.google.com' || hostname === 'addons.mozilla.org') {
    return false;
  }
  if (hostname === 'chrome.google.com' && pathname.startsWith('/webstore')) {
    return false;
  }
  if (hostname === 'microsoftedge.microsoft.com' && pathname.startsWith('/addons')) {
    return false;
  }
  return true;
}

const UUID_OR_NUMERIC_ID_RE =
  /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z_-]*\d{6,}[a-z0-9_-]*)$/i;
const TRANSIENT_CLASS_RE =
  /^(?:ng-|cdk-|p-|mat-|is-|has-|active$|focus$|focused$|hover$|open$|opened$|show$|showing$|selected$|disabled$|dirty$|touched$|pristine$|valid$|invalid$|pending$)/i;
const UNSAFE_CSS_RE = /[{}]|\/\*|\*\/|@import|<\/style/i;

/**
 * Validates and normalizes a CSS selector intended for element hiding.
 * Rejects CSS injection tokens ({, }, ;, comments, @import, </style) so rules remain strictly safe.
 */
export function sanitizeBlockSelector(raw: string): string {
  const collapsed = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return '';
  if (UNSAFE_CSS_RE.test(collapsed)) return '';
  // Reject trailing/embedded semicolons (rule termination) while letting attribute selectors stay intact
  if (collapsed.includes(';')) {
    // Allow semicolons only if inside quoted attribute values; otherwise reject
    const withoutQuotedStrings = collapsed.replace(/"[^"]*"|'[^']*'/g, '');
    if (withoutQuotedStrings.includes(';')) return '';
  }
  return collapsed;
}

/**
 * Computes normalized hostname + urlPattern for a chosen block scope from any HTTP(S) source URL.
 */
export function buildScopeTarget(
  sourceUrl: string,
  scope: ElementBlockScope
): { hostname: string; urlPattern: string } {
  if (scope === 'all_sites') {
    return { hostname: '*', urlPattern: '*' };
  }

  let parsed: URL | null = null;
  try {
    const trimmed = String(sourceUrl || '').trim();
    const withProto = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    parsed = new URL(withProto);
  } catch {
    parsed = null;
  }

  if (!parsed) {
    const cleaned = String(sourceUrl || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0];
    return {
      hostname: cleaned || '*',
      urlPattern: String(sourceUrl || '').trim() || '*',
    };
  }

  if (parsed.protocol === 'file:') {
    const filePattern = `file://${parsed.pathname}`;
    if (scope === 'domain') {
      return { hostname: 'local-file', urlPattern: 'local-file' };
    }
    return {
      hostname: 'local-file',
      urlPattern: scope === 'exact_url' ? parsed.href : filePattern,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const cleaned = String(sourceUrl || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0];
    return {
      hostname: cleaned || '*',
      urlPattern: String(sourceUrl || '').trim() || '*',
    };
  }

  const host = parsed.host.toLowerCase(); // includes :port when non-default
  if (scope === 'domain') {
    return { hostname: host, urlPattern: host };
  }
  if (scope === 'url_prefix') {
    return { hostname: host, urlPattern: `${parsed.origin}${parsed.pathname}` };
  }
  return { hostname: host, urlPattern: `${parsed.origin}${parsed.pathname}${parsed.search}` };
}

/**
 * Tests whether an enabled ElementBlockRule applies to the given tab/page URL.
 */
export function doesBlockRuleMatchUrl(rule: ElementBlockRule, rawUrl: string): boolean {
  if (!rule || !rawUrl) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (rule.scope === 'all_sites' || rule.urlPattern === '*') {
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'file:';
  }

  if (parsed.protocol === 'file:') {
    const filePrefix = `file://${parsed.pathname}`;
    if (rule.scope === 'domain') {
      const targetHost = String(rule.hostname || rule.urlPattern || '').trim().toLowerCase();
      return targetHost === 'local-file' || targetHost === '*';
    }
    if (rule.scope === 'url_prefix') {
      return parsed.href.startsWith(rule.urlPattern) || filePrefix.startsWith(rule.urlPattern);
    }
    if (rule.scope === 'exact_url') {
      return parsed.href === rule.urlPattern || filePrefix === rule.urlPattern;
    }
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const currentHost = parsed.host.toLowerCase();
  const currentHostname = parsed.hostname.toLowerCase();
  const fullPath = `${parsed.origin}${parsed.pathname}${parsed.search}`;

  if (rule.scope === 'domain') {
    const targetHost = String(rule.hostname || rule.urlPattern || '').trim().toLowerCase();
    if (!targetHost) return false;
    if (currentHost === targetHost) return true;
    // Only allow subdomain matching when target has no explicit port
    if (!targetHost.includes(':') && currentHostname.endsWith(`.${targetHost}`)) {
      return true;
    }
    return false;
  }

  if (rule.scope === 'url_prefix') {
    return fullPath.startsWith(rule.urlPattern);
  }

  if (rule.scope === 'exact_url') {
    return fullPath === rule.urlPattern;
  }

  return false;
}

/**
 * Compiles one independent CSS rule block per matching enabled selector so a bad selector
 * in one rule never invalidates other blocked elements on the page.
 */
export function buildElementBlockerCss(rules: ElementBlockRule[], currentUrl: string): string {
  if (!Array.isArray(rules) || rules.length === 0 || !currentUrl) return '';
  const blocks: string[] = [];
  const seenSelectors = new Set<string>();

  for (const rule of rules) {
    if (!rule || !rule.enabled) continue;
    if (!doesBlockRuleMatchUrl(rule, currentUrl)) continue;
    const selector = sanitizeBlockSelector(rule.selector);
    if (!selector || seenSelectors.has(selector)) continue;
    seenSelectors.add(selector);
    blocks.push(
      `${selector} { display: none !important; visibility: hidden !important; pointer-events: none !important; }`
    );
  }

  return blocks.join('\n');
}

/**
 * Injects or updates the lightweight element-blocker <style> tag safely via textContent (zero innerHTML).
 */
export function applyElementBlockerStyle(
  doc: Document,
  css: string,
  styleId: string = ELEMENT_BLOCKER_STYLE_ID
): void {
  if (!doc) return;
  const trimmed = String(css || '').trim();
  const existing = typeof doc.getElementById === 'function' ? doc.getElementById(styleId) : null;

  if (!trimmed) {
    existing?.remove?.();
    return;
  }

  const targetParent = doc.head || doc.documentElement || doc.body;
  if (!targetParent) return;

  if (existing) {
    if (existing.textContent !== trimmed) {
      existing.textContent = trimmed;
    }
    return;
  }

  const styleEl = doc.createElement('style');
  styleEl.id = styleId;
  styleEl.setAttribute('type', 'text/css');
  styleEl.textContent = trimmed;
  targetParent.appendChild(styleEl);
}

/**
 * Removes any injected blocker <style> element immediately when disabled or emptied.
 */
export function removeElementBlockerStyle(
  doc: Document,
  styleId: string = ELEMENT_BLOCKER_STYLE_ID
): void {
  if (!doc || typeof doc.getElementById !== 'function') return;
  doc.getElementById(styleId)?.remove?.();
}

function escapeCssIdent(ident: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(ident);
  }
  return String(ident).replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function escapeAttrVal(val: string): string {
  return String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function countSelectorMatches(doc: Document, selector: string): number {
  try {
    return doc.querySelectorAll(selector).length;
  } catch {
    return -1;
  }
}

function isSimpleValidClass(cls: string): boolean {
  if (!cls || cls.length > 48) return false;
  if (cls.includes(':') || cls.includes('[') || cls.includes(']') || cls.includes('/') || cls.includes('!')) {
    return false;
  }
  if (TRANSIENT_CLASS_RE.test(cls)) return false;
  // Skip CSS-in-JS random short/hash tokens like css-1abc23d or sc-xyz123
  if (/^(?:css|sc|jss|emotion)-[a-z0-9]{5,}$/i.test(cls)) return false;
  return /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls);
}

/**
 * Generates a concise, stable CSS selector tailored for element hiding (uBlock-style cosmetic filter).
 */
export function generateBlockSelector(el: Element): string {
  if (!el || !el.tagName) return '';
  const doc = el.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const tag = el.tagName.toLowerCase();

  // 1. Prefer stable unique ID
  const id = (el.id || '').trim();
  if (id && !UUID_OR_NUMERIC_ID_RE.test(id)) {
    const idSel = `#${escapeCssIdent(id)}`;
    if (!doc || countSelectorMatches(doc, idSel) === 1) {
      return idSel;
    }
  }

  // 2. Semantic attributes if unique on page
  for (const attr of ['data-testid', 'data-ad-slot', 'data-ad-unit', 'aria-label', 'name']) {
    const val = (el.getAttribute?.(attr) || '').trim();
    if (val && val.length <= 80 && !val.includes('\n')) {
      const attrSel = `${tag}[${attr}="${escapeAttrVal(val)}"]`;
      if (!doc || countSelectorMatches(doc, attrSel) === 1) {
        return attrSel;
      }
    }
  }

  // 3. Build compact ancestor-scoped path (up to 4 segments)
  const segments: string[] = [];
  let cur: Element | null = el;
  let depth = 0;

  while (cur && cur.nodeType === 1 && depth < 4) {
    const curTag = cur.tagName.toLowerCase();
    if (curTag === 'html' || curTag === 'body') break;

    const curId = (cur.id || '').trim();
    if (curId && !UUID_OR_NUMERIC_ID_RE.test(curId) && depth > 0) {
      segments.unshift(`#${escapeCssIdent(curId)}`);
      break;
    }

    const classes = Array.from(cur.classList || []).filter(isSimpleValidClass).slice(0, 2);
    let seg = curTag + (classes.length > 0 ? '.' + classes.map(escapeCssIdent).join('.') : '');

    // Add :nth-of-type when siblings share tag + class signature
    const parent = cur.parentElement;
    if (parent) {
      const sameTagSiblings = Array.from(parent.children).filter(
        (child) => child.tagName === cur!.tagName
      );
      if (sameTagSiblings.length > 1) {
        const idx = sameTagSiblings.indexOf(cur) + 1;
        if (idx > 0 && (!classes.length || sameTagSiblings.some((s) => s !== cur && classes.every((c) => s.classList?.contains(c))))) {
          seg += `:nth-of-type(${idx})`;
        }
      }
    }

    segments.unshift(seg);

    if (doc) {
      const candidate = segments.join(' > ');
      if (countSelectorMatches(doc, candidate) === 1) {
        return candidate;
      }
    }

    cur = cur.parentElement;
    depth++;
  }

  const finalSelector = segments.join(' > ') || tag;
  return sanitizeBlockSelector(finalSelector) || tag;
}

/**
 * Produces a short readable label describing a picked DOM element for the Blocker Manager UI.
 */
export function describeElementForRule(el: Element): string {
  if (!el || !el.tagName) return 'Blocked element';
  const tag = el.tagName.toLowerCase();
  const id = (el.id || '').trim();
  const aria = (el.getAttribute?.('aria-label') || '').trim();
  const alt = (el.getAttribute?.('alt') || '').trim();
  const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
  const snippet = (aria || alt || txt).slice(0, 40);
  const head = id ? `${tag}#${id}` : tag;
  return snippet ? `${head} · ${snippet}` : head;
}

/**
 * Smart-merges local and remote element blocker rules by ID + updatedAt while honoring deletions.
 */
export function mergeElementBlockRules(
  local: ElementBlockRule[],
  remote: ElementBlockRule[] | undefined,
  mergedDeleted: Record<string, number>,
  mergeMode: 'smart_merge' | 'replace' = 'smart_merge'
): ElementBlockRule[] {
  const incoming = Array.isArray(remote) ? remote : [];
  if (mergeMode === 'replace') {
    return incoming.filter((r) => {
      if (!r?.id) return false;
      const deletedAt = mergedDeleted[r.id];
      return !(deletedAt && deletedAt >= (r.updatedAt || 0));
    });
  }

  const byId = new Map<string, ElementBlockRule>();

  for (const lr of Array.isArray(local) ? local : []) {
    if (!lr?.id) continue;
    const deletedAt = mergedDeleted[lr.id];
    if (deletedAt && deletedAt >= (lr.updatedAt || 0)) continue;
    byId.set(lr.id, lr);
  }

  for (const rr of incoming) {
    if (!rr?.id) continue;
    const deletedAt = mergedDeleted[rr.id];
    if (deletedAt && deletedAt >= (rr.updatedAt || 0)) continue;
    const prev = byId.get(rr.id);
    if (!prev || (rr.updatedAt || 0) >= (prev.updatedAt || 0)) {
      byId.set(rr.id, rr);
    }
  }

  return Array.from(byId.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
