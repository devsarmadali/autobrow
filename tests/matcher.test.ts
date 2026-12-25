import { describe, it, expect } from 'vitest';
import {
  matchPatternToRegExp,
  doesScriptMatchUrl,
  hasAllUrlsPattern,
  globToRegExp,
  EXCEL_BATCH_TARGET_URL,
  EXCEL_BATCH_MATCH_PATTERNS,
  isExcelBatchTargetUrl,
} from '../src/utils/matcher';

describe('URL Pattern Matcher', () => {
  describe('matchPatternToRegExp', () => {
    it('matches <all_urls>', () => {
      const regex = matchPatternToRegExp('<all_urls>')!;
      expect(regex.test('https://google.com')).toBe(true);
      expect(regex.test('http://sub.domain.org/path')).toBe(true);
    });

    it('matches exact host pattern with wildcards', () => {
      const regex = matchPatternToRegExp('*://*.github.com/*')!;
      expect(regex.test('https://github.com/')).toBe(true);
      expect(regex.test('https://gist.github.com/user/123')).toBe(true);
      expect(regex.test('http://github.com/repo')).toBe(true);
      expect(regex.test('https://gitlab.com/')).toBe(false);
    });

    it('matches specific paths', () => {
      const regex = matchPatternToRegExp('https://linkedin.com/jobs/*')!;
      expect(regex.test('https://linkedin.com/jobs/view/123')).toBe(true);
      expect(regex.test('https://linkedin.com/feed')).toBe(false);
    });
  });

  describe('doesScriptMatchUrl', () => {
    it('returns true when URL matches @match rule', () => {
      const script = {
        matches: ['*://*.linkedin.com/*', '*://*.indeed.com/*'],
        includes: [],
        excludes: [],
      };
      expect(doesScriptMatchUrl(script, 'https://www.linkedin.com/in/test')).toBe(true);
      expect(doesScriptMatchUrl(script, 'https://indeed.com/viewjob?id=1')).toBe(true);
      expect(doesScriptMatchUrl(script, 'https://twitter.com')).toBe(false);
    });

    it('honors @exclude rules taking precedence over @match', () => {
      const script = {
        matches: ['*://*.example.com/*'],
        includes: [],
        excludes: ['*://*.example.com/logout*', '*://*.example.com/admin*'],
      };
      expect(doesScriptMatchUrl(script, 'https://www.example.com/dashboard')).toBe(true);
      expect(doesScriptMatchUrl(script, 'https://www.example.com/logout')).toBe(false);
      expect(doesScriptMatchUrl(script, 'https://www.example.com/admin/settings')).toBe(false);
    });

    it('matches apex and subdomains for @exclude wildcard-subdomain rules (SystemDiagnostics check)', () => {
      const script = {
        matches: ['*://*.github.com/*', 'https://google.com/search*'],
        includes: [],
        excludes: ['*://*.github.com/login*'],
      };
      expect(doesScriptMatchUrl(script, 'https://github.com/torvalds/linux')).toBe(true);
      expect(doesScriptMatchUrl(script, 'https://github.com/login')).toBe(false);
      expect(doesScriptMatchUrl(script, 'https://gist.github.com/login')).toBe(false);
      expect(doesScriptMatchUrl(script, 'https://github.com/login?return_to=%2Fsettings')).toBe(false);
    });

    it('blocks internal chrome:// or about: URLs from executing', () => {
      const script = { matches: ['<all_urls>'] };
      expect(doesScriptMatchUrl(script, 'chrome://extensions/')).toBe(false);
      expect(doesScriptMatchUrl(script, 'about:blank')).toBe(false);
    });
  });

  describe('Excel Batch target URL restrictions', () => {
    it('matches designated ChatGPT project URL and project sub-URLs (including slugged chats)', () => {
      expect(isExcelBatchTargetUrl(EXCEL_BATCH_TARGET_URL)).toBe(true);
      expect(isExcelBatchTargetUrl(`${EXCEL_BATCH_TARGET_URL}/`)).toBe(true);
      expect(isExcelBatchTargetUrl(`${EXCEL_BATCH_TARGET_URL}?model=gpt-5`)).toBe(true);
      expect(isExcelBatchTargetUrl('https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444/c/abc-123')).toBe(true);
      expect(
        isExcelBatchTargetUrl(
          'https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444-knowsights/c/6af89a3a-a1c8-83ec-bfc5-cd5ba87533aa'
        )
      ).toBe(true);

      expect(isExcelBatchTargetUrl('https://chatgpt.com/')).toBe(false);
      expect(isExcelBatchTargetUrl('https://chatgpt.com/c/123456')).toBe(false);
      expect(isExcelBatchTargetUrl('https://chatgpt.com/g/g-other/project')).toBe(false);
    });

    it('supports custom user-configured URL patterns from extension options', () => {
      const customPatterns = [
        'https://chatgpt.com/g/g-p-custom*',
        'https://example.com/studio',
      ];
      expect(isExcelBatchTargetUrl('https://chatgpt.com/g/g-p-custom-myproj/c/999', false, customPatterns)).toBe(true);
      expect(isExcelBatchTargetUrl('https://example.com/studio/?tab=1', false, customPatterns)).toBe(true);
      expect(isExcelBatchTargetUrl(EXCEL_BATCH_TARGET_URL, false, customPatterns)).toBe(false);
    });

    it('matches EXCEL_BATCH_MATCH_PATTERNS against project URLs and sub-URLs and rejects non-project ChatGPT URLs', () => {
      const script = { matches: EXCEL_BATCH_MATCH_PATTERNS };
      expect(doesScriptMatchUrl(script, EXCEL_BATCH_TARGET_URL)).toBe(true);
      expect(doesScriptMatchUrl(script, `${EXCEL_BATCH_TARGET_URL}/`)).toBe(true);
      expect(doesScriptMatchUrl(script, `${EXCEL_BATCH_TARGET_URL}?foo=bar`)).toBe(true);
      expect(
        doesScriptMatchUrl(
          script,
          'https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444-knowsights/c/6af89a3a-a1c8-83ec-bfc5-cd5ba87533aa'
        )
      ).toBe(true);

      expect(doesScriptMatchUrl(script, 'https://chatgpt.com/')).toBe(false);
      expect(doesScriptMatchUrl(script, 'https://chatgpt.com/c/123')).toBe(false);
      expect(doesScriptMatchUrl(script, 'https://chatgpt.com/g/g-other/project')).toBe(false);
    });
  });

  describe('hasAllUrlsPattern guard', () => {
    it('flags broad all-URL wildcards and allows specific origins/paths', () => {
      expect(hasAllUrlsPattern({ matches: ['<all_urls>'] })).toBe(true);
      expect(hasAllUrlsPattern({ matches: ['*://*/*'] })).toBe(true);
      expect(hasAllUrlsPattern({ matches: ['http://*/*'] })).toBe(true);
      expect(hasAllUrlsPattern({ includes: ['*'] })).toBe(true);

      expect(hasAllUrlsPattern({ matches: ['http://116.0.52.43:90/PunjabHighway/*'] })).toBe(false);
      expect(hasAllUrlsPattern({ matches: ['https://chatgpt.com/g/g-p-123*'] })).toBe(false);
    });
  });
});
