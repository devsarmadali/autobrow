import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_PORTAL_ENTRIES,
  BUILTIN_PORTAL_SCRIPTS,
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

  it('registers all 11 built-in portal scripts with valid metadata and files on disk', () => {
    expect(BUILTIN_PORTAL_ENTRIES.length).toBe(11);
    expect(BUILTIN_PORTAL_SCRIPTS.length).toBe(11);

    const enabledCount = BUILTIN_PORTAL_SCRIPTS.filter((s) => s.enabled).length;
    const disabledCount = BUILTIN_PORTAL_SCRIPTS.filter((s) => !s.enabled).length;
    expect(enabledCount).toBe(7);
    expect(disabledCount).toBe(4);

    expect(getBuiltinPortalEntry('builtin-pt10-combined')?.defaultEnabled).toBe(false);
    expect(getBuiltinPortalEntry('builtin-pt10-current')?.defaultEnabled).toBe(false);
    expect(getBuiltinPortalEntry('builtin-hipt-add-property')?.defaultEnabled).toBe(false);
    expect(getBuiltinPortalEntry('builtin-hipt-owner-occupier')?.defaultEnabled).toBe(false);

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
});
