/**
 * Security validation and sanitization suite for Autobrow.
 * Protects extension background services and content scripts against remote attacks,
 * SSRF, directory traversal, prototype pollution, CRLF injection, and DOS loops.
 */

// Blocked hostnames / IP ranges for SSRF protection
const FORBIDDEN_HOST_PATTERNS = [
  /^localhost$/i,
  /^127(?:\.[0-9]+){3}$/,
  /^::1$/,
  /^169\.254\./, // AWS / Cloud metadata service
  /^0\.0\.0\.0$/,
];

// Prohibited request headers that should not be set manually by scripts
const FORBIDDEN_HEADERS = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'referer',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'via',
]);

/**
 * Validates that an incoming chrome.runtime message originated from this extension's own context.
 */
export function validateSender(sender: chrome.runtime.MessageSender): boolean {
  if (!sender) return false;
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
 * Sanitizes request headers against CRLF header injection and strips prohibited headers.
 */
export function sanitizeRequestHeaders(headers: Record<string, string> = {}): {
  cleanHeaders: Record<string, string>;
  warnings: string[];
} {
  const cleanHeaders: Record<string, string> = {};
  const warnings: string[] = [];

  for (const [key, value] of Object.entries(headers)) {
    const cleanKey = key.trim().toLowerCase();

    // Check for CRLF injection in key or value
    if (/[\r\n]/.test(key) || /[\r\n]/.test(String(value))) {
      warnings.push(`Blocked header "${key}" containing illegal CRLF control characters.`);
      continue;
    }

    // Strip forbidden browser-managed headers
    if (FORBIDDEN_HEADERS.has(cleanKey) || cleanKey.startsWith('proxy-') || cleanKey.startsWith('sec-')) {
      warnings.push(`Stripped forbidden header "${key}".`);
      continue;
    }

    cleanHeaders[key] = String(value).trim();
  }

  return { cleanHeaders, warnings };
}

/**
 * Token Bucket Rate Limiter to protect extension background worker from rogue DOS loops.
 */
export class RequestRateLimiter {
  private tokens: number;
  private lastRefillTime: number;
  private readonly maxCapacity: number;
  private readonly refillRatePerSecond: number;

  constructor(maxCapacity: number = 60, refillRatePerSecond: number = 30) {
    this.maxCapacity = maxCapacity;
    this.tokens = maxCapacity;
    this.refillRatePerSecond = refillRatePerSecond;
    this.lastRefillTime = Date.now();
  }

  tryAcquire(count: number = 1): boolean {
    this.refill();
    if (this.tokens >= count) {
      this.tokens -= count;
      return true;
    }
    return false;
  }

  get availableTokens(): number {
    this.refill();
    return Math.floor(this.tokens);
  }

  private refill(): void {
    const now = Date.now();
    const elapsedSeconds = (now - this.lastRefillTime) / 1000;
    const addedTokens = elapsedSeconds * this.refillRatePerSecond;

    this.tokens = Math.min(this.maxCapacity, this.tokens + addedTokens);
    this.lastRefillTime = now;
  }
}

/**
 * Statically analyzes userscript source code for security vulnerabilities,
 * supply-chain attack risks, hardcoded credentials, and unsafe remote evaluation.
 */
export function validateScriptCode(code: string): {
  safe: boolean;
  warnings: Array<{ line: number; message: string; severity: 'low' | 'medium' | 'high' }>;
} {
  const warnings: Array<{ line: number; message: string; severity: 'low' | 'medium' | 'high' }> = [];
  const lines = code.split('\n');

  lines.forEach((line, index) => {
    const lineNum = index + 1;
    const trimmed = line.trim();

    // Skip comment lines
    if (trimmed.startsWith('//') || trimmed.startsWith('/*')) return;

    // Check 1: Insecure remote code execution / eval
    if (/\beval\s*\(/.test(trimmed) || /new\s+Function\s*\(/.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'Dynamic code evaluation (eval / new Function) detected. Avoid running dynamically fetched remote code.',
        severity: 'high',
      });
    }

    // Check 2: Hardcoded API keys or Private Keys
    if (/-----BEGIN\s+(RSA\s+)?PRIVATE\s+KEY-----/i.test(trimmed) || /sk_live_[0-9a-zA-Z]{24}/.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'Potential hardcoded private key or secret API token detected.',
        severity: 'high',
      });
    }

    // Check 3: Insecure document.write
    if (/document\.write\s*\(/.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'document.write() is prohibited in modern web extensions and prone to DOM XSS.',
        severity: 'medium',
      });
    }

    // Check 4: Unrestricted window.postMessage wildcard
    if (/window\.postMessage\s*\([^,]+,\s*['"]\*['"]\s*\)/.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'postMessage broadcast with targetOrigin "*" can leak sensitive message data to rogue iframes.',
        severity: 'medium',
      });
    }

    // Check 5: Insecure unencrypted ws:// connection
    if (/['"]ws:\/\//i.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'Unencrypted WebSocket (ws://) connection. Always use secure wss://.',
        severity: 'low',
      });
    }

    // Check 6: Prototype Pollution attempt
    if (/__proto__|constructor\.prototype|Object\.setPrototypeOf\s*\(/.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'Potential prototype pollution pattern detected. Never tamper with Object or Function prototypes.',
        severity: 'high',
      });
    }

    // Check 7: Dynamic script injection
    if (/document\.createElement\s*\(\s*['"]script['"]\s*\)/i.test(trimmed) || /importScripts\s*\(/.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'Dynamic <script> tag creation or importScripts detected. Content Security Policy will block external code.',
        severity: 'high',
      });
    }

    // Check 8: Obfuscated payload execution
    if (/(?:atob|unescape)\s*\([^)]+\)\s*\.\s*(?:call|apply)|Function\s*\(\s*(?:atob|unescape)/i.test(trimmed)) {
      warnings.push({
        line: lineNum,
        message: 'Obfuscated payload execution pattern detected.',
        severity: 'high',
      });
    }
  });

  return {
    safe: !warnings.some((w) => w.severity === 'high'),
    warnings,
  };
}

