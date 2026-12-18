import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyElementBlockerStyle,
  buildElementBlockerCss,
  buildScopeTarget,
  doesBlockRuleMatchUrl,
  ELEMENT_BLOCKER_DELETED_KEY,
  ELEMENT_BLOCKER_STORAGE_KEY,
  ELEMENT_BLOCKER_STYLE_ID,
  mergeElementBlockRules,
  removeElementBlockerStyle,
  sanitizeBlockSelector,
} from '../src/utils/element-blocker';
import { ElementBlockRule } from '../src/types/script';
import { storage } from '../src/utils/storage';
import { GoogleDriveSyncEngine } from '../src/utils/automation-modules/google-drive-sync';

describe('Lightweight Visual Element Blocker Engine, Storage & Cloud Sync', () => {
  beforeEach(async () => {
    await storage.remove(ELEMENT_BLOCKER_STORAGE_KEY);
    await storage.remove(ELEMENT_BLOCKER_DELETED_KEY);
    await storage.remove('autobrow_settings');
    await storage.remove(GoogleDriveSyncEngine.STORAGE_KEY);
  });

  it('sanitizes valid CSS selectors and rejects CSS injection payloads', () => {
    expect(sanitizeBlockSelector('  #promo-banner.ad-box  ')).toBe('#promo-banner.ad-box');
    expect(sanitizeBlockSelector('div[data-testid="upsell"] > span')).toBe('div[data-testid="upsell"] > span');
    expect(sanitizeBlockSelector('#foo { background: red }')).toBe('');
    expect(sanitizeBlockSelector('.ad; body { display: none }')).toBe('');
    expect(sanitizeBlockSelector('@import url(https://evil.test/x.css)')).toBe('');
    expect(sanitizeBlockSelector('.ad</style><script>alert(1)</script>')).toBe('');
    expect(sanitizeBlockSelector('/* comment */ .ad')).toBe('');
    expect(sanitizeBlockSelector('div[data-x="a;b"]')).toBe('div[data-x="a;b"]');
  });

  it('computes scope targets accurately and matches domain, subdomains, custom ports, exact URL, prefix, and all sites', () => {
    expect(buildScopeTarget('https://news.example.com/world?p=2', 'domain')).toEqual({
      hostname: 'news.example.com',
      urlPattern: 'news.example.com',
    });
    expect(buildScopeTarget('http://116.0.52.43:90/PunjabHighway/main', 'domain')).toEqual({
      hostname: '116.0.52.43:90',
      urlPattern: '116.0.52.43:90',
    });
    expect(buildScopeTarget('https://example.com/articles/12?tab=a', 'url_prefix')).toEqual({
      hostname: 'example.com',
      urlPattern: 'https://example.com/articles/12',
    });
    expect(buildScopeTarget('https://example.com/articles/12?tab=a', 'exact_url')).toEqual({
      hostname: 'example.com',
      urlPattern: 'https://example.com/articles/12?tab=a',
    });
    expect(buildScopeTarget('https://example.com/foo', 'all_sites')).toEqual({
      hostname: '*',
      urlPattern: '*',
    });

    const mkRule = (over: Partial<ElementBlockRule>): ElementBlockRule => ({
      id: 'r1',
      selector: '.banner',
      scope: 'domain',
      hostname: 'example.com',
      urlPattern: 'example.com',
      sourceUrl: 'https://example.com/',
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
      ...over,
    });

    const domRule = mkRule({});
    expect(doesBlockRuleMatchUrl(domRule, 'https://example.com/any')).toBe(true);
    expect(doesBlockRuleMatchUrl(domRule, 'https://sub.example.com/any')).toBe(true);
    expect(doesBlockRuleMatchUrl(domRule, 'https://notexample.com/any')).toBe(false);
    expect(doesBlockRuleMatchUrl(domRule, 'chrome://settings')).toBe(false);

    const exactRule = mkRule({
      scope: 'exact_url',
      urlPattern: 'https://example.com/page?id=5',
    });
    expect(doesBlockRuleMatchUrl(exactRule, 'https://example.com/page?id=5')).toBe(true);
    expect(doesBlockRuleMatchUrl(exactRule, 'https://example.com/page?id=6')).toBe(false);

    const prefixRule = mkRule({
      scope: 'url_prefix',
      urlPattern: 'https://example.com/docs',
    });
    expect(doesBlockRuleMatchUrl(prefixRule, 'https://example.com/docs/intro')).toBe(true);
    expect(doesBlockRuleMatchUrl(prefixRule, 'https://example.com/blog')).toBe(false);

    const allRule = mkRule({ scope: 'all_sites', hostname: '*', urlPattern: '*' });
    expect(doesBlockRuleMatchUrl(allRule, 'https://other.org/test')).toBe(true);
  });

  it('builds per-rule display:none CSS and applies or removes <style> cleanly via DOM-safe textContent', () => {
    const rules: ElementBlockRule[] = [
      {
        id: 'b1',
        selector: '#cookie-wall',
        scope: 'domain',
        hostname: 'example.com',
        urlPattern: 'example.com',
        sourceUrl: 'https://example.com',
        enabled: true,
        createdAt: 10,
        updatedAt: 10,
      },
      {
        id: 'b2',
        selector: '.disabled-ad',
        scope: 'domain',
        hostname: 'example.com',
        urlPattern: 'example.com',
        sourceUrl: 'https://example.com',
        enabled: false,
        createdAt: 10,
        updatedAt: 10,
      },
      {
        id: 'b3',
        selector: '#bad { evil }',
        scope: 'all_sites',
        hostname: '*',
        urlPattern: '*',
        sourceUrl: '',
        enabled: true,
        createdAt: 10,
        updatedAt: 10,
      },
    ];

    const css = buildElementBlockerCss(rules, 'https://example.com/home');
    expect(css).toContain('#cookie-wall { display: none !important; visibility: hidden !important; pointer-events: none !important; }');
    expect(css).not.toContain('.disabled-ad');
    expect(css).not.toContain('evil');

    const headChildren: any[] = [];
    let existingStyle: any = null;
    const mockDoc: any = {
      head: {
        appendChild: (el: any) => {
          headChildren.push(el);
          existingStyle = el;
        },
      },
      createElement: (tag: string) => ({
        tagName: tag.toUpperCase(),
        id: '',
        attrs: {} as Record<string, string>,
        textContent: '',
        setAttribute(k: string, v: string) {
          this.attrs[k] = v;
        },
        remove() {
          if (existingStyle === this) existingStyle = null;
        },
      }),
      getElementById: (id: string) => (existingStyle && existingStyle.id === id ? existingStyle : null),
    };

    applyElementBlockerStyle(mockDoc, css);
    expect(headChildren).toHaveLength(1);
    expect(existingStyle.id).toBe(ELEMENT_BLOCKER_STYLE_ID);
    expect(existingStyle.textContent).toBe(css);

    removeElementBlockerStyle(mockDoc);
    expect(existingStyle).toBeNull();
  });

  it('supports CRUD, deduplication, deletion tombstones, and Google Drive AppData smart-merge sync', async () => {
    const r1 = await storage.saveElementBlockRule({
      selector: '#sidebar-promo',
      scope: 'domain',
      hostname: 'example.com',
      urlPattern: 'example.com',
      sourceUrl: 'https://example.com/news',
      label: 'Sidebar Promo',
      enabled: true,
    });
    expect(r1.id).toMatch(/^blk_/);

    // Deduplicate identical selector + scope + urlPattern
    const r1Dup = await storage.saveElementBlockRule({
      selector: '  #sidebar-promo ',
      scope: 'domain',
      hostname: 'example.com',
      urlPattern: 'example.com',
      sourceUrl: 'https://example.com/news',
      label: 'Updated Promo',
      enabled: true,
    });
    expect(r1Dup.id).toBe(r1.id);
    expect((await storage.getElementBlockRules()).length).toBe(1);

    await storage.toggleElementBlockRule(r1.id, false);
    expect((await storage.getElementBlockRules())[0].enabled).toBe(false);

    const r2 = await storage.saveElementBlockRule({
      selector: '.floating-chat',
      scope: 'all_sites',
      hostname: '*',
      urlPattern: '*',
      sourceUrl: '',
      enabled: true,
    });

    const cloudPayload = await GoogleDriveSyncEngine.buildCloudPayload();
    expect(cloudPayload.blockedElements?.length).toBe(2);

    // Delete r1 locally (records tombstone) then apply cloud payload where r1 still exists from earlier timestamp
    await storage.deleteElementBlockRule(r1.id);
    const deleted = await storage.getDeletedElementBlockIds();
    expect(deleted[r1.id]).toBeTypeOf('number');

    const remoteNewRule: ElementBlockRule = {
      id: 'blk_remote_new',
      selector: '.cookie-modal',
      scope: 'domain',
      hostname: 'remote.org',
      urlPattern: 'remote.org',
      sourceUrl: 'https://remote.org/',
      enabled: true,
      createdAt: Date.now() + 5000,
      updatedAt: Date.now() + 5000,
    };

    const merged = mergeElementBlockRules(
      await storage.getElementBlockRules(),
      [...(cloudPayload.blockedElements || []), remoteNewRule],
      deleted,
      'smart_merge'
    );
    expect(merged.some((r) => r.id === r1.id)).toBe(false);
    expect(merged.some((r) => r.id === r2.id)).toBe(true);
    expect(merged.some((r) => r.id === 'blk_remote_new')).toBe(true);

    // Verify full applyCloudPayloadLocally preserves deleted r1 suppression & imports remote rule
    await GoogleDriveSyncEngine.applyCloudPayloadLocally(
      {
        ...cloudPayload,
        blockedElements: [...(cloudPayload.blockedElements || []), remoteNewRule],
      },
      'smart_merge'
    );
    const finalRules = await storage.getElementBlockRules();
    expect(finalRules.some((r) => r.id === r1.id)).toBe(false);
    expect(finalRules.some((r) => r.id === 'blk_remote_new')).toBe(true);
  });

  it('passes AMO static safety checks (zero innerHTML / outerHTML / insertAdjacentHTML / eval)', () => {
    const engineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/utils/element-blocker.ts'),
      'utf8'
    );
    const pickerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/entrypoints/element-blocker-picker.ts'),
      'utf8'
    );
    for (const src of [engineSrc, pickerSrc]) {
      expect(src).not.toMatch(/\.innerHTML\s*=/);
      expect(src).not.toMatch(/\.outerHTML\s*=/);
      expect(src).not.toMatch(/insertAdjacentHTML\s*\(/);
      expect(src).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
    }
  });
});

