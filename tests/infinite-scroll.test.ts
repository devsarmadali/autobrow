import { describe, it, expect } from 'vitest';
import { InfiniteScrollEngine } from '../src/utils/automation-modules/infinite-scroll';

describe('Infinite Scroll & Feed Engine', () => {
  it('scrolls until maxScrolls limit is hit', async () => {
    const progressList: number[] = [];

    const result = await InfiniteScrollEngine.scrollUntil({
      maxScrolls: 2,
      scrollDelayMs: 5,
      jitterMs: 1,
      smooth: false,
      onProgress: (p) => {
        progressList.push(p.scrollCount);
      },
    });

    expect(result.totalScrolls).toBe(2);
    expect(progressList).toEqual([1, 2]);
  });

  it('stops early when custom stopCondition returns true', async () => {
    const result = await InfiniteScrollEngine.scrollUntil({
      maxScrolls: 10,
      scrollDelayMs: 5,
      jitterMs: 1,
      smooth: false,
      stopCondition: (count) => count >= 1,
    });

    expect(result.totalScrolls).toBe(1);
  });
});
