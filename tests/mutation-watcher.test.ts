import { describe, it, expect, vi } from 'vitest';
import { MutationWatcherEngine } from '../src/utils/automation-modules/mutation-watcher';

describe('Mutation Watcher & Overlay Dismissal Engine', () => {
  it('instantiates watcher and disconnects cleanly without throwing in node environment', () => {
    const handle = MutationWatcherEngine.watch({
      selector: '.dynamic-card',
      filterText: 'Active',
      once: true,
      onAppear: vi.fn(),
    });

    expect(handle).toBeDefined();
    expect(typeof handle.disconnect).toBe('function');
    expect(() => handle.disconnect()).not.toThrow();
  });

  it('safely runs dismissOverlays in headless/node context', () => {
    const result = MutationWatcherEngine.dismissOverlays();
    expect(result).toBeDefined();
    expect(result.dismissedCount).toBe(0);
    expect(Array.isArray(result.dismissedSelectors)).toBe(true);
  });
});
