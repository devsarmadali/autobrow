import { describe, it, expect } from 'vitest';
import {
  buildChromeExcludePatterns,
  buildChromeMatchPatterns,
  buildChromeUserScriptRegistration,
  buildUserScriptExecutionCode,
  resolveUserScriptWorld,
  toChromeMatchPattern,
} from '../src/utils/userscript-registration';
import { UserScript } from '../src/types/script';

describe('Chrome UserScripts Registration & Violentmonkey Compatibility', () => {
  it('strips ports and query strings from @match/@include URLs for Chrome MV3 compatibility', () => {
    const cases: Array<[string, string]> = [
      [
        'http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId*',
        'http://116.0.52.52/TaxReports/PaymentDetails*',
      ],
      [
        'http://116.0.52.52:82/Property/SearchPropertyETI*',
        'http://116.0.52.52/Property/SearchPropertyETI*',
      ],
      ['http://116.0.52.43:7925/sfPt5Search*', 'http://116.0.52.43/sfPt5Search*'],
      ['http://116.0.52.43:7925/sfSearch*', 'http://116.0.52.43/sfSearch*'],
      [
        'http://116.0.52.52:82/Property/AddProperty*',
        'http://116.0.52.52/Property/AddProperty*',
      ],
      [
        'http://116.0.52.52:82/Property/NewProperty*',
        'http://116.0.52.52/Property/NewProperty*',
      ],
      [
        'http://116.0.52.52:82/DCValue/ViewDCPropertyValueNew*',
        'http://116.0.52.52/DCValue/ViewDCPropertyValueNew*',
      ],
      ['http://116.0.52.43:90/PunjabHighway/*', 'http://116.0.52.43/PunjabHighway/*'],
      ['<all_urls>', '<all_urls>'],
      ['/https:\\/\\/portal\\.example\\.com\\/.*/i', '<all_urls>'],
    ];

    for (const [input, expected] of cases) {
      expect(toChromeMatchPattern(input)).toBe(expected);
    }
  });

  it('combines @include-only scripts into Chrome match patterns', () => {
    const patterns = buildChromeMatchPatterns({
      matches: [],
      includes: ['http://116.0.52.52:82/Property/AddProperty*'],
    });
    expect(patterns).toEqual(['http://116.0.52.52/Property/AddProperty*']);

    const allFallback = buildChromeMatchPatterns({ matches: [], includes: [] });
    expect(allFallback).toEqual(['<all_urls>']);
  });

  it('filters non-Chrome @exclude rules cleanly while preserving valid ones', () => {
    const excludes = buildChromeExcludePatterns({
      excludes: [
        '*://web.whatsapp.com/*',
        'http://116.0.52.52:82/blocked*',
        '/secret-page/i',
      ],
    });
    expect(excludes).toEqual(['*://web.whatsapp.com/*']);
  });

  it('routes @grant none scripts to MAIN world without monkey-patching Document.prototype.querySelector', () => {
    expect(resolveUserScriptWorld({ grants: ['none'] })).toBe('MAIN');
    expect(resolveUserScriptWorld({ grants: [] })).toBe('MAIN');
    expect(resolveUserScriptWorld({ grants: ['GM_log', 'GM_notification'] })).toBe('USER_SCRIPT');

    const mainCode = buildUserScriptExecutionCode({
      id: 'vm_1',
      name: 'VM Script',
      matches: ['http://116.0.52.52:82/Property/AddProperty*'],
      includes: [],
      excludes: [],
      grants: ['none'],
      code: '(function(){ globalThis.__vmRan = (globalThis.__vmRan || 0) + 1; })();',
    });

    expect(mainCode).not.toContain('Document.prototype.querySelector');
    expect(mainCode).toContain('__vmRan');

    const isoCode = buildUserScriptExecutionCode({
      id: 'ab_1',
      name: 'AB Script',
      matches: ['*://example.com/*'],
      includes: [],
      excludes: [],
      grants: ['GM_log'],
      code: 'GM_log("hello");',
    });
    expect(isoCode).toContain('Autobrow UserScript Runtime Polyfill');
  });

  it('enforces exact port, query, and @exclude URLs via runtime URL guard in registered code', () => {
    const script: UserScript = {
      id: '_leading_underscore',
      name: 'PT10 Script',
      version: '1.7',
      matches: ['http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId*'],
      includes: ['http://116.0.52.52:82/Property/AddProperty*'],
      excludes: ['*://116.0.52.52*/TaxReports/PaymentDetails?PropertyId=999*'],
      runAt: 'document-idle',
      grants: ['none'],
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
      code: '// run\nglobalThis.__hits = (globalThis.__hits || 0) + 1; // trailing comment',
    };

    const reg = buildChromeUserScriptRegistration(script);
    expect(reg.id).toBe('ab__leading_underscore');
    expect(reg.world).toBe('MAIN');
    expect(reg.runAt).toBe('document_idle');
    expect(reg.matches).toEqual([
      'http://116.0.52.52/TaxReports/PaymentDetails*',
      'http://116.0.52.52/Property/AddProperty*',
    ]);

    const runOnUrl = (href: string): number => {
      const g: any = {};
      const fn = new Function(
        'globalThis',
        'window',
        'location',
        `globalThis.__hits = 0; ${reg.js[0].code}; return globalThis.__hits;`
      );
      return fn(g, g, { href });
    };

    expect(runOnUrl('http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId=123')).toBe(1);
    expect(runOnUrl('http://116.0.52.52:82/Property/AddProperty?x=1')).toBe(1);
    // Wrong port or non-matching query or excluded URL must NOT run
    expect(runOnUrl('http://116.0.52.52:83/TaxReports/PaymentDetails?PropertyId=123')).toBe(0);
    expect(runOnUrl('http://116.0.52.52:82/TaxReports/PaymentDetails?Other=1')).toBe(0);
    expect(runOnUrl('http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId=999')).toBe(0);
  });
});
