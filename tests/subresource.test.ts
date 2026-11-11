import { describe, it, expect } from 'vitest';
import { SubresourceManager } from '../src/utils/automation-modules/subresource-manager';

describe('SubresourceManager (SRI & Remote Dependency Guard)', () => {
  it('parses @require and @resource directives with integrity hashes', () => {
    const scriptCode = `// ==UserScript==
// @name         SRI Test Script
// @match        *://*/*
// @require      https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js#sha256=2222222222222222222222222222222222222222222222222222222222222222
// @resource     themeCss https://example.com/theme.css#sha384=333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333
// @grant        none
// ==/UserScript==

console.log('Main user script');`;

    const refs = SubresourceManager.parseSubresources(scriptCode);
    expect(refs.length).toBe(2);

    const req = refs.find((r) => r.type === 'require');
    expect(req).toBeDefined();
    expect(req?.url).toBe('https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js');
    expect(req?.expectedHash?.algorithm).toBe('sha256');
    expect(req?.expectedHash?.hash).toBe('2222222222222222222222222222222222222222222222222222222222222222');

    const res = refs.find((r) => r.type === 'resource');
    expect(res).toBeDefined();
    expect(res?.name).toBe('themeCss');
    expect(res?.expectedHash?.algorithm).toBe('sha384');
  });

  it('computes and validates SHA-256 cryptographic digests', async () => {
    const text = 'function add(a, b) { return a + b; }';
    const hash = await SubresourceManager.computeHash(text, 'SHA-256');
    expect(typeof hash).toBe('string');
    expect(hash.length).toBe(64);

    const validCheck = await SubresourceManager.verifyIntegrity(text, {
      algorithm: 'sha256',
      hash,
    });
    expect(validCheck.valid).toBe(true);

    const invalidCheck = await SubresourceManager.verifyIntegrity(text, {
      algorithm: 'sha256',
      hash: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    });
    expect(invalidCheck.valid).toBe(false);
  });

  it('bundles verified dependencies in front of userscript code', async () => {
    const sampleLib = 'window.__myLib = { version: "1.0" };';
    const libHash = await SubresourceManager.computeHash(sampleLib, 'SHA-256');

    const scriptCode = `// ==UserScript==
// @name Test
// @require https://cdn.test.org/lib.js#sha256=${libHash}
// ==/UserScript==
console.log('App running');`;

    const mockFetch = async () => sampleLib;

    const bundleResult = await SubresourceManager.bundleWithDependencies(scriptCode, mockFetch);
    expect(bundleResult.errors.length).toBe(0);
    expect(bundleResult.loadedCount).toBe(1);
    expect(bundleResult.bundledCode).toContain(sampleLib);
    expect(bundleResult.bundledCode).toContain('console.log(\'App running\');');
  });

  it('blocks execution when subresource hash does not match (tampering attempt)', async () => {
    const taintedLib = 'window.__myLib = { hacked: true };';
    const fakeHash = '1111111111111111111111111111111111111111111111111111111111111111';

    const scriptCode = `// ==UserScript==
// @name Test
// @require https://cdn.test.org/lib.js#sha256=${fakeHash}
// ==/UserScript==
console.log('App');`;

    const mockFetch = async () => taintedLib;

    const bundleResult = await SubresourceManager.bundleWithDependencies(scriptCode, mockFetch);
    expect(bundleResult.errors.length).toBeGreaterThan(0);
    expect(bundleResult.errors[0]).toContain('Cryptographic Subresource Integrity check failed');
  });
});
