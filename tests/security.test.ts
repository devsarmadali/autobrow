import { describe, it, expect } from 'vitest';
import { validateUrl, sanitizeFilename, sanitizeStorageKey, validateSender, sanitizeScriptCode } from '../src/utils/security';

describe('Security Validation & Sanitization', () => {
  describe('validateUrl', () => {
    it('allows valid HTTPS and HTTP URLs', () => {
      expect(validateUrl('https://example.com/api/data').valid).toBe(true);
      expect(validateUrl('http://sub.domain.org/path?q=1').valid).toBe(true);
    });

    it('blocks dangerous protocols like javascript:, file:, data:', () => {
      expect(validateUrl('javascript:alert(1)').valid).toBe(false);
      expect(validateUrl('file:///C:/Windows/System32').valid).toBe(false);
      expect(validateUrl('data:text/html,<script>alert(1)</script>').valid).toBe(false);
      expect(validateUrl('chrome://settings').valid).toBe(false);
    });

    it('blocks SSRF to private cloud metadata and localhost', () => {
      expect(validateUrl('http://169.254.169.254/latest/meta-data').valid).toBe(false);
      expect(validateUrl('http://localhost:8080/admin').valid).toBe(false);
      expect(validateUrl('http://127.0.0.1:3000').valid).toBe(false);
    });
  });

  describe('sanitizeFilename', () => {
    it('prevents path traversal sequences', () => {
      expect(sanitizeFilename('../../etc/passwd')).not.toContain('..');
      expect(sanitizeFilename('../../etc/passwd')).not.toContain('/');
      expect(sanitizeFilename('..\\..\\Windows\\System32\\cmd.exe')).not.toContain('\\');
    });

    it('handles clean filenames properly', () => {
      expect(sanitizeFilename('my_resume.pdf')).toBe('my_resume.pdf');
      expect(sanitizeFilename('report-2026-11.csv')).toBe('report-2026-11.csv');
    });

    it('protects against Windows reserved file names', () => {
      const sanitized = sanitizeFilename('CON.txt');
      expect(sanitized.toLowerCase()).not.toBe('con.txt');
      expect(sanitized).toMatch(/^safe_CON/i);
    });

    it('provides a safe default if input is empty or invalid', () => {
      const sanitized = sanitizeFilename('');
      expect(sanitized).toMatch(/^download_/);
    });
  });

  describe('sanitizeStorageKey', () => {
    it('blocks prototype pollution keys', () => {
      expect(sanitizeStorageKey('__proto__')).toBe('safe___proto__');
      expect(sanitizeStorageKey('constructor')).toBe('safe_constructor');
      expect(sanitizeStorageKey('prototype')).toBe('safe_prototype');
    });

    it('allows standard user keys', () => {
      expect(sanitizeStorageKey('lastSyncTime')).toBe('lastSyncTime');
      expect(sanitizeStorageKey('user_token_123')).toBe('user_token_123');
    });
  });

  describe('validateSender', () => {
    it('validates sender object correctly', () => {
      expect(validateSender(null as any)).toBe(false);
      expect(validateSender({ id: 'dummy' } as any)).toBe(true);
    });
  });

  describe('sanitizeScriptCode', () => {
    it('purges invalid ChatGPT ComposerLayout and Tailwind variant selectors from code', () => {
      const dirtyCode = `
        (async function() {
          'use strict';
          const el = document.querySelector('div.ComposerLayoutInput-KwIAr_.LegacyExpandableInput-pJdOJ_ > div.text-size-chat.*:text-size-chat > div.ProseMirror.ProseMirror-focused');
          if (el) el.focus();
        })();
      `;

      const cleaned = sanitizeScriptCode(dirtyCode);
      expect(cleaned).not.toContain('*:text-size-chat');
      expect(cleaned).not.toContain('ComposerLayoutInput');
      expect(cleaned).toContain('#prompt-textarea, [contenteditable="true"], .ProseMirror');
    });

    it('injects safe GM_log fallback when GM_log is invoked without declaration', () => {
      const code = `
        (async function() {
          'use strict';
          GM_log('Testing log message');
        })();
      `;
      const cleaned = sanitizeScriptCode(code);
      expect(cleaned).toContain('const GM_log = typeof globalThis.GM_log');
    });
  });
});
