import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { storage } from '../src/utils/storage';
import {
  BUILTIN_PORTAL_SCRIPTS,
  deduplicateBuiltinPortalScripts,
} from '../src/utils/builtin-portal-scripts';
import { mergeImportedScripts, parseImportedScriptFiles } from '../src/utils/script-archive';
import { GoogleDriveSyncEngine } from '../src/utils/automation-modules/google-drive-sync';
import {
  DEFAULT_ZOOM_PROFILES,
  PageUtilityWidgets,
  resetZoomProfilesCache,
  saveZoomProfilesConfig,
  upsertZoomRule,
} from '../src/utils/automation-modules/page-utilities';
import { ActionRecorderEngine } from '../src/utils/automation-modules/action-recorder';
import { doesScriptMatchUrl } from '../src/utils/matcher';
import {
  extractMacroStepsFromRecordedCode,
  isRecordedFlowScript,
} from '../src/utils/recorded-script-runner';
import { MacroEngine } from '../src/utils/automation-modules/macro-engine';
import type { UserScript } from '../src/types/script';

describe('v1.8.0 State Preservation, Zoom Activation & Recorded Flow Runner', () => {
  const origDoc = (globalThis as any).document;
  const origWin = (globalThis as any).window;
  const origChrome = (globalThis as any).chrome;

  beforeEach(async () => {
    resetZoomProfilesCache();
    PageUtilityWidgets.destroy();
    await storage.remove('autobrow_scripts');
    await storage.remove('autobrow_deleted_script_ids');
    await storage.remove('autobrow_workflows');
    await storage.remove('autobrow_hipt_completed_ledger_v1');
    await storage.remove('autobrow_hipt_arrear_ledger_v1');
    await storage.remove('autobrow_zoom_profiles_v1');
  });

  afterEach(() => {
    PageUtilityWidgets.destroy();
    (globalThis as any).document = origDoc;
    (globalThis as any).window = origWin;
    (globalThis as any).chrome = origChrome;
    vi.restoreAllMocks();
  });

  it('preserves enabled state and does not regress updatedAt during built-in script upgrades', async () => {
    await storage.set('autobrow_migration_v166_done', true);
    const builtin = BUILTIN_PORTAL_SCRIPTS.find((s) => s.id === 'builtin-hipt-add-property')!;
    const toggleTime = Date.now() - 5000;

    await storage.set('autobrow_scripts', [
      {
        ...builtin,
        version: '1.0.0',
        enabled: true,
        updatedAt: toggleTime,
        stateUpdatedAt: toggleTime,
        builtinUserModified: false,
      },
    ]);

    const upgraded = await storage.getScripts();
    const target = upgraded.find((s) => s.id === builtin.id)!;
    expect(target.version).toBe(builtin.version);
    expect(target.enabled).toBe(true);
    expect(target.stateUpdatedAt).toBe(toggleTime);
    expect(target.updatedAt).toBeGreaterThanOrEqual(toggleTime);
  });

  it('deduplicateBuiltinPortalScripts picks the enabled state from the newest stateUpdatedAt', () => {
    const builtin = BUILTIN_PORTAL_SCRIPTS.find((s) => s.id === 'builtin-uipt-pt5-challan')!;
    const result = deduplicateBuiltinPortalScripts([
      {
        ...builtin,
        enabled: false,
        updatedAt: 5000,
        stateUpdatedAt: 1000,
      },
      {
        ...builtin,
        id: 'script_dup_older_ver',
        version: '1.0.0',
        enabled: true,
        updatedAt: 4000,
        stateUpdatedAt: 9000,
      },
    ]);

    expect(result.scripts).toHaveLength(1);
    expect(result.scripts[0].id).toBe(builtin.id);
    expect(result.scripts[0].enabled).toBe(true);
    expect(result.scripts[0].stateUpdatedAt).toBe(9000);
  });

  it('mergeImportedScripts preserves existing enabled state for custom scripts when updating via .user.js', async () => {
    const existing: UserScript[] = [
      {
        id: 'script_custom_1',
        name: 'My Portal Script',
        namespace: 'custom.ns',
        version: '1.0.0',
        matches: ['https://example.com/*'],
        includes: [],
        excludes: [],
        runAt: 'document-idle',
        grants: ['none'],
        enabled: false,
        createdAt: 1000,
        updatedAt: 5000,
        stateUpdatedAt: 5000,
        code: '// v1',
      },
    ];

    const parsed = await parseImportedScriptFiles([
      {
        name: 'my-portal.user.js',
        text: `// ==UserScript==
// @name My Portal Script
// @namespace custom.ns
// @version 1.1.0
// @match https://example.com/*
// ==/UserScript==
console.log('v1.1');`,
      },
    ]);

    const { mergedToSave, updatedCount } = mergeImportedScripts(existing, parsed.scripts);
    expect(updatedCount).toBe(1);
    expect(mergedToSave[0].id).toBe('script_custom_1');
    expect(mergedToSave[0].version).toBe('1.1.0');
    expect(mergedToSave[0].enabled).toBe(false);
    expect(mergedToSave[0].stateUpdatedAt).toBe(5000);
  });

  it('GoogleDriveSyncEngine smart-merges stateUpdatedAt and HIPT ledgers + zoomProfiles', async () => {
    const builtin = BUILTIN_PORTAL_SCRIPTS.find((s) => s.id === 'builtin-hipt-add-property')!;
    const localToggleAt = 1790000020000;
    const remoteOlderToggleAt = 1790000010000;

    await storage.set('autobrow_scripts', [
      {
        ...builtin,
        version: '1.0.1',
        enabled: true,
        updatedAt: localToggleAt,
        stateUpdatedAt: localToggleAt,
      },
    ]);
    await storage.set('autobrow_hipt_completed_ledger_v1', {
      'V-9-1': { unitKey: 'V-9-1', propertyNo: '1', serialNo: '1', savedAt: 200 },
    });

    await GoogleDriveSyncEngine.applyCloudPayloadLocally(
      {
        scripts: [
          {
            ...builtin,
            version: builtin.version,
            enabled: false,
            updatedAt: localToggleAt + 5000,
            stateUpdatedAt: remoteOlderToggleAt,
          },
        ],
        hiptCompletedLedger: {
          'V-9-2': { unitKey: 'V-9-2', propertyNo: '2', serialNo: '2', savedAt: 300 },
        },
        hiptArrearLedger: {
          'V-9-1': { unitKey: 'V-9-1', systemPin: 'PH-1', propertyNo: '1', serialNo: '1', savedAt: 400 },
        },
        zoomProfiles: upsertZoomRule(
          { profiles: [...DEFAULT_ZOOM_PROFILES], rules: [] },
          { scope: 'domain', pattern: '116.0.52.43', zoomPercent: 95 }
        ),
      },
      'smart_merge'
    );

    const after = await storage.getScripts();
    const target = after.find((s) => s.id === builtin.id)!;
    expect(target.version).toBe(builtin.version);
    expect(target.enabled).toBe(true);
    expect(target.stateUpdatedAt).toBe(localToggleAt);

    const fed = await storage.get<Record<string, any>>('autobrow_hipt_completed_ledger_v1', {});
    expect(Object.keys(fed)).toEqual(expect.arrayContaining(['V-9-1', 'V-9-2']));

    const arr = await storage.get<Record<string, any>>('autobrow_hipt_arrear_ledger_v1', {});
    expect(arr['V-9-1']?.systemPin).toBe('PH-1');

    const z = await storage.get<any>('autobrow_zoom_profiles_v1', { rules: [] });
    expect(z.rules).toHaveLength(1);
    expect(z.rules[0].pattern).toBe('116.0.52.43');
  });

  it('does not mount PageUtilityWidgets dock when URL has no matching custom zoom rule', async () => {
    const bodyChildren: any[] = [];
    const mkNode = (tag: string) => {
      const n: any = {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        textContent: '',
        style: { cssText: '' },
        children: [] as any[],
        shadowRoot: null as any,
        setAttribute(k: string, v: string) {
          if (k === 'id') n.id = v;
        },
        appendChild(c: any) {
          n.children.push(c);
          return c;
        },
        replaceChildren(...args: any[]) {
          n.children.length = 0;
          n.children.push(...args);
        },
        addEventListener() {},
        attachShadow() {
          n.shadowRoot = mkNode('SHADOW');
          return n.shadowRoot;
        },
        remove() {
          const idx = bodyChildren.indexOf(n);
          if (idx >= 0) bodyChildren.splice(idx, 1);
        },
      };
      return n;
    };

    const memStore: Record<string, any> = {};
    (globalThis as any).document = {
      body: {
        appendChild: (el: any) => bodyChildren.push(el),
      },
      createElement: (tag: string) => mkNode(tag),
      getElementById: (id: string) => bodyChildren.find((c) => c.id === id) || null,
    };
    (globalThis as any).window = {
      location: { href: 'https://unconfigured.example.com/dashboard' },
    };
    (globalThis as any).chrome = {
      runtime: { sendMessage: vi.fn().mockResolvedValue({ zoomFactor: 1.0 }) },
      storage: {
        local: {
          get: (_keys: any, cb: Function) => cb(memStore),
          set: (items: any, cb: Function) => {
            Object.assign(memStore, items);
            cb?.();
          },
        },
      },
    };

    // No rule saved -> dock must NOT mount
    await PageUtilityWidgets.configure({ hardRefresh: false, zoomProfiles: true });
    expect((globalThis as any).document.getElementById('autobrow-utility-dock')).toBeNull();

    // Add a custom zoom rule for a different domain -> still must NOT mount
    const otherCfg = upsertZoomRule(
      { profiles: [...DEFAULT_ZOOM_PROFILES], rules: [] },
      { scope: 'domain', pattern: 'other.example.org', zoomPercent: 90 }
    );
    await saveZoomProfilesConfig(otherCfg);
    await PageUtilityWidgets.configure({ hardRefresh: false, zoomProfiles: true });
    expect((globalThis as any).document.getElementById('autobrow-utility-dock')).toBeNull();

    // Add a custom zoom rule matching this URL -> dock mounts and displays 90%
    const matchedCfg = upsertZoomRule(otherCfg, {
      scope: 'domain',
      pattern: 'unconfigured.example.com',
      zoomPercent: 90,
    });
    await saveZoomProfilesConfig(matchedCfg);
    await PageUtilityWidgets.configure({ hardRefresh: false, zoomProfiles: true });
    const dock = (globalThis as any).document.getElementById('autobrow-utility-dock');
    expect(dock).not.toBeNull();
    expect(JSON.stringify(dock.shadowRoot.children)).toContain('90%');
  });

  it('preserves port in recorded @match URLs and executes recorded DSL steps without eval', async () => {
    const code = ActionRecorderEngine.generateUserScript(
      [
        {
          id: 'a1',
          type: 'click',
          selector: '#login-btn',
          clickType: 'left',
          timestamp: 100,
          delayFromPreviousMs: 0,
        },
        {
          id: 'a2',
          type: 'type',
          selector: '#username',
          value: 'ETIENTVHI2',
          timestamp: 200,
          delayFromPreviousMs: 100,
        },
        {
          id: 'a3',
          type: 'select',
          selector: '#division',
          value: 'Multan',
          timestamp: 300,
          delayFromPreviousMs: 100,
        },
        {
          id: 'a4',
          type: 'scroll',
          selector: 'window',
          value: '400',
          scrollY: 400,
          timestamp: 400,
          delayFromPreviousMs: 100,
        },
      ],
      {
        scriptName: 'Recorded Automation Flow',
        targetUrl: 'http://116.0.52.43:90/PunjabHighway/login',
      }
    );

    expect(code).toContain('// @match        http://116.0.52.43:90/*');

    const wf = ActionRecorderEngine.generateMacroWorkflow([], {
      targetUrl: 'http://116.0.52.43:90/PunjabHighway/login',
    });
    expect(wf.runAtUrlMatch).toBe('http://116.0.52.43:90/*');

    expect(
      doesScriptMatchUrl(
        { matches: ['http://116.0.52.43:90/*'] },
        'http://116.0.52.43:90/PunjabHighway/main/property/propertySearch'
      )
    ).toBe(true);

    expect(isRecordedFlowScript({ code })).toBe(true);

    const steps = extractMacroStepsFromRecordedCode(code);
    expect(steps.map((s) => s.type)).toEqual(['wait', 'click', 'wait', 'type', 'wait', 'select', 'scroll']);

    // Verify MacroEngine executes the parsed steps cleanly without eval
    const fakeEls: Record<string, any> = {
      '#login-btn': { tagName: 'BUTTON', isConnected: true },
      '#username': { tagName: 'INPUT', isConnected: true, value: '' },
      '#division': { tagName: 'SELECT', isConnected: true, value: '' },
    };
    (globalThis as any).document = {
      querySelector: (sel: string) => fakeEls[sel] || null,
      body: { scrollHeight: 1000 },
    };
    (globalThis as any).window = {
      scrollTo: vi.fn(),
      scrollBy: vi.fn(),
    };
    const mockHelper = {
      waitFor: vi.fn(async (sel: string) => fakeEls[sel] || null),
      click: vi.fn().mockResolvedValue(true),
      humanClick: vi.fn().mockResolvedValue(true),
      type: vi.fn().mockResolvedValue(true),
      humanType: vi.fn().mockResolvedValue(true),
      select: vi.fn().mockReturnValue(true),
      sleep: vi.fn().mockResolvedValue(undefined),
      toast: vi.fn(),
      log: vi.fn(),
    } as any;

    const result = await MacroEngine.executeWorkflow(
      {
        id: 'wf_test',
        name: 'Recorded Automation Flow',
        description: 'test',
        targetUrl: 'http://116.0.52.43:90/PunjabHighway/login',
        runAtUrlMatch: 'http://116.0.52.43:90/*',
        steps,
        createdAt: 1,
        updatedAt: 1,
      },
      mockHelper
    );
    expect(result.executedSteps).toBe(steps.length);
    expect(mockHelper.click).toHaveBeenCalledWith(fakeEls['#login-btn']);
    expect(mockHelper.type).toHaveBeenCalledWith(fakeEls['#username'], 'ETIENTVHI2', { clear: true });
    expect(mockHelper.select).toHaveBeenCalledWith(fakeEls['#division'], 'Multan');
  });

  it('repairs previously recorded portless @match rules from paired workflow targetUrl', async () => {
    await storage.set('autobrow_workflows', [
      {
        id: 'macro_legacy_port',
        name: 'Recorded Macro Flow',
        targetUrl: 'http://116.0.52.43:90/PunjabHighway/login',
        steps: [],
      },
    ]);
    await storage.set('autobrow_scripts', [
      {
        id: 'script_legacy_rec',
        name: 'Recorded Automation Flow',
        namespace: 'autobrow.recorded',
        version: '1.0.0',
        matches: ['http://116.0.52.43/*'],
        includes: [],
        excludes: [],
        runAt: 'document-idle',
        grants: ['GM_log'],
        tags: ['recorded'],
        enabled: true,
        createdAt: 1000,
        updatedAt: 1000,
        code: '// @match http://116.0.52.43/*\n// @namespace autobrow.recorded',
      },
    ]);

    const loaded = await storage.getScripts();
    const rec = loaded.find((s) => s.id === 'script_legacy_rec')!;
    expect(rec.matches).toEqual(['http://116.0.52.43:90/*']);
    expect(rec.code).toContain('http://116.0.52.43:90/*');
  });
});
