import { describe, it, expect } from 'vitest';
import { matchPatternToRegExp, doesScriptMatchUrl, clearMatchPatternCache } from '../src/utils/matcher';

describe('Matcher Performance & Caching', () => {
  it('reuses cached compiled RegExps across repeated calls', () => {
    clearMatchPatternCache();
    const pattern = '*://*.example.com/api/*';

    const regex1 = matchPatternToRegExp(pattern);
    const regex2 = matchPatternToRegExp(pattern);

    // Exact reference equality confirms cache hit without recompilation
    expect(regex1).toBe(regex2);
  });

  it('evaluates 1,000 URL matching checks in sub-millisecond speeds', () => {
    const script = {
      matches: ['*://*.linkedin.com/*', '*://*.indeed.com/*', '*://*.greenhouse.io/*'],
      excludes: ['*://*.linkedin.com/feed*'],
    };

    const targetUrl = 'https://www.linkedin.com/jobs/view/123456';
    const start = performance.now();

    for (let i = 0; i < 1000; i++) {
      doesScriptMatchUrl(script, targetUrl);
    }

    const elapsedMs = performance.now() - start;
    // 1000 cached checks should complete in under 50ms
    expect(elapsedMs).toBeLessThan(50);
  });
});