/**
 * Sanitizes a user-provided or scraped filename to prevent directory traversal
 * attacks (e.g. "../../../etc/passwd" or "\Windows\System32").
 */
export function sanitizeFilename(filename?: string, defaultName: string = 'download'): string {
  if (!filename || typeof filename !== 'string') {
    return `${defaultName}_${Date.now()}`;
  }

  let clean = filename
    .replace(/^(\.\.[\/\\])+/, '')
    .replace(/[\/\\]/g, '_')
    .replace(/[\x00-\x1f\x80-\x9f]/g, '')
    .trim();

  // Strip Windows reserved names
  const reservedRegex = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
  if (reservedRegex.test(clean)) {
    clean = `safe_${clean}`;
  }

  if (clean.length > 200) {
    const extIndex = clean.lastIndexOf('.');
    const ext = extIndex !== -1 ? clean.slice(extIndex) : '';
    clean = clean.slice(0, 190) + ext;
  }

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

/**
 * Recursively deep freezes an object to prevent runtime modification or prototype pollution.
 */
export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  Object.freeze(obj);
  Object.getOwnPropertyNames(obj).forEach((prop) => {
    try {
      const value = (obj as any)[prop];
      if (
        value !== null &&
        (typeof value === 'object' || typeof value === 'function') &&
        !Object.isFrozen(value)
      ) {
        deepFreeze(value);
      }
    } catch {
      // In case property getter throws
    }
  });

  return obj as Readonly<T>;
}

/**
 * Computes SHA-256 integrity checksum for script code.
 */
