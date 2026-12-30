import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_PORTAL_ENTRIES,
  BUILTIN_PORTAL_SCRIPTS,
  RETIRED_BUILTIN_PORTAL_SCRIPT_IDS,
  findBuiltinPortalEntryByLegacyName,
  getBuiltinPortalEntry,
  isBuiltinPortalScript,
  isBuiltinPortalScriptUnmodified,
} from '../src/utils/builtin-portal-scripts';
import { parseUserScript } from '../src/utils/parser';
import { doesScriptMatchUrl } from '../src/utils/matcher';
import { isStarterTemplateScript, storage } from '../src/utils/storage';

describe('Pre-loaded Cross-Browser Built-in Portal Scripts', () => {
  beforeEach(async () => {
    await storage.remove('autobrow_scripts');
    await storage.remove('autobrow_deleted_script_ids');
    await storage.remove('autobrow_migration_v13_done');
  });

  it('registers all 12 built-in portal scripts with valid metadata and files on disk', () => {
    expect(BUILTIN_PORTAL_ENTRIES.length).toBe(12);
    expect(BUILTIN_PORTAL_SCRIPTS.length).toBe(12);

    const enabledCount = BUILTIN_PORTAL_SCRIPTS.filter((s) => s.enabled).length;
    const disabledCount = BUILTIN_PORTAL_SCRIPTS.filter((s) => !s.enabled).length;
    expect(enabledCount).toBe(10);
    expect(disabledCount).toBe(2);

    expect(getBuiltinPortalEntry('builtin-hipt-add-property')?.defaultEnabled).toBe(false);
    expect(getBuiltinPortalEntry('builtin-hipt-owner-occupier')?.defaultEnabled).toBe(false);
    expect(RETIRED_BUILTIN_PORTAL_SCRIPT_IDS.has('builtin-pt10-combined')).toBe(true);
    expect(RETIRED_BUILTIN_PORTAL_SCRIPT_IDS.has('builtin-pt10-current')).toBe(true);

    for (const entry of BUILTIN_PORTAL_ENTRIES) {
      const diskPath = path.resolve(process.cwd(), 'src', entry.file);
      expect(fs.existsSync(diskPath)).toBe(true);

      const { metadata } = parseUserScript(entry.code);
      expect(metadata.name.trim().length).toBeGreaterThan(3);
      expect(metadata.matches.length + metadata.includes.length).toBeGreaterThan(0);
      expect(isBuiltinPortalScript(entry.script)).toBe(true);
      expect(isBuiltinPortalScriptUnmodified(entry.script)).toBe(true);
      expect(isStarterTemplateScript(entry.script)).toBe(false);
    }
  });

  it('matches exact Excise / SF / Punjab Highway URLs including ports and query strings, and rejects unrelated URLs', () => {
    const byId = (id: string) => BUILTIN_PORTAL_SCRIPTS.find((s) => s.id === id)!;

    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-pt5-challan'),
        'http://116.0.52.52:82/Property/SearchPropertyETI'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-pt5-challan'),
        'http://116.0.52.52:9999/Property/SearchPropertyETI'
      )
    ).toBe(false);

    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-print-challan'),
        'http://116.0.52.52:82/PT10/SearchIssuedPT10'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-print-challan'),
        'http://116.0.52.52:9999/PT10/SearchIssuedPT10'
      )
    ).toBe(false);

    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-calc-tax'),
        'http://116.0.52.52:82/Property/SearchPropertyETI'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-calc-tax'),
        'http://116.0.52.52:82/Property/SearchProperty'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-calc-tax'),
        'http://116.0.52.52:9999/Property/SearchPropertyETI'
      )
    ).toBe(false);

    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-menu-autoscroll'),
        'http://116.0.52.52:82/Property/SearchPropertyETI'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-menu-autoscroll'),
        'http://116.0.52.52:82/Property/SearchProperty'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-menu-autoscroll'),
        'http://116.0.52.52:9999/Property/SearchPropertyETI'
      )
    ).toBe(false);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-menu-autoscroll'),
        'http://116.0.52.52:82/PT10/SearchIssuedPT10'
      )
    ).toBe(false);

    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-auto-adjust-pt5'),
        'http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId=12345'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-auto-adjust-pt5'),
        'http://116.0.52.52:82/TaxReports/PaymentDetails'
      )
    ).toBe(false);

    expect(
      doesScriptMatchUrl(
        byId('builtin-sf-print-challan'),
        'http://116.0.52.43:7925/sfPt5Search'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-sf-search-unissued'),
        'http://116.0.52.43:7925/sfSearch'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-add-property'),
        'http://116.0.52.52:82/Property/AddProperty'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-newproperty-submit'),
        'http://116.0.52.52:82/Property/NewProperty'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-uipt-dc-value'),
        'http://116.0.52.52:82/DCValue/ViewDCPropertyValueNew?id=1'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-hipt-add-property'),
        'http://116.0.52.43:90/PunjabHighway/property/addEditProperty'
      )
    ).toBe(true);
    expect(
      doesScriptMatchUrl(
        byId('builtin-hipt-owner-occupier'),
        'http://116.0.52.43:90/PunjabHighway/property/addEditProperty'
      )
    ).toBe(true);
  });

  it('passes strict Mozilla AMO static safety checks (no eval, no dynamic innerHTML, guarded load events)', () => {
    for (const entry of BUILTIN_PORTAL_ENTRIES) {
      expect(entry.code).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
      expect(entry.code).not.toMatch(/\.outerHTML\s*=|insertAdjacentHTML/);
      expect(entry.code).not.toMatch(/root\.innerHTML\s*=/);
      expect(entry.code).not.toMatch(/\$\(['"]sections['"]\)\.innerHTML\s*=/);

      const tplMatch = entry.code.match(/tpl\.innerHTML = `([\s\S]*?)`;/);
      if (tplMatch) {
        expect(tplMatch[1]).not.toMatch(/\$\{/);
      }

      if (entry.code.includes("addEventListener('load'")) {
        expect(entry.code).toContain("document.readyState === 'complete'");
      }

      expect(entry.script.namespace).toBe('autobrow');
      expect(entry.script.author).toBe('Autobrow');
      expect(entry.code).not.toMatch(/tampermonkey|violentmonkey/i);
    }
  });

  it('ensures v1.8.3 draggable UI, theme-awareness, non-blocking close, and SPA route hook upgrades across built-in scripts', () => {
    const panelIds = [
      'builtin-uipt-pt5-challan',
      'builtin-uipt-print-challan',
      'builtin-uipt-calc-tax',
      'builtin-sf-print-challan',
      'builtin-sf-search-unissued',
      'builtin-uipt-add-property',
      'builtin-newproperty-submit',
      'builtin-uipt-dc-value',
      'builtin-hipt-add-property',
      'builtin-hipt-owner-occupier',
    ];
    for (const id of panelIds) {
      const entry = getBuiltinPortalEntry(id)!;
      expect(entry.code).toContain('abAttachDrag(');
      expect(entry.code).toContain('data-theme="dark"');
      expect(entry.code).toContain('autobrow:builtin-log');
      expect(entry.code).toContain('autobrow:builtin-route-sync');
      expect(entry.code).not.toContain('window.confirm(');
    }

    const hiptAdd = getBuiltinPortalEntry('builtin-hipt-add-property')!;
    const hiptOcc = getBuiltinPortalEntry('builtin-hipt-owner-occupier')!;
    expect(hiptAdd.code).toContain('MutationObserver');
    expect(hiptAdd.code).not.toMatch(/setInterval\s*\(\s*\(\)\s*=>\s*\{\s*if\s*\(!document\.body\)/);
    expect(hiptOcc.code).toContain('oConstrType');
    expect(hiptOcc.code).toContain('No occupier added yet');
    expect(hiptOcc.code).toContain('MutationObserver');

    const menuAutoScroll = getBuiltinPortalEntry('builtin-uipt-menu-autoscroll')!;
    expect(menuAutoScroll.code).toContain('actionContextSubMenu');
    expect(menuAutoScroll.code).toContain('ab-uipt-menu-scroll-spacer');
    expect(menuAutoScroll.code).toContain('requestAnimationFrame');
    expect(menuAutoScroll.code).not.toMatch(/\bfetch\s*\(|XMLHttpRequest/);

    for (const id of [
      'builtin-uipt-pt5-challan',
      'builtin-uipt-calc-tax',
      'builtin-uipt-print-challan',
    ]) {
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain('sheetAutoSyncBtn');
      expect(code).not.toMatch(/\bfetch\s*\(|XMLHttpRequest/);
    }
    expect(getBuiltinPortalEntry('builtin-uipt-pt5-challan')!.code).toContain(
      'autobrow:uipt-sheet-ingest-properties'
    );
    expect(getBuiltinPortalEntry('builtin-uipt-calc-tax')!.code).toContain(
      'autobrow:uipt-sheet-ingest-properties'
    );
    expect(getBuiltinPortalEntry('builtin-uipt-print-challan')!.code).toContain(
      'autobrow:uipt-sheet-ingest-issued'
    );

    const contentSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'entrypoints', 'content.ts'),
      'utf8'
    );
    expect(contentSource).toContain('function dispatchToPage(');
    expect(contentSource).toContain('cloneInto');
    expect(contentSource).toContain('readPageEventDetail(');
    const rawDispatches = contentSource.match(/window\.dispatchEvent\(\s*new CustomEvent\(/g) || [];
    expect(rawDispatches).toHaveLength(1);
    expect(contentSource).toContain('window.dispatchEvent(new CustomEvent(eventName, { detail: safeDetail }));');

    for (const id of [
      'builtin-uipt-pt5-challan',
      'builtin-uipt-calc-tax',
      'builtin-uipt-print-challan',
    ]) {
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain('JSON.stringify(Object.assign({ requestId }');
      expect(code).toContain('Extension bridge did not respond');
      expect(code).toContain('clearTimeout(p.timer)');
      expect(code).toContain("ds.bind('requestEnd', onReqEnd)");
      expect(code).toContain('resp.Data.slice()');
      expect(code).toContain('if (gotRequestEnd) gotPostChange = true;');
      expect(code).toContain('Array.from(d)');
      expect(code).toContain('miniStopBtn');
      expect(code).toContain('sheetScopeBadge');
      expect(code).toContain('readPortalFilterScope');
      expect(code).toContain('applyCascadeFilterScope');
      expect(code).toContain('ddllocalityeto');
      expect(code).toContain('_requestInProgress');
      expect(code).toContain('skip, take: pageSize');
      expect(code).toContain('consecutiveZeroAdded');
      expect(code).toContain('switching to smaller batch');
    }

    for (const id of ['builtin-uipt-pt5-challan', 'builtin-uipt-calc-tax']) {
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain('Select a Locality filter first before running Auto Sync Portal.');
      expect(code).toContain('resetPortalFiltersAfterAutoSync');
      expect(code).toContain('Select a Locality first to Auto Sync');
    }

    const printCode = getBuiltinPortalEntry('builtin-uipt-print-challan')!.code;
    expect(printCode).toContain('Select a Locality filter first before running Auto Sync Portal.');
    expect(printCode).toContain('modal_DueDate');
    expect(printCode).toContain('PrintDueDatePT10');
    expect(printCode).toContain('printDueDate');
    expect(printCode).toContain('kendoDatePicker');
    expect(printCode).toContain('if (customDue) applyModalDueDate(customDue)');
    expect(printCode).not.toContain('picker.value(null)');
    expect(printCode).toContain('bulk50');
    expect(printCode).toContain('bulkScanBtn');
    expect(printCode).toContain('bulkTypePills');
    expect(printCode).toContain('BULK_BILL_TYPES');
    expect(printCode).toContain('Current Year Bill');
    expect(printCode).toContain('Combined Bill');
    expect(printCode).toContain('Arrears Bill');
    expect(printCode).toContain('skipRestorePage');
    expect(printCode).toContain('currentAppliedType');
    expect(printCode).toContain('txtPaymentDate');
    expect(printCode).toContain('readPortalIssueDate');
    expect(printCode).toContain('applyPortalIssueDate');
    expect(printCode).toContain('pin-fallback');
    expect(printCode).toContain('suffixedCount');
    expect(printCode).toContain('ddlbillDelivery');
    expect(printCode).toContain('bulkDeliveryPills');
    expect(printCode).toContain('bulkOnlyUndelivered');
    expect(printCode).toContain('Select a Locality filter first');
    expect(printCode).toContain('btnPrintData');

    const pt5Code = getBuiltinPortalEntry('builtin-uipt-pt5-challan')!.code;
    expect(pt5Code).toContain('ddldelivery');
    expect(pt5Code).toContain('sheetOnlyUndelivered');
    expect(pt5Code).toContain('applyPortalDeliveryFilter');
    expect(pt5Code).toContain('forceSearch');

    const calcTaxCode = getBuiltinPortalEntry('builtin-uipt-calc-tax')!.code;
    expect(calcTaxCode).toContain('ddldelivery');
    expect(calcTaxCode).toContain('applyPortalDeliveryFilter');
    expect(calcTaxCode).toContain('forceSearch');
    expect(printCode).toContain('modal_DueDateBulk');
    expect(printCode).toContain('PrintDueDatePT10Bulk');
    expect(printCode).toContain('txtDueDateBulk');
    expect(printCode).toContain('txtStart');
    expect(printCode).toContain('txtEnd');
    expect(printCode).toContain('if (customDue) applyBulkModalDueDate(customDue)');

    const autoAdjCode = getBuiltinPortalEntry('builtin-uipt-auto-adjust-pt5')!.code;
    expect(autoAdjCode).toContain('flex-wrap:nowrap');
    expect(autoAdjCode).toContain('height:32px');
    expect(autoAdjCode).not.toContain('ctrl-row');
    expect(autoAdjCode).toContain('ResizeObserver');
    expect(autoAdjCode).toContain('sub-slot');
    expect(autoAdjCode).toContain("pillCurrentBtn.textContent = 'C'");
    expect(autoAdjCode).toContain("pillCombinedBtn.textContent = 'C+A'");
    expect(autoAdjCode).not.toContain('pillDetailEl');
  });

  it('preloads Sanitation Fee scripts on every portal route, rejects other ports, and uses adaptive waits', () => {
    const byId = (id: string) => BUILTIN_PORTAL_SCRIPTS.find((s) => s.id === id)!;
    for (const id of ['builtin-sf-print-challan', 'builtin-sf-search-unissued']) {
      for (const route of ['sfPt5Search', 'sfSearch', 'sfDashboard']) {
        expect(doesScriptMatchUrl(byId(id), `http://116.0.52.43:7925/${route}`)).toBe(true);
      }
      expect(doesScriptMatchUrl(byId(id), 'http://116.0.52.43:90/PunjabHighway/login')).toBe(false);
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain('waitAdaptive');
      expect(code).toContain('ag-overlay-no-rows-center');
      expect(code).toContain('--ab-body-max');
      expect(code).not.toMatch(/\bfetch\s*\(|XMLHttpRequest/);
    }
    expect(getBuiltinPortalEntry('builtin-sf-print-challan')!.code).toContain('Go to page');
    expect(getBuiltinPortalEntry('builtin-sf-print-challan')!.code).toContain('detectPortalPagination');
  });

  it('retires and tombstones legacy standalone PT10 scripts automatically on upgrade', async () => {
    await storage.set('autobrow_scripts', [
      {
        ...BUILTIN_PORTAL_SCRIPTS[0],
        id: 'builtin-pt10-combined',
        name: 'Legacy PT10 Combined',
        enabled: true,
      },
      {
        ...BUILTIN_PORTAL_SCRIPTS[0],
        id: 'builtin-pt10-current',
        name: 'Legacy PT10 Current',
        enabled: false,
      },
    ]);

    const loaded = await storage.getScripts();
    expect(loaded.some((s) => s.id === 'builtin-pt10-combined')).toBe(false);
    expect(loaded.some((s) => s.id === 'builtin-pt10-current')).toBe(false);
    const deleted = await storage.getDeletedScriptIds();
    expect(deleted['builtin-pt10-combined']).toBeTypeOf('number');
    expect(deleted['builtin-pt10-current']).toBeTypeOf('number');
  });

  it('seeds all 11 scripts on fresh install and upgrades legacy Violentmonkey copies in-place without duplicates', async () => {
    const fresh = await storage.getScripts();
    for (const builtin of BUILTIN_PORTAL_SCRIPTS) {
      expect(fresh.some((s) => s.id === builtin.id)).toBe(true);
    }

    // Simulate legacy install with user-imported copies
    await storage.remove('autobrow_scripts');
    await storage.set('autobrow_scripts', [
      {
        id: 'script_a0ey85eg',
        name: 'UIPT: Issue PT5 Challan Bulk + PIN-wise',
        namespace: 'http://tampermonkey.net/',
        version: '2.0.0',
        matches: ['http://116.0.52.52:82/Property/SearchPropertyETI*'],
        includes: [],
        excludes: [],
        runAt: 'document-idle',
        grants: ['none'],
        enabled: false, // User explicitly disabled it
        createdAt: 1000,
        updatedAt: 1000,
        code: '// old code',
      },
    ]);

    const migrated = await storage.getScripts();
    const upgradedMatches = migrated.filter(
      (s) => s.name === 'UIPT: Issue PT5 Challan Bulk + PIN-wise'
    );
    expect(upgradedMatches.length).toBe(1);
    expect(upgradedMatches[0].id).toBe('builtin-uipt-pt5-challan');
    expect(upgradedMatches[0].enabled).toBe(false);
    expect(findBuiltinPortalEntryByLegacyName('UIPT: Issue PT5 Challan Bulk + PIN-wise')?.id).toBe(
      'builtin-uipt-pt5-challan'
    );
  });

  it('detects when a built-in portal script is unmodified vs customized', () => {
    const sample = BUILTIN_PORTAL_SCRIPTS[0];
    expect(isBuiltinPortalScriptUnmodified(sample)).toBe(true);
    expect(
      isBuiltinPortalScriptUnmodified({
        id: sample.id,
        code: `${sample.code}\n// custom user tweak`,
      })
    ).toBe(false);
  });

  it('refreshes existing built-in scripts with legacy third-party namespaces to autobrow while preserving enabled state', async () => {
    await storage.set('autobrow_scripts', [
      {
        ...BUILTIN_PORTAL_SCRIPTS[0],
        namespace: 'http://tampermonkey.net/',
        enabled: false,
        code: BUILTIN_PORTAL_SCRIPTS[0].code.replace(
          '// @namespace    autobrow',
          '// @namespace    http://tampermonkey.net/'
        ),
      },
    ]);

    const refreshed = await storage.getScripts();
    const target = refreshed.find((s) => s.id === BUILTIN_PORTAL_SCRIPTS[0].id)!;
    expect(target.namespace).toBe('autobrow');
    expect(target.author).toBe('Autobrow');
    expect(target.enabled).toBe(false);
    expect(target.code).not.toMatch(/tampermonkey|violentmonkey/i);
  });

  it('supports bulk toggling and bulk deleting scripts with persistent deletion tombstones', async () => {
    const initial = await storage.getScripts();
    const targetIds = [
      BUILTIN_PORTAL_SCRIPTS[0].id,
      BUILTIN_PORTAL_SCRIPTS[1].id,
    ];

    await storage.toggleScriptsBulk(targetIds, false);
    const afterToggle = await storage.getScripts();
    for (const id of targetIds) {
      expect(afterToggle.find((s) => s.id === id)?.enabled).toBe(false);
    }

    await storage.deleteScriptsBulk(targetIds);
    const afterDelete = await storage.getScripts();
    expect(afterDelete.length).toBe(initial.length - targetIds.length);
    for (const id of targetIds) {
      expect(afterDelete.some((s) => s.id === id)).toBe(false);
    }

    // Deleted built-in scripts remain deleted on subsequent loads (tombstones honored)
    const deletedMap = await storage.getDeletedScriptIds();
    for (const id of targetIds) {
      expect(deletedMap[id]).toBeTypeOf('number');
    }
    const reloaded = await storage.getScripts();
    for (const id of targetIds) {
      expect(reloaded.some((s) => s.id === id)).toBe(false);
    }
  });

  it('migrates previously enabled legacy built-in HIPT scripts to disabled on v1.6.6 upgrade while preserving user toggles afterward', async () => {
    await storage.remove('autobrow_migration_v166_done');
    await storage.set(
      'autobrow_scripts',
      BUILTIN_PORTAL_SCRIPTS.map((s) =>
        s.id === 'builtin-hipt-add-property' || s.id === 'builtin-hipt-owner-occupier'
          ? { ...s, enabled: true }
          : { ...s }
      )
    );

    const upgraded = await storage.getScripts();
    expect(upgraded.find((s) => s.id === 'builtin-hipt-add-property')?.enabled).toBe(false);
    expect(upgraded.find((s) => s.id === 'builtin-hipt-owner-occupier')?.enabled).toBe(false);

    // If user explicitly re-enables one later, subsequent reads respect it because migration v1.6.6 already ran
    await storage.toggleScriptsBulk(['builtin-hipt-add-property'], true);
    const reenabled = await storage.getScripts();
    expect(reenabled.find((s) => s.id === 'builtin-hipt-add-property')?.enabled).toBe(true);
  });

  it('collapses co-existing built-in + legacy duplicates, keeps highest version without downgrading, leaves (Copy)/(Remix) intact, and replaces in-place on saveScript/saveScriptsBulk', async () => {
    const baseBuiltin = BUILTIN_PORTAL_SCRIPTS.find((s) => s.id === 'builtin-uipt-pt5-challan')!;

    // Case 1: canonical v2.0.2 co-exists with stale legacy v2.0.0 (even with newer updatedAt) -> v2.0.2 wins and legacy ID is tombstoned
    await storage.set('autobrow_scripts', [
      { ...baseBuiltin, enabled: false },
      {
        ...baseBuiltin,
        id: 'script_legacy_stale',
        namespace: 'http://tampermonkey.net/',
        version: '2.0.0',
        updatedAt: Date.now(),
        code: '// stale 2.0.0',
      },
      {
        ...baseBuiltin,
        id: 'script_user_copy',
        name: `${baseBuiltin.name} (Copy)`,
        version: '2.0.0',
      },
      {
        ...baseBuiltin,
        id: 'script_user_remix',
        name: `${baseBuiltin.name} (Remix)`,
        version: '2.0.0',
      },
    ]);

    const collapsed = await storage.getScripts();
    const matches = collapsed.filter((s) => s.name === baseBuiltin.name);
    expect(matches.length).toBe(1);
    expect(matches[0].id).toBe(baseBuiltin.id);
    expect(matches[0].version).toBe(baseBuiltin.version);
    expect(matches[0].enabled).toBe(false);
    expect(collapsed.some((s) => s.id === 'script_user_copy')).toBe(true);
    expect(collapsed.some((s) => s.id === 'script_user_remix')).toBe(true);
    const deleted1 = await storage.getDeletedScriptIds();
    expect(deleted1['script_legacy_stale']).toBeTypeOf('number');

    // Case 2: refined higher-version legacy copy (v2.9.0) beats bundled v2.1.0 without being downgraded
    await storage.remove('autobrow_deleted_script_ids');
    await storage.set('autobrow_scripts', [
      { ...baseBuiltin, enabled: true },
      {
        ...baseBuiltin,
        id: 'script_refined_290',
        namespace: 'Violentmonkey Scripts',
        version: '2.9.0',
        updatedAt: Date.now(),
        code: baseBuiltin.code.replace(baseBuiltin.version, '2.9.0'),
      },
    ]);
    const upgraded = await storage.getScripts();
    const after290 = upgraded.filter((s) => s.name === baseBuiltin.name);
    expect(after290.length).toBe(1);
    expect(after290[0].id).toBe(baseBuiltin.id);
    expect(after290[0].version).toBe('2.9.0');

    // Case 3: New Script paste + saveScript() with random ID replaces canonical built-in in-place
    const saved = await storage.saveScript({
      ...baseBuiltin,
      id: 'script_random_paste',
      namespace: 'http://tampermonkey.net/',
      version: '2.9.1',
      code: baseBuiltin.code.replace(baseBuiltin.version, '2.9.1'),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    expect(saved.id).toBe(baseBuiltin.id);
    const afterSave = await storage.getScripts();
    expect(afterSave.filter((s) => s.name === baseBuiltin.name).length).toBe(1);
    expect(afterSave.some((s) => s.id === 'script_random_paste')).toBe(false);
    expect(afterSave.find((s) => s.id === baseBuiltin.id)?.version).toBe('2.9.1');

    // Case 4: saveScriptsBulk() (e.g., backup restore / Gist pull) replaces without duplicating
    await storage.saveScriptsBulk([
      {
        ...baseBuiltin,
        id: 'script_bulk_legacy',
        namespace: 'Violentmonkey Scripts',
        version: '2.9.2',
        code: baseBuiltin.code.replace(baseBuiltin.version, '2.9.2'),
      },
    ]);
    const afterBulk = await storage.getScripts();
    expect(afterBulk.filter((s) => s.name === baseBuiltin.name).length).toBe(1);
    expect(afterBulk.find((s) => s.id === baseBuiltin.id)?.version).toBe('2.9.2');
  });

  it('aligns mode tabs, shrinks collapsed panel widths with transition, broadens SearchProperty, and upgrades Auto Adjust Challan', async () => {
    const sfPrint = getBuiltinPortalEntry('builtin-sf-print-challan')!.code;
    const sfSearch = getBuiltinPortalEntry('builtin-sf-search-unissued')!.code;
    const npSubmit = getBuiltinPortalEntry('builtin-newproperty-submit')!.code;
    const uiptPt5 = getBuiltinPortalEntry('builtin-uipt-pt5-challan')!;
    const autoAdjust = getBuiltinPortalEntry('builtin-uipt-auto-adjust-pt5')!.code;

    // Mode tab order: By page / Auto on LEFT, By PIN / Manual on RIGHT
    expect(sfPrint.indexOf('id="tab-page"')).toBeLessThan(sfPrint.indexOf('id="tab-pin"'));
    expect(sfPrint).toContain('.panel[data-mode="pin"] .thumb');
    expect(sfSearch.indexOf('id="tab-bulk"')).toBeLessThan(sfSearch.indexOf('id="tab-pin"'));
    expect(npSubmit.indexOf('role="tab" data-mode="auto"')).toBeLessThan(npSubmit.indexOf('role="tab" data-mode="manual"'));
    expect(npSubmit).toContain('.panel[data-mode="manual"] .thumb');

    // Compact collapsed width < expanded .panel.open width with width transition across all 8 collapsible panels
    const panelSpecs: Array<[string, number, number]> = [
      ['builtin-sf-print-challan', 206, 272],
      ['builtin-sf-search-unissued', 206, 272],
      ['builtin-uipt-pt5-challan', 206, 272],
      ['builtin-uipt-print-challan', 206, 272],
      ['builtin-uipt-calc-tax', 206, 272],
      ['builtin-newproperty-submit', 206, 284],
      ['builtin-uipt-dc-value', 206, 272],
      ['builtin-uipt-add-property', 218, 256],
      ['builtin-hipt-add-property', 218, 268],
      ['builtin-hipt-owner-occupier', 218, 268],
    ];
    for (const [id, collapsedW, openW] of panelSpecs) {
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain(`width: ${collapsedW}px`);
      expect(code).toContain(`.panel.open { width: ${openW}px; }`);
      expect(code).toContain('transition: width .26s');
      expect(code).toContain("anchorX: 'right'");
    }

    // uipt-pt5-challan matches both SearchProperty and SearchPropertyETI variants
    expect(
      doesScriptMatchUrl(uiptPt5.script, 'http://116.0.52.52:82/Property/SearchPropertyETI')
    ).toBe(true);
    expect(
      doesScriptMatchUrl(uiptPt5.script, 'http://116.0.52.52:82/Property/SearchProperty')
    ).toBe(true);
    expect(uiptPt5.code).toContain('AB_ROUTE_RE = /^\\/Property\\/SearchProperty/i;');

    // uipt-auto-adjust-pt5 exposes persistent 3-way Auto/Current/Combined selector, On/Off scroll-only switch, and prominent Stop
    for (const marker of [
      'ab-btn-auto',
      'ab-btn-current',
      'ab-btn-combined',
      'ab-btn-power',
      'ab-btn-stop',
      'challanIssued',
      'autobrow:builtin-prefs-save',
      'autobrow:builtin-prefs-hydrate',
      'autobrow:builtin-route-sync',
      'Off · Scroll only',
    ]) {
      expect(autoAdjust).toContain(marker);
    }
    expect(autoAdjust).not.toContain('manualSelectAndComplete');
    expect(autoAdjust).not.toContain('closeIssuanceModalIfOpen');

    // storage.getScripts() refreshes stale unmodified built-in even when @version matches, keeping enabled state
    await storage.remove('autobrow_scripts');
    await storage.remove('autobrow_migration_v189_done');
    await storage.set('autobrow_scripts', [
      {
        ...uiptPt5.script,
        enabled: false,
        builtinUserModified: false,
        code: `${uiptPt5.code}\n// stale pre-v1.8.6 copy`,
      },
    ]);
    const refreshed = await storage.getScripts();
    const gotPt5 = refreshed.find((s) => s.id === 'builtin-uipt-pt5-challan')!;
    expect(gotPt5.enabled).toBe(false);
    expect(isBuiltinPortalScriptUnmodified(gotPt5)).toBe(true);

    // MIGRATION_V189 recovers a mistakenly flagged older Autobrow built-in while preserving enabled state
    await storage.remove('autobrow_scripts');
    await storage.remove('autobrow_migration_v189_done');
    await storage.set('autobrow_scripts', [
      {
        ...uiptPt5.script,
        version: '2.1.2',
        enabled: true,
        builtinUserModified: true,
        code: uiptPt5.code.replace(uiptPt5.script.version, '2.1.2'),
      },
    ]);
    const migrated189 = await storage.getScripts();
    const recoveredPt5 = migrated189.find((s) => s.id === 'builtin-uipt-pt5-challan')!;
    expect(recoveredPt5.enabled).toBe(true);
    expect(recoveredPt5.version).toBe(uiptPt5.script.version);
    expect(recoveredPt5.builtinUserModified).toBe(false);
  });

  it('uses adaptive waits, #wrap/Kendo busy checks, preserved realClick with #hdnPin verification, and zero network calls across UIPT scripts', () => {
    const adaptiveIds = [
      'builtin-uipt-pt5-challan',
      'builtin-uipt-print-challan',
      'builtin-uipt-calc-tax',
      'builtin-newproperty-submit',
    ];
    for (const id of adaptiveIds) {
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain('waitAdaptive');
      expect(code).toContain('isPortalBusy');
      expect(code).toContain("getElementById('wrap')");
      expect(code).toContain('realClick(');
      expect(code).toContain("getElementById('hdnPin')");
      expect(code).toMatch(/dataSource\.page|ds\.page\(/);
      expect(code).not.toMatch(/\bfetch\s*\(|XMLHttpRequest/);
    }

    const uiptTax = getBuiltinPortalEntry('builtin-uipt-calc-tax')!.code;
    for (const marker of ['li_taxcal', 'CalculatePropertyTax', 'Runtransaction', 'btnBulkTaxCal', 'li_new_calculate']) {
      expect(uiptTax).toContain(marker);
    }

    const uiptPrint = getBuiltinPortalEntry('builtin-uipt-print-challan')!.code;
    expect(uiptPrint.indexOf('id="tab-bulk50"')).toBeLessThan(uiptPrint.indexOf('id="tab-pin"'));
    expect(uiptPrint).not.toContain('id="tab-page"');
    expect(uiptPrint).toContain('.panel[data-mode="pin"] .thumb');

    const autoAdjust = getBuiltinPortalEntry('builtin-uipt-auto-adjust-pt5')!.code;
    expect(autoAdjust).toContain('waitAdaptive');
    expect(autoAdjust).toContain('waitForIssuanceCompletion');
    expect(autoAdjust).toContain('getPortalMessage');
    expect(autoAdjust).toContain('POST_ISSUE_CLOSE_MS');
    expect(autoAdjust).toContain('flex-wrap:nowrap');
    expect(autoAdjust).toContain('height:32px');
    expect(autoAdjust).not.toContain('ctrl-row');
    expect(autoAdjust).toContain('autobrow:portal-download');
    expect(autoAdjust).toContain('autobrow:portal-issue-state');
    expect(autoAdjust).toContain('autobrow:close-current-tab');
    expect(autoAdjust).toContain('autobrow:builtin-run-state');
    expect(autoAdjust).toContain('autobrow:open-background-tab');
    expect(autoAdjust).toContain('findRtypeRadio');
    expect(autoAdjust).toContain('ajaxComplete');
    expect(autoAdjust).toContain('issuept10_new');
    expect(autoAdjust).toContain('JVBERi0');
    expect(autoAdjust).toContain('alertify.ajs-in');
    expect(autoAdjust).toContain('data:application/pdf');
    expect(autoAdjust).toContain("getElementById('wrap')");
    expect(autoAdjust).not.toContain('hasNewIssuanceResource');
    expect(autoAdjust).not.toMatch(/\bfetch\s*\(|XMLHttpRequest/);
    expect(autoAdjust).not.toContain('keepRevealing');

    // Background tab opening & active run-state keep-alive across portal panel scripts
    for (const id of [
      'builtin-uipt-pt5-challan',
      'builtin-uipt-print-challan',
      'builtin-sf-print-challan',
      'builtin-sf-search-unissued',
    ]) {
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain('autobrow:open-background-tab');
      expect(code).toContain('autobrow:builtin-run-state');
    }
    for (const id of [
      'builtin-uipt-calc-tax',
      'builtin-newproperty-submit',
      'builtin-uipt-dc-value',
    ]) {
      const code = getBuiltinPortalEntry(id)!.code;
      expect(code).toContain('autobrow:builtin-run-state');
    }

    // Shared UIPT Excel/CSV sheet integration across Issue PT5, Calc Tax, and Print PT5 (Auto Adjust stays independent)
    for (const id of [
      'builtin-uipt-pt5-challan',
      'builtin-uipt-calc-tax',
      'builtin-uipt-print-challan',
    ]) {
      const code = getBuiltinPortalEntry(id)!.code;
      for (const evt of [
        'autobrow:uipt-sheet-request',
        'autobrow:uipt-sheet-upload',
        'autobrow:uipt-sheet-update-row',
        'autobrow:uipt-sheet-export',
        'autobrow:uipt-sheet-remove',
      ]) {
        expect(code).toContain(evt);
      }
    }
    for (const id of ['builtin-uipt-pt5-challan', 'builtin-uipt-print-challan']) {
      expect(getBuiltinPortalEntry(id)!.code).toContain('autobrow:uipt-sheet-sync-issued');
    }
    const printCode = getBuiltinPortalEntry('builtin-uipt-print-challan')!.code;
    for (const marker of ['sheetFilterIssuedMonthBtn', '#ddlStatus', '#ddlMonth', 'PMTI']) {
      expect(printCode).toContain(marker);
    }
    expect(autoAdjust).not.toContain('uipt-sheet-');

    const dcValue = getBuiltinPortalEntry('builtin-uipt-dc-value')!.code;
    expect(dcValue).toContain("getElementById('wrap')");
    expect(dcValue).not.toMatch(/\bfetch\s*\(|XMLHttpRequest/);
  });
});
