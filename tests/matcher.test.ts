import { describe, it, expect } from 'vitest';
import { matchPatternToRegExp, doesScriptMatchUrl, globToRegExp } from '../src/utils/matcher';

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

    it('blocks internal chrome:// or about: URLs from executing', () => {
      const script = { matches: ['<all_urls>'] };
      expect(doesScriptMatchUrl(script, 'chrome://extensions/')).toBe(false);
      expect(doesScriptMatchUrl(script, 'about:blank')).toBe(false);
    });
  });
});
