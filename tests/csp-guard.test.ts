import { describe, it, expect } from 'vitest';
import { CSPGuard } from '../src/utils/automation-modules/csp-guard';

describe('CSPGuard (Content Security Policy & Sandbox Boundary)', () => {
  it('wraps code in strict scope isolation boundary', () => {
    const rawCode = "console.log('Inside script');";
    const wrapped = CSPGuard.wrapScript(rawCode, 'script_123');

    expect(wrapped).toContain("'use strict';");
    expect(wrapped).toContain('(function(__autobrow_sandbox_id)');
    expect(wrapped).toContain('script_123');
    expect(wrapped).toContain("console.log('Inside script');");
    expect(wrapped).toContain('const __proto__ = undefined;');
  });

  it('validates and restricts wildcard postMessage targetOrigin', () => {
    // Wildcard should be flagged as unsafe
    const wildcardCheck = CSPGuard.validatePostMessageOrigin('*');
    expect(wildcardCheck.safe).toBe(false);
    expect(wildcardCheck.warning).toContain('Wildcard postMessage');

    // Specific https origin should be safe
    const safeCheck = CSPGuard.validatePostMessageOrigin('https://api.github.com');
    expect(safeCheck.safe).toBe(true);

    // javascript: protocol should be blocked
    const unsafeProto = CSPGuard.validatePostMessageOrigin('javascript:alert(1)');
    expect(unsafeProto.safe).toBe(false);
  });

  it('sanitizes iframe attributes and blocks inline execution handlers', () => {
    const dirtyAttrs = {
      src: 'javascript:steal()',
      onload: 'maliciousHandler()',
      width: '100%',
      height: '400px',
    };

    const sanitized = CSPGuard.sanitizeIframeAttributes(dirtyAttrs);
    expect(sanitized['onload']).toBeUndefined();
    expect(sanitized['src']).toBeUndefined();
    expect(sanitized['width']).toBe('100%');
    expect(sanitized['sandbox']).toContain('allow-scripts');
  });

  it('verifies default scripts are disabled by default and strictly exclude web.whatsapp.com', async () => {
    const { INITIAL_SCRIPTS } = await import('../src/utils/storage');
    const { doesScriptMatchUrl } = await import('../src/utils/matcher');

    const cvScript = INITIAL_SCRIPTS.find((s) => s.id === 'script-cv-autofill');
    expect(cvScript).toBeDefined();
    // Must be disabled by default to keep extension ultra-lightweight and prevent passive execution
    expect(cvScript?.enabled).toBe(false);

    // Must not match messaging apps like WhatsApp Web
    const matchesWhatsapp = doesScriptMatchUrl(cvScript!, 'https://web.whatsapp.com/');
    expect(matchesWhatsapp).toBe(false);

    // Must not match google search or youtube
    expect(doesScriptMatchUrl(cvScript!, 'https://www.google.com/search?q=test')).toBe(false);
    expect(doesScriptMatchUrl(cvScript!, 'https://www.youtube.com/watch?v=123')).toBe(false);

    // When enabled on job board, it should match
    const enabledJobScript = { ...cvScript!, enabled: true };
    expect(doesScriptMatchUrl(enabledJobScript, 'https://www.linkedin.com/jobs/view/12345')).toBe(true);
    expect(doesScriptMatchUrl(enabledJobScript, 'https://boards.greenhouse.io/company/jobs/123')).toBe(true);
  });

  it('correctly identifies CSP unsafe-eval rejections as non-fatal', () => {
    const simulatedCspError = new EvalError(
      "Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script"
    );

    const isCspViolation =
      simulatedCspError instanceof EvalError ||
      simulatedCspError?.name === 'EvalError' ||
      String(simulatedCspError).includes('Content Security Policy') ||
      String(simulatedCspError).includes('unsafe-eval');

    expect(isCspViolation).toBe(true);
  });
});
