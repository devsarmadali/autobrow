import { describe, it, expect, beforeEach, vi } from 'vitest';
import pkg from '../package.json';
import {
  INITIAL_SCRIPTS,
  EXCEL_DEFAULT_MAX_ROWS,
  isStarterTemplateScript,
  storage,
} from '../src/utils/storage';
import {
  isExcelBatchTargetUrl,
  normalizeExcelUrlPatterns,
} from '../src/utils/matcher';
import { ExcelBatchRunner } from '../src/utils/automation-modules/excel-runner';
import { ScheduleEngine } from '../src/utils/automation-modules/scheduler';
import {
  EXTENSION_VERSION,
  MAX_VERSION_HISTORY_ENTRIES,
  VERSION_HISTORY,
  getExtensionVersion,
} from '../src/utils/version';

describe('v1.3.0 Behavior: On-Demand Excel HUD, Multi-Site Rules, 500-Row Limit, Disabled Templates & Version History', () => {
  beforeEach(async () => {
    await storage.remove('autobrow_scripts');
    await storage.remove('autobrow_settings');
    await storage.remove('autobrow_migration_v13_done');
  });

  it('keeps extension version unfrozen, synced with package.json, and caps changelog history to the 3 latest releases', () => {
    expect(EXTENSION_VERSION).toBe('1.8.10');
    expect(pkg.version).toBe(EXTENSION_VERSION);
    expect(getExtensionVersion()).toBe(EXTENSION_VERSION);
    expect(MAX_VERSION_HISTORY_ENTRIES).toBe(3);
    expect(VERSION_HISTORY.length).toBe(3);
    expect(VERSION_HISTORY[0].version).toBe(EXTENSION_VERSION);
    expect(VERSION_HISTORY[0].tag).toBe('Latest');
  });

  it('keeps all built-in starter & template scripts disabled by default and disables auto-mount by default', async () => {
    expect(INITIAL_SCRIPTS.length).toBeGreaterThan(0);
    for (const script of INITIAL_SCRIPTS) {
      expect(script.enabled).toBe(false);
      expect(isStarterTemplateScript(script)).toBe(true);
    }

    const settings = await storage.getSettings();
    expect(settings.excelBatchAutoMount).toBe(false);
    expect(settings.hiptHudAutoMount).toBe(false);
    expect(settings.enableElementBlocker).toBe(true);
    expect(settings.enableStarterScripts).toBe(false);
    expect(settings.excelMaxRows).toBe(500);
    expect(EXCEL_DEFAULT_MAX_ROWS).toBe(500);
  });

  it('migrates previously enabled starter scripts to disabled while preserving custom user scripts', async () => {
    const legacyScripts = [
      {
        ...INITIAL_SCRIPTS.find((s) => s.id === 'script-chatgpt-excel-batch')!,
        enabled: true,
        description: 'Loads an Excel (.xlsx / .csv) file, loops through ~200 rows',
      },
      {
        id: 'script_user_custom_1',
        name: 'My Custom Automation',
        version: '1.0.0',
        matches: ['https://chatgpt.com/*'],
        includes: [],
        excludes: [],
        runAt: 'document-idle' as const,
        grants: [],
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        code: '// ==UserScript==\n// @name My Custom Automation\n// @match https://chatgpt.com/*\n// ==/UserScript==\nconsole.log("ok");',
      },
    ];

    await storage.set('autobrow_scripts', legacyScripts);
    const loaded = await storage.getScripts();

    const migratedExcel = loaded.find((s) => s.id === 'script-chatgpt-excel-batch')!;
    const customScript = loaded.find((s) => s.id === 'script_user_custom_1')!;

    expect(migratedExcel.enabled).toBe(false);
    expect(migratedExcel.description).toContain('up to 500 rows');
    expect(customScript.enabled).toBe(true);
    expect(customScript.matches).toEqual(['https://chatgpt.com/*']);
  });

  it('supports configurable websites, bare domains, wildcards, and empty pattern lists for Excel Batch HUD', () => {
    const normalized = normalizeExcelUrlPatterns([
      'claude.ai',
      'https://chatgpt.com*',
      'gemini.google.com/app*',
      '  ',
    ]);
    expect(normalized).toEqual([
      '*://claude.ai/*',
      'https://chatgpt.com/*',
      '*://gemini.google.com/app*',
    ]);

    expect(isExcelBatchTargetUrl('https://claude.ai/new', false, normalized)).toBe(true);
    expect(isExcelBatchTargetUrl('https://chatgpt.com/c/abc-123', false, normalized)).toBe(true);
    expect(isExcelBatchTargetUrl('https://gemini.google.com/app/999', false, normalized)).toBe(true);
    expect(isExcelBatchTargetUrl('https://grok.com/', false, normalized)).toBe(false);
    expect(isExcelBatchTargetUrl('https://chatgpt.com/', false, [])).toBe(false);
  });

  it('enforces a 500-row batch capacity in ExcelBatchRunner (up from 200 rows)', () => {
    expect(ExcelBatchRunner.MAX_BATCH_ROWS).toBe(500);

    const runner = new ExcelBatchRunner();
    const table500 = [['Prompt'], ...Array.from({ length: 500 }, (_, idx) => [`Scene prompt #${idx + 1}`])];
    const extracted500 = runner.extractRows(table500, 'col_0', true);
    expect(extracted500.length).toBe(500);
    expect(extracted500[0]).toBe('Scene prompt #1');
    expect(extracted500[499]).toBe('Scene prompt #500');

    const table650 = [['Prompt'], ...Array.from({ length: 650 }, (_, idx) => [`Scene prompt #${idx + 1}`])];
    const capped = runner.extractRows(table650, 'col_0', true);
    expect(capped.length).toBe(500);
    expect(capped[499]).toBe('Scene prompt #500');
  });

  it('keeps manually launched Excel HUD visible across SPA route changes on any website', () => {
    const attrs: Record<string, string> = { 'data-autobrow-manual': '1' };
    const mockHud: any = {
      id: 'autobrow-excel-hud',
      style: { display: 'block' },
      setAttribute: vi.fn((k: string, v: string) => {
        attrs[k] = v;
      }),
      getAttribute: vi.fn((k: string) => attrs[k] ?? null),
      removeAttribute: vi.fn((k: string) => {
        delete attrs[k];
      }),
    };

    const origDoc = (globalThis as any).document;
    (globalThis as any).document = {
      getElementById: vi.fn((id: string) => (id === 'autobrow-excel-hud' ? mockHud : null)),
    };

    try {
      ExcelBatchRunner.handleRouteChange('https://claude.ai/chat/12345', false);
      expect(mockHud.style.display).toBe('block');
      expect(attrs['data-autobrow-hidden']).toBeUndefined();
    } finally {
      (globalThis as any).document = origDoc;
    }
  });

  it('defaults global scriptsEnabled to true, persists false, and pauses scheduled runs when off', async () => {
    const initial = await storage.getSettings();
    expect(initial.scriptsEnabled).toBe(true);

    const script = await storage.saveScript({
      id: 'script_sched_guard_test',
      name: 'Sched Guard Test',
      namespace: 'autobrow',
      version: '1.0.0',
      matches: ['https://example.com/*'],
      includes: [],
      excludes: [],
      runAt: 'document-idle',
      grants: ['none'],
      code: '// noop',
      enabled: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const sched = await ScheduleEngine.saveSchedule({
      id: 'sched_guard_1',
      scriptId: script.id,
      scriptName: script.name,
      targetUrl: 'https://example.com/',
      scheduleType: 'interval',
      intervalMinutes: 60,
      autoClose: false,
      enabled: true,
    });

    await storage.saveSettings({ scriptsEnabled: false });
    const afterOff = await storage.getSettings();
    expect(afterOff.scriptsEnabled).toBe(false);

    const res = await ScheduleEngine.executeScheduledTask(sched.id);
    expect(res.success).toBe(false);
    expect(res.error).toBe('Scripts engine is turned off');

    await ScheduleEngine.removeSchedule(sched.id);
    await storage.saveSettings({ scriptsEnabled: true });
  });
});
