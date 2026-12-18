import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SubresourceManager } from '../src/utils/automation-modules/subresource-manager';
import { createGMBridge } from '../src/utils/gm-bridge';

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|js)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('v1.7.4 Store-Safety Network Lockdown & Compliance Audit', () => {
  it('restricts outbound fetch() exclusively to GoogleDriveSyncEngine and removes legacy network endpoints/APIs', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = collectSourceFiles(srcRoot);
    const driveSyncRel = path.normalize('src/utils/automation-modules/google-drive-sync.ts');

    const fetchCallers: string[] = [];
    const forbiddenMatches: Array<{ file: string; pattern: string }> = [];

    const forbiddenPatterns: Array<[string, RegExp]> = [
      ['new XMLHttpRequest', /new\s+XMLHttpRequest/i],
      ['navigator.sendBeacon', /navigator\.sendBeacon/i],
      ['evil-tracker.xyz', /evil-tracker\.xyz/i],
      ['169.254.169.254', /169\.254\.169\.254/i],
      ['cdn.jsdelivr.net', /cdn\.jsdelivr\.net/i],
      ['api.github.com', /api\.github\.com/i],
      ['discord.com/api/webhooks', /discord\.com\/api\/webhooks/i],
      ['webhook.site', /webhook\.site/i],
    ];

    for (const filePath of files) {
      const rel = path.relative(process.cwd(), filePath);
      const content = fs.readFileSync(filePath, 'utf8');

      if (/\bfetch\s*\(/.test(content)) {
        fetchCallers.push(path.normalize(rel));
      }

      for (const [label, regex] of forbiddenPatterns) {
        if (regex.test(content)) {
          forbiddenMatches.push({ file: rel, pattern: label });
        }
      }
    }

    expect(fetchCallers).toEqual([driveSyncRel]);
    expect(forbiddenMatches).toEqual([]);
  });

  it('rejects remote @require dependencies and disables GM_xmlhttpRequest network proxying', async () => {
    const bundled = await SubresourceManager.bundleWithDependencies(
      '// ==UserScript==\n// @name Test\n// @require https://example.com/lib.js\n// ==/UserScript==\nconsole.log(1);'
    );
    expect(bundled.loadedCount).toBe(0);
    expect(bundled.errors.length).toBe(1);
    expect(bundled.errors[0]).toContain('Remote @require/@resource fetching is disabled');

    const gmApi = createGMBridge({
      id: 'test_store_safe',
      name: 'Test Store Safe',
      namespace: 'autobrow',
      version: '1.0.0',
      matches: ['https://example.com/*'],
      includes: [],
      excludes: [],
      runAt: 'document-idle',
      grants: ['GM_xmlhttpRequest'],
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
      code: '',
    });

    let onErrorPayload: any = null;
    await expect(
      gmApi.GM_xmlhttpRequest({
        url: 'https://example.com/api',
        onerror: (err: any) => {
          onErrorPayload = err;
        },
      })
    ).rejects.toThrow(/Store-Safe Local Mode/i);
    expect(onErrorPayload?.error).toContain('Store-Safe Local Mode');
  });
});
