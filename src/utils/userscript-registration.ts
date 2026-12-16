import { UserScript } from '../types/script';
import { matchPatternToRegExp, parseIncludeExcludeRule } from './matcher';
import { sanitizeScriptCode } from './security';
import { buildUserScriptRuntimeHeader } from './userscript-polyfill';

export const USERSCRIPTS_STATUS_STORAGE_KEY = 'autobrow_userscripts_status';

export interface UserScriptsSyncStatus {
  available: boolean;
  registeredCount: number;
  totalEnabled: number;
  failedScripts: Array<{ id: string; name: string; error: string }>;
  error?: string;
  updatedAt: number;
}

const STRICT_CHROME_MATCH_REGEX = /^(\*|https?|ftp|file):\/\/(\*|(?:\*\.)?[^/*?:]+|)\/([^?#]*)$/i;

/**
 * Converts a Tampermonkey/Violentmonkey @match or @include pattern into a valid
 * Chrome WebExtension `userScripts` match pattern (stripping ports & queries, which
 * Chrome forbids in `matches` and matches against full URLs at runtime instead).
 */
export function toChromeMatchPattern(rawPattern: string): string | null {
  if (!rawPattern || typeof rawPattern !== 'string') return null;
  const trimmed = rawPattern.trim();
  if (!trimmed) return null;

  if (trimmed === '<all_urls>' || trimmed === '*' || trimmed === '*://*/*') {
    return '<all_urls>';
  }

  // Regex @include rule like /https:\/\/example\.com\/.*/i
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
    return '<all_urls>';
  }

  // Scheme wildcard or glob without scheme (e.g. "example.com/*")
  if (!trimmed.includes('://')) {
    return '<all_urls>';
  }

  const parts = trimmed.match(/^(\*|https?|ftp|file):\/\/([^/?#]*)(.*)$/i);
  if (!parts) {
    return '<all_urls>';
  }

  const scheme = parts[1].toLowerCase();
  const rawHost = parts[2] || '';
  const rawRest = parts[3] || '';

  // Strip `:port` or `:*` from host (preserving IPv6 brackets)
  let host = rawHost.startsWith('[')
    ? rawHost.replace(/(\]):(?:\d+|\*)$/, '$1')
    : rawHost.replace(/:(?:\d+|\*)$/, '');

  if (scheme !== 'file' && !host) {
    return null;
  }

  // Chrome only supports `*` or `*.domain` wildcards in host (no mid-host wildcards)
  if (host.includes('*')) {
    const isWildcardSubdomain = host.startsWith('*.') && !host.slice(2).includes('*');
    if (host !== '*' && !isWildcardSubdomain) {
      host = '*';
    }
  }

  // Normalize path and strip ?query / #hash (enforced by runtime URL guard)
  let pathPart = rawRest;
  const queryOrHashIdx = pathPart.search(/[?#]/);
  if (queryOrHashIdx !== -1) {
    const beforeQuery = pathPart.slice(0, queryOrHashIdx);
    pathPart = `${beforeQuery}*`;
  }

  if (!pathPart) {
    pathPart = '/*';
  } else if (!pathPart.startsWith('/')) {
    pathPart = `/${pathPart}`;
  }

  return `${scheme}://${host}${pathPart}`;
}

/**
 * Builds deduplicated Chrome-compatible match patterns combining both `@match` and `@include`.
 */
export function buildChromeMatchPatterns(
  script: Pick<UserScript, 'matches' | 'includes'>
): string[] {
  const combined = [...(script.matches || []), ...(script.includes || [])];
  const mapped: string[] = [];

  for (const raw of combined) {
    const pattern = toChromeMatchPattern(raw);
    if (pattern) mapped.push(pattern);
  }

  const unique = Array.from(new Set(mapped));
  if (unique.length === 0 || unique.includes('<all_urls>')) {
    return ['<all_urls>'];
  }
  return unique;
}

/**
 * Extracts strictly Chrome-compatible `@exclude` match patterns (excludes with ports,
 * query params, or regex syntax are omitted here and enforced by the runtime URL guard).
 */
export function buildChromeExcludePatterns(
  script: Pick<UserScript, 'excludes'>
): string[] | undefined {
  if (!script.excludes || script.excludes.length === 0) return undefined;

  const valid: string[] = [];
  for (const raw of script.excludes) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) continue;
    if (trimmed.includes('?') || trimmed.includes('#')) continue;
    if (!STRICT_CHROME_MATCH_REGEX.test(trimmed)) continue;
    valid.push(trimmed);
  }

  return valid.length > 0 ? Array.from(new Set(valid)) : undefined;
}

/**
 * Violentmonkey/Tampermonkey scripts with `@grant none` (or empty grants) run directly in the
 * page's `MAIN` world so they share `window.jQuery`, Kendo widgets, and page globals.
 */
export function resolveUserScriptWorld(
  script: Pick<UserScript, 'grants'>
): 'MAIN' | 'USER_SCRIPT' {
  const grants = (script.grants || []).map((g) => String(g).trim().toLowerCase()).filter(Boolean);
  if (grants.length === 0 || grants.every((g) => g === 'none')) {
    return 'MAIN';
  }
  return 'USER_SCRIPT';
}

function serializeRegExpLiterals(regexes: RegExp[]): string {
  return `[${regexes.map((r) => `new RegExp(${JSON.stringify(r.source)}, ${JSON.stringify(r.flags)})`).join(', ')}]`;
}

/**
 * Emits a tiny runtime guard checking exact `location.href` against original
 * `@match` (with ports/queries), `@include`, and `@exclude` rules.
 */
export function buildRuntimeUrlGuardSnippet(
  script: Pick<UserScript, 'matches' | 'includes' | 'excludes'>
): string {
  const allowRegexes: RegExp[] = [];
  for (const m of script.matches || []) {
    if (!m || !m.trim()) continue;
    const rx = matchPatternToRegExp(m.trim());
    if (rx) allowRegexes.push(rx);
  }
  for (const inc of script.includes || []) {
    if (!inc || !inc.trim()) continue;
    allowRegexes.push(parseIncludeExcludeRule(inc.trim()));
  }

  const excludeRegexes: RegExp[] = [];
  for (const exc of script.excludes || []) {
    if (!exc || !exc.trim()) continue;
    excludeRegexes.push(parseIncludeExcludeRule(exc.trim()));
  }

  if (allowRegexes.length === 0 && excludeRegexes.length === 0) {
    return '';
  }

  const lines: string[] = ['  var __abHref = typeof location !== "undefined" ? location.href : "";'];
  if (excludeRegexes.length > 0) {
    lines.push(
      `  var __abExcl = ${serializeRegExpLiterals(excludeRegexes)};`,
      '  for (var __ei = 0; __ei < __abExcl.length; __ei++) { if (__abExcl[__ei].test(__abHref)) return; }'
    );
  }
  if (allowRegexes.length > 0) {
    lines.push(
      `  var __abAllow = ${serializeRegExpLiterals(allowRegexes)};`,
      '  var __abMatched = false;',
      '  for (var __ai = 0; __ai < __abAllow.length; __ai++) { if (__abAllow[__ai].test(__abHref)) { __abMatched = true; break; } }',
      '  if (!__abMatched) return;'
    );
  }

  return lines.join('\n');
}

/**
 * Builds the final JavaScript source executed for a userscript in Chrome `chrome.userScripts`.
 */
export function buildUserScriptExecutionCode(
  script: Pick<UserScript, 'id' | 'name' | 'code' | 'matches' | 'includes' | 'excludes' | 'grants'>,
  options: { skipUrlGuard?: boolean; world?: 'MAIN' | 'USER_SCRIPT' } = {}
): string {
  const world = options.world ?? resolveUserScriptWorld(script);
  const cleanCode = sanitizeScriptCode(script.code || '');
  const urlGuard = options.skipUrlGuard ? '' : buildRuntimeUrlGuardSnippet(script);
  const polyfillHeader = world === 'USER_SCRIPT' ? buildUserScriptRuntimeHeader(script) : '';

  const sections: string[] = [];
  if (urlGuard) sections.push(urlGuard);
  if (polyfillHeader) sections.push(polyfillHeader);
  if (cleanCode) sections.push(cleanCode);

  // Wrap in an IIFE with trailing newline before `}` so trailing `//` comments are safe.
  return `(function() {\n${sections.join('\n')}\n}).call(typeof globalThis !== 'undefined' ? globalThis : window);`;
}

export interface ChromeUserScriptRegistration {
  id: string;
  matches: string[];
  excludeMatches?: string[];
  js: Array<{ code: string }>;
  runAt: 'document_start' | 'document_end' | 'document_idle';
  world: 'MAIN' | 'USER_SCRIPT';
}

export function buildChromeUserScriptRegistration(script: UserScript): ChromeUserScriptRegistration {
  let runAt: 'document_start' | 'document_end' | 'document_idle' = 'document_idle';
  if (script.runAt === 'document-start') runAt = 'document_start';
  else if (script.runAt === 'document-body' || script.runAt === 'document-end') runAt = 'document_end';

  const world = resolveUserScriptWorld(script);
  const safeId = script.id.startsWith('_') ? `ab_${script.id}` : script.id;
  const matches = buildChromeMatchPatterns(script);
  const excludeMatches = buildChromeExcludePatterns(script);
  const code = buildUserScriptExecutionCode(script, { world });

  return {
    id: safeId,
    matches,
    ...(excludeMatches ? { excludeMatches } : {}),
    js: [{ code }],
    runAt,
    world,
  };
}
