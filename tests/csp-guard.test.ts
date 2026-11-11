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
});
