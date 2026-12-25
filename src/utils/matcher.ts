/**
 * High-performance URL matcher with pattern pre-compilation, LRU caching,
 * and standard Chrome/Firefox WebExtensions match pattern specifications.
 */

// Memory-efficient cache of compiled RegExps
const patternRegexCache = new Map<string, RegExp | null>();
const includeExcludeCache = new Map<string, RegExp>();
const MAX_CACHE_SIZE = 500;

/**
 * Converts a standard Chrome/WebExtension @match pattern to a regular expression.
 * Pattern format: <scheme>://<host>/<path> or <all_urls>
 */
export function matchPatternToRegExp(pattern: string): RegExp | null {
  if (patternRegexCache.has(pattern)) {
    return patternRegexCache.get(pattern)!;
  }

  let result: RegExp | null = null;

  if (pattern === '<all_urls>') {
    result = /^https?:\/\/.+/i;
  } else {
    const match = pattern.match(/^(\*|https?|file|ftp):\/\/(\*|(?:\*\.)?[^/*]+|)\/(.*)$/i);
    if (!match) {
      result = globToRegExp(pattern);
    } else {
      const [, scheme, host, path] = match;

      // Scheme
      const schemeRegex = scheme === '*' ? 'https?' : scheme;

      // Host
      let hostRegex = '';
      if (host === '*') {
        hostRegex = '[^/]+';
      } else if (host.startsWith('*.')) {
        const baseHost = host.slice(2).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        hostRegex = `(?:[^/]+\\.)?${baseHost}`;
      } else {
        hostRegex = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }

      // Path
      const pathRegex = path
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');

      result = new RegExp(`^${schemeRegex}:\\/\\/${hostRegex}\\/${pathRegex}$`, 'i');
    }
  }

  if (patternRegexCache.size >= MAX_CACHE_SIZE) {
    // Evict oldest entries
    const firstKey = patternRegexCache.keys().next().value;
    if (firstKey) patternRegexCache.delete(firstKey);
  }

  patternRegexCache.set(pattern, result);
  return result;
}

/**
 * Converts a glob with wildcards (*) to a RegExp
 */
export function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

/**
 * Parses an @include or @exclude rule which might be a regex or a glob
 */
export function parseIncludeExcludeRule(rule: string): RegExp {
  rule = rule.trim();
  if (includeExcludeCache.has(rule)) {
    return includeExcludeCache.get(rule)!;
  }

  let result: RegExp;
  // Regex format: /pattern/flags or /pattern/
  if (rule.startsWith('/') && rule.lastIndexOf('/') > 0) {
    const lastSlash = rule.lastIndexOf('/');
    const pattern = rule.slice(1, lastSlash);
    const flags = rule.slice(lastSlash + 1) || 'i';
    try {
      result = new RegExp(pattern, flags);
    } catch {
      result = globToRegExp(rule);
    }
  } else if (
    rule === '<all_urls>' ||
    /^(\*|https?|file|ftp):\/\/(\*|(?:\*\.)?[^/*]+)\/(.*)$/i.test(rule)
  ) {
    result = matchPatternToRegExp(rule) || globToRegExp(rule);
  } else {
    result = globToRegExp(rule);
  }

  if (includeExcludeCache.size >= MAX_CACHE_SIZE) {
    const firstKey = includeExcludeCache.keys().next().value;
    if (firstKey) includeExcludeCache.delete(firstKey);
  }

  includeExcludeCache.set(rule, result);
  return result;
}

/**
 * Clears match caches (useful for testing or when scripts are reloaded).
 */
export function clearMatchPatternCache(): void {
  patternRegexCache.clear();
  includeExcludeCache.clear();
}

export const EXCEL_BATCH_TARGET_URL = 'https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444/project';
export const EXCEL_BATCH_TARGET_PROJECT_PREFIX = '/g/g-p-6a9c121b54988191b27415dc250b5444';
export const EXCEL_BATCH_MATCH_PATTERNS = [
  'https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444*',
];

export function normalizeExcelUrlPatterns(patterns?: string[]): string[] {
  if (!Array.isArray(patterns)) return [...EXCEL_BATCH_MATCH_PATTERNS];
  const cleaned = patterns
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter((p) => p.length > 0)
    .map((p) => {
      if (p === '<all_urls>' || p.includes('://')) {
        // Ensure bare origin like "https://chatgpt.com*" or "https://claude.ai" with wildcard works cleanly
        if (/^(\*|https?):\/\/[^/]+\*$/i.test(p)) {
          return p.replace(/\*$/, '/*');
        }
        return p;
      }
      // Bare domain or host/path entered by user (e.g. "chatgpt.com" or "claude.ai/new*")
      const withoutLeadingSlash = p.replace(/^\/+/, '');
      if (withoutLeadingSlash.includes('/')) {
        return `*://${withoutLeadingSlash}`;
      }
      return `*://${withoutLeadingSlash}/*`;
    });
  return Array.from(new Set(cleaned));
}

/**
 * Checks whether a URL matches the configured Excel Batch target rules (or the default
 * ChatGPT KnowSights project + its slugged/conversation sub-URLs).
 */
export function isExcelBatchTargetUrl(
  url: string,
  _allowProjectConversation = false,
  customPatterns?: string[]
): boolean {
  if (!url || typeof url !== 'string') return false;

  if (Array.isArray(customPatterns)) {
    const activePatterns = normalizeExcelUrlPatterns(customPatterns);
    if (activePatterns.length === 0) {
      return false;
    }

    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(url);
    } catch {
      return false;
    }

    for (const pattern of activePatterns) {
      if (pattern.includes('*') || pattern === '<all_urls>') {
        if (doesScriptMatchUrl({ matches: [pattern] }, url)) {
          return true;
        }
        continue;
      }

      const normalizedPattern = pattern.replace(/\/+$/, '');
      const urlNoSlash = url.replace(/\/+$/, '');
      const originPathNoSlash = `${parsedUrl.origin}${parsedUrl.pathname}`.replace(/\/+$/, '');
      if (urlNoSlash === normalizedPattern || originPathNoSlash === normalizedPattern) {
        return true;
      }
    }
    return false;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'chatgpt.com') {
      return false;
    }
    const normalizedPath = parsed.pathname.replace(/\/+$/, '');
    return normalizedPath.startsWith(EXCEL_BATCH_TARGET_PROJECT_PREFIX);
  } catch {
    return false;
  }
}

export function isHiptTargetUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return /\/punjabhighway(?:\/|$)/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isHiptAddEditPropertyUrl(url: string): boolean {
  if (!isHiptTargetUrl(url)) return false;
  try {
    const parsed = new URL(url);
    return /\/property\/addEditProperty/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isHiptNewPropertyUrl(url: string): boolean {
  if (!isHiptTargetUrl(url)) return false;
  try {
    const parsed = new URL(url);
    return /\/property\/addEditProperty\/null\/null\/?$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isHiptPropertySearchUrl(url: string): boolean {
  if (!isHiptTargetUrl(url)) return false;
  try {
    const parsed = new URL(url);
    return /\/property\/propertySearch/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isHiptArrearSearchUrl(url: string): boolean {
  if (!isHiptTargetUrl(url)) return false;
  try {
    const parsed = new URL(url);
    return /\/arrear\/arrearSearch/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Returns true if any @match or @include pattern broadly targets all websites
 * (e.g. `<all_urls>`, all-host http/https wildcards, or `*`).
 */
export function hasAllUrlsPattern(
  patterns: { matches?: string[]; includes?: string[] }
): boolean {
  const all = [...(patterns.matches || []), ...(patterns.includes || [])];
  for (const raw of all) {
    if (!raw || typeof raw !== 'string') continue;
    const p = raw.trim().toLowerCase();
    if (
      p === '<all_urls>' ||
      p === '*' ||
      p === '*://*/*' ||
      p === 'http://*/*' ||
      p === 'https://*/*' ||
      p === '*://*:*/*'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Determines if a given script's match, include, and exclude patterns match a target URL.
 */
export function doesScriptMatchUrl(
  patterns: { matches?: string[]; includes?: string[]; excludes?: string[] },
  url: string
): boolean {
  if (!url || typeof url !== 'string' || url.startsWith('chrome://') || url.startsWith('about:') || url.startsWith('edge://')) {
    return false;
  }

  // 1. Check excludes first (fast rejection)
  if (patterns.excludes && patterns.excludes.length > 0) {
    for (const exclude of patterns.excludes) {
      if (!exclude) continue;
      const regex = parseIncludeExcludeRule(exclude);
      if (regex.test(url)) {
        return false;
      }
    }
  }

  // 2. Check @match rules
  if (patterns.matches && patterns.matches.length > 0) {
    for (const match of patterns.matches) {
      if (!match) continue;
      const regex = matchPatternToRegExp(match);
      if (regex && regex.test(url)) {
        return true;
      }
    }
  }

  // 3. Check @include rules
  if (patterns.includes && patterns.includes.length > 0) {
    for (const include of patterns.includes) {
      if (!include) continue;
      const regex = parseIncludeExcludeRule(include);
      if (regex.test(url)) {
        return true;
      }
    }
  }

  return false;
}