export async function computeScriptHash(code: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(code);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {}
  }

  // Fast lightweight fallback hash
  let hash = 0;
  for (let i = 0; i < code.length; i++) {
    hash = (hash << 5) - hash + code.charCodeAt(i);
    hash |= 0;
  }
  return `hash_${Math.abs(hash).toString(16)}`;
}

/**
 * Validates that an outbound network request destination URL is permitted by the script's @connect directives.
 */
export function validateScriptConnect(
  targetUrl: string,
  connects?: string[],
  currentOrigin?: string
): { permitted: boolean; reason?: string } {
  if (!connects || connects.length === 0) {
    return { permitted: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { permitted: false, reason: 'Invalid target URL' };
  }

  const hostname = parsed.hostname.toLowerCase();

  for (const pattern of connects) {
    const p = pattern.trim().toLowerCase();
    if (p === '*') {
      return { permitted: true };
    }

    if (p === 'self') {
      if (currentOrigin) {
        try {
          const originUrl = new URL(currentOrigin);
          if (originUrl.hostname.toLowerCase() === hostname) {
            return { permitted: true };
          }
        } catch {}
      }
      continue;
    }

    if (p === hostname) {
      return { permitted: true };
    }

    if (hostname.endsWith(`.${p}`)) {
      return { permitted: true };
    }

    if (p.startsWith('*.') && hostname.endsWith(p.slice(2))) {
      return { permitted: true };
    }
  }

  return {
    permitted: false,
    reason: `Target host "${hostname}" is blocked by Autobrow Egress Firewall. It is not declared in script's @connect directives: [${connects.join(', ')}]`,
  };
}

/**
 * Lightweight DOM XSS sanitizer for injected HTML strings.
 * Removes dangerous script tags, iframes, objects, embeds, and on* inline event handlers.
 */
export function sanitizeHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
    .replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '')
    .replace(/\bon\w+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, 'blocked:');
}

/**
 * Sanitizes userscript code by purging invalid Tailwind variant colons,
 * invalid CSS selectors containing *:, and replacing volatile ProseMirror/ChatGPT
 * selectors with reliable, standards-compliant selectors.
 */
export function sanitizeScriptCode(code: string): string {
  if (!code || typeof code !== 'string') return '';

  let cleaned = code;

  // 1. Target ChatGPT ComposerLayout / ProseMirror multi-class selectors
  // e.g. 'div.ComposerLayoutInput-KwIAr_.LegacyExpandableInput-pJdOJ_ > div.text-size-chat.*:text-size-chat > div.ProseMirror.ProseMirror-focused'
  cleaned = cleaned.replace(
    /['"](?:div\.)?ComposerLayoutInput[^'"]*?div\.ProseMirror[^'"]*?['"]/g,
    "'#prompt-textarea, [contenteditable=\"true\"], .ProseMirror'"
  );

  // 2. Any selector containing Tailwind pseudo/variant colons like *: or unescaped class colons
  // e.g. 'div.text-size-chat.*:text-size-chat' or 'div.*:anything'
  cleaned = cleaned.replace(
    /['"][^'"]*?\.\*:[^'"]*?['"]/g,
    "'#prompt-textarea, [contenteditable=\"true\"], .ProseMirror'"
  );

  // 3. Any selector with transient state .ProseMirror-focused
  cleaned = cleaned.replace(/\.ProseMirror-focused/g, '.ProseMirror');

  // 4. Ensure GM_log and safeQuery fallbacks exist if referenced
  if (cleaned.includes('GM_log(') && !cleaned.includes('typeof GM_log') && !cleaned.includes('typeof globalThis.GM_log')) {
    cleaned = cleaned.replace(
      /('use strict'|"use strict");?/,
      `$1\n  const GM_log = typeof globalThis.GM_log === 'function' ? globalThis.GM_log : console.log.bind(console, '[Autobrow]');\n  const autobrow = globalThis.autobrow || {};`
    );
  }

  return cleaned;
}
