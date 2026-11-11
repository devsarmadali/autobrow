/**
 * Security validation and sanitization suite for Autobrow.
 * Protects extension background services and content scripts against remote attacks,
 * SSRF, directory traversal, prototype pollution, and malicious message injection.
 */

// Blocked hostnames / IP ranges for SSRF protection
const FORBIDDEN_HOST_PATTERNS = [
  /^localhost$/i,
  /^127(?:\.[0-9]+){3}$/,
  /^::1$/,
  /^169\.254\./, // AWS / Cloud metadata service
  /^0\.0\.0\.0$/,
];

// Dangerous file extensions that should not be directly downloaded without warning
const DANGEROUS_EXTENSIONS = new Set([
  'bat', 'cmd', 'ps1', 'sh', 'vbs', 'exe', 'com', 'scr', 'msi', 'reg', 'pif'
]);

/**
 * Validates that an incoming chrome.runtime message originated from this extension's own context.
 */
export function validateSender(sender: chrome.runtime.MessageSender): boolean {
  if (!sender) return false;
  // If sender has an ID, it must match the current extension ID
  if (sender.id && typeof chrome !== 'undefined' && chrome.runtime?.id) {
    if (sender.id !== chrome.runtime.id) {
      console.warn('[Autobrow Security] Blocked message from unauthorized extension ID:', sender.id);
      return false;
    }
  }
  return true;
}

/**
 * Validates that a URL is well-formed, uses http/https, and does not target internal cloud metadata.
 */
export function validateUrl(
  rawUrl: string,
  options: { allowPrivateHosts?: boolean; allowedProtocols?: string[] } = {}
): { valid: boolean; error?: string; parsedUrl?: URL } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, error: 'URL must be a non-empty string' };
  }

  const trimmed = rawUrl.trim();
  const allowedProtocols = options.allowedProtocols || ['http:', 'https:'];

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Malformed URL' };
  }

  if (!allowedProtocols.includes(parsed.protocol)) {
    return {
      valid: false,
      error: `Protocol "${parsed.protocol}" is not allowed. Only ${allowedProtocols.join(', ')} permitted.`,
    };
  }

  // Check for SSRF / metadata service scanning unless explicitly permitted
  if (!options.allowPrivateHosts) {
    const hostname = parsed.hostname;
    for (const pattern of FORBIDDEN_HOST_PATTERNS) {
      if (pattern.test(hostname)) {
        return {
          valid: false,
          error: `Access to private or local host "${hostname}" is restricted for security.`,
        };
      }
    }
  }

  return { valid: true, parsedUrl: parsed };
}

/**
 * Sanitizes a user-provided or scraped filename to prevent directory traversal
 * attacks (e.g. "../../../etc/passwd" or "\Windows\System32").
 */
export function sanitizeFilename(filename?: string, defaultName: string = 'download'): string {
  if (!filename || typeof filename !== 'string') {
    return `${defaultName}_${Date.now()}`;
  }

  // Remove any path traversal sequences: ../, ..\, /..\
  let clean = filename
    .replace(/^(\.\.[\/\\])+/, '')
    .replace(/[\/\\]/g, '_')
    .replace(/[\x00-\x1f\x80-\x9f]/g, '') // remove control characters
    .trim();

  // Strip Windows reserved names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
  const reservedRegex = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
  if (reservedRegex.test(clean)) {
    clean = `safe_${clean}`;
  }

  // Ensure length limit
  if (clean.length > 200) {
    const extIndex = clean.lastIndexOf('.');
    const ext = extIndex !== -1 ? clean.slice(extIndex) : '';
    clean = clean.slice(0, 190) + ext;
  }

  // Disallow bare extension or empty name
  if (!clean || clean === '.' || clean === '..') {
    clean = `${defaultName}_${Date.now()}`;
  }

  return clean;
}

/**
 * Sanitizes storage keys to prevent prototype pollution or special object key overwrite.
 */
export function sanitizeStorageKey(key: string): string {
  if (!key || typeof key !== 'string') return '';
  const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
  if (forbidden.has(key.trim())) {
    return `safe_${key.trim()}`;
  }
  return key.trim();
}
