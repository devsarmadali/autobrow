import { describe, it, expect, vi } from 'vitest';
import { BatchQueueRunner } from '../src/utils/automation-modules/batch-runner';

describe('Batch Task Queue Runner', () => {
  it('executes tasks sequentially with pacing and tracking', async () => {
    const items = [10, 20, 30];
    const progressLogs: number[] = [];

    const runner = new BatchQueueRunner(
      items,
      async (item) => {
        return item * 2;
      },
      {
        concurrency: 1,
        delayMs: 10,
        onProgress: (p) => {
          progressLogs.push(p.completed);
        },
      }
    );

    const results = await runner.run();
    expect(results.length).toBe(3);
    expect(results[0].result).toBe(20);
    expect(results[1].result).toBe(40);
    expect(results[2].result).toBe(60);
    expect(results.every((r) => r.success)).toBe(true);
    expect(progressLogs).toEqual([1, 2, 3]);
  });

  it('retries failed items up to specified limit', async () => {
    let callCount = 0;
    const items = ['flaky_task'];

    const runner = new BatchQueueRunner(
      items,
      async () => {
        callCount++;
        if (callCount < 3) {
          throw new Error('Temporary network glitch');
        }
        return 'recovered';
      },
      {
        concurrency: 1,
        retries: 3,
        retryDelayMs: 10,
      }
    );

    const results = await runner.run();
    expect(results[0].success).toBe(true);
    expect(results[0].result).toBe('recovered');
    expect(results[0].attempts).toBe(3);
  });
});
