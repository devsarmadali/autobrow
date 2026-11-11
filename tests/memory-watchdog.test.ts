import { describe, it, expect } from 'vitest';
import { MemoryWatchdogEngine } from '../src/utils/automation-modules/memory-watchdog';

describe('Memory Watchdog & DOM Safeguards', () => {
  it('returns valid health snapshot in node/headless environment', () => {
    const health = MemoryWatchdogEngine.getHealth();
    expect(health).toBeDefined();
    expect(typeof health.domNodeCount).toBe('number');
    expect(typeof health.isMemoryHeavy).toBe('boolean');
    expect(typeof health.timestamp).toBe('number');
  });

  it('safely handles pruneExcessNodes when element count is below threshold', () => {
    const pruned = MemoryWatchdogEngine.pruneExcessNodes('.non-existent-feed-card', 100);
    expect(pruned).toBe(0);
  });
});
