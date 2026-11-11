/**
 * Utility to match URLs against @match, @include, and @exclude patterns
 * following standard Chrome/Firefox WebExtensions and Userscript specifications.
 */

/**
 * Converts a standard Chrome/WebExtension @match pattern to a regular expression.
 * Pattern format: <scheme>://<host>/<path> or <all_urls>
 */
export function matchPatternToRegExp(pattern: string): RegExp | null {
  if (pattern === '<all_urls>') {
    return /^https?:\/\/.+/i;
  }

  const match = pattern.match(/^(\*|https?|file|ftp):\/\/(\*|(?:\*\.)?[^/*]+|)\/(.*)$/i);
  if (!match) {
    // If not standard match pattern, treat as simple wildcard glob
    return globToRegExp(pattern);
  }

  const [, scheme, host, path] = match;

  // Scheme
  let schemeRegex = scheme === '*' ? 'https?' : scheme;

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

  return new RegExp(`^${schemeRegex}:\\/\\/${hostRegex}\\/${pathRegex}$`, 'i');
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
  // Regex format: /pattern/flags or /pattern/
  if (rule.startsWith('/') && rule.lastIndexOf('/') > 0) {
    const lastSlash = rule.lastIndexOf('/');
    const pattern = rule.slice(1, lastSlash);
    const flags = rule.slice(lastSlash + 1) || 'i';
    try {
      return new RegExp(pattern, flags);
    } catch {
      // Fallback if invalid regex
    }
  }

  return globToRegExp(rule);
}

/**
 * Determines if a given script's match, include, and exclude patterns match a target URL.
 */
export function doesScriptMatchUrl(
  patterns: { matches?: string[]; includes?: string[]; excludes?: string[] },
  url: string
): boolean {
  if (!url || url.startsWith('chrome://') || url.startsWith('about:') || url.startsWith('edge://')) {
    return false;
  }

  // Check excludes first: if any exclude matches, script must not run
  if (patterns.excludes && patterns.excludes.length > 0) {
    for (const exclude of patterns.excludes) {
      if (!exclude) continue;
      const regex = parseIncludeExcludeRule(exclude);
      if (regex.test(url)) {
        return false;
      }
    }
  }

  // Check @match rules
  if (patterns.matches && patterns.matches.length > 0) {
    for (const match of patterns.matches) {
      if (!match) continue;
      const regex = matchPatternToRegExp(match);
      if (regex && regex.test(url)) {
        return true;
      }
    }
  }

  // Check @include rules
  if (patterns.includes && patterns.includes.length > 0) {
    for (const include of patterns.includes) {
      if (!include) continue;
      const regex = parseIncludeExcludeRule(include);
      if (regex.test(url)) {
        return true;
      }
    }
  }

  // If no matches/includes specified at all, default to false unless configured
  return false;
}