describe('v1.7.1 Element Picker direct injection & bundle hygiene', () => {
  it('keeps element-blocker-picker.ts independent of webext/builtin-portal-scripts, auto-starts on injection, and applies CSS immediately', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const pickerSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/entrypoints/element-blocker-picker.ts'),
      'utf8'
    );
    const backgroundSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/entrypoints/background.ts'),
      'utf8'
    );
    const popupSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/entrypoints/popup/App.tsx'),
      'utf8'
    );

    expect(pickerSource).not.toContain('../utils/webext');
    expect(pickerSource).not.toContain('builtin-portal-scripts');
    expect(pickerSource).toContain('applyElementBlockerStyle(');
    expect(pickerSource).not.toContain('if (w.__autobrowPendingBlockerPickerStart)');
    expect(pickerSource).toContain('instance.start();');

    expect(backgroundSource).toContain('const targetTabId = message.tabId ?? sender.tab?.id;');
    expect(popupSource).toContain("type: 'INJECT_ELEMENT_BLOCKER_PICKER'");
  });
});

describe('v1.7.3 Element Blocker URL feasibility, file:// support & hardened picker mounting', () => {
  it('supports http, https, non-standard ports, and file:// URLs while excluding browser internals and extension stores', async () => {
    const {
      isBlockableUrl,
      buildScopeTarget,
      doesBlockRuleMatchUrl,
    } = await import('../src/utils/element-blocker');

    expect(isBlockableUrl('http://116.0.52.43:90/PunjabHighway/')).toBe(true);
    expect(isBlockableUrl('https://example.com/path?a=1')).toBe(true);
    expect(isBlockableUrl('file:///C:/test.html')).toBe(true);
    expect(isBlockableUrl('chrome://extensions')).toBe(false);
    expect(isBlockableUrl('about:config')).toBe(false);
    expect(isBlockableUrl('moz-extension://abc/options.html')).toBe(false);
    expect(isBlockableUrl('https://chromewebstore.google.com/detail/xyz')).toBe(false);
    expect(isBlockableUrl('https://addons.mozilla.org/en-US/firefox/')).toBe(false);

    const domainTarget = buildScopeTarget('file:///C:/Users/demo/page.html', 'domain');
    expect(domainTarget).toEqual({ hostname: 'local-file', urlPattern: 'local-file' });
    const exactTarget = buildScopeTarget('file:///C:/Users/demo/page.html', 'exact_url');
    expect(
      doesBlockRuleMatchUrl(
        {
          id: 'r_file',
          selector: '.banner',
          scope: 'exact_url',
          hostname: exactTarget.hostname,
          urlPattern: exactTarget.urlPattern,
          sourceUrl: 'file:///C:/Users/demo/page.html',
          enabled: true,
          createdAt: 1,
          updatedAt: 1,
        },
        'file:///C:/Users/demo/page.html'
      )
    ).toBe(true);
  });

  it('hardens element-blocker-picker.ts root mount, pointer blocking, and mounted return status', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const pickerSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/entrypoints/element-blocker-picker.ts'),
      'utf8'
    );

    expect(pickerSource).toContain('document.documentElement || document.body');
    expect(pickerSource).toContain("document.addEventListener('pointerdown', this.handlePointerBlock, true)");
    expect(pickerSource).toContain("document.addEventListener('mousedown', this.handlePointerBlock, true)");
    expect(pickerSource).toContain('return { mounted: true };');
    expect(pickerSource).not.toContain("from '../utils/webext'");
  });
});
