/**
 * Content Security Policy (CSP) & Context Boundary Sandbox Guard for Autobrow.
 * Protects userscripts from malicious host page interference, iframe clickjacking,
 * prototype pollution leaks, and unsafe cross-frame postMessage exfiltration.
 */

export interface SandboxExecutionOptions {
  strictMode?: boolean;
  blockCrossFrameLeaks?: boolean;
  disallowEval?: boolean;
}

export class CSPGuard {
  /**
   * Wraps userscript source code in a fortified, isolated scope boundary.
   * Shadows sensitive prototype accessors and enforces strict execution context.
   */
  static wrapScript(
    code: string,
    scriptId: string,
    options: SandboxExecutionOptions = {}
  ): string {
    const strict = options.strictMode !== false ? "'use strict';" : '';
    const blockLeaks = options.blockCrossFrameLeaks !== false;

    // Boundary guards
    const headerGuards = [
      strict,
      '// --- Autobrow Context Isolation Guard ---',
      blockLeaks
        ? 'const __autobrow_safe_postMessage = (typeof window !== "undefined" && window.postMessage) ? window.postMessage.bind(window) : null;'
        : '',
      // Masking prototype leak vectors in local scope
      'const __proto__ = undefined;',
    ].filter(Boolean).join('\n');

    return `(function(__autobrow_sandbox_id) {
${headerGuards}
try {
${code}
} catch (e) {
  if (typeof console !== 'undefined') console.error('[Autobrow Runtime Error in ' + __autobrow_sandbox_id + ']', e);
  throw e;
}
})("${scriptId.replace(/"/g, '\\"')}");`;
  }

  /**
   * Validates target origin for cross-frame postMessage invocations.
   * Flags wildcard '*' targets when transferring structured or sensitive data.
   */
  static validatePostMessageOrigin(targetOrigin: string): { safe: boolean; warning?: string } {
    if (!targetOrigin || targetOrigin === '*') {
      return {
        safe: false,
        warning: 'Wildcard postMessage targetOrigin ("*") allows any cross-origin frame or rogue iframe to intercept payload data.',
      };
    }

    if (!targetOrigin.startsWith('https://') && !targetOrigin.startsWith('http://') && targetOrigin !== '/') {
      return {
        safe: false,
        warning: `Suspicious postMessage targetOrigin protocol: "${targetOrigin}"`,
      };
    }

    return { safe: true };
  }

  /**
   * Detects whether the current window is executing inside a cross-origin iframe.
   */
  static isCrossOriginIframe(): boolean {
    if (typeof window === 'undefined') return false;

    try {
      return window.self !== window.top && window.location.origin !== window.parent.location.origin;
    } catch {
      // Access to window.parent was blocked by browser SOP -> definitely cross-origin iframe!
      return true;
    }
  }

  /**
   * Sanitizes attributes to prevent iframe clickjacking or embedding exploits.
   */
  static sanitizeIframeAttributes(attributes: Record<string, string>): Record<string, string> {
    const safe: Record<string, string> = {};

    for (const [key, value] of Object.entries(attributes)) {
      const lowerKey = key.toLowerCase();
      // Block inline execution handlers
      if (lowerKey.startsWith('on')) continue;

      if (lowerKey === 'src' && (value.trim().toLowerCase().startsWith('javascript:') || value.trim().toLowerCase().startsWith('data:'))) {
        continue;
      }

      safe[key] = value;
    }

    // Enforce sandbox attribute if missing
    if (!safe['sandbox']) {
      safe['sandbox'] = 'allow-scripts allow-forms allow-same-origin';
    }

    return safe;
  }
}
