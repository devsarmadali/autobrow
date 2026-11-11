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
  patternRegexCache.clear;
  includeExcludeCache.clear();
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
