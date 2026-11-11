import { describe, it, expect, vi } from 'vitest';
import { TabOrchestrator } from '../src/utils/automation-modules/tab-orchestrator';

describe('Cross-Tab Orchestrator & Event Bus', () => {
  it('sends TAB_ORCHESTRATE_OPEN message with target URL', async () => {
    const mockSend = vi.fn().mockResolvedValue({ success: true, tabId: 101 });

    const res = await TabOrchestrator.open(mockSend, 'https://example.com/item/1', { active: false });
    expect(res.success).toBe(true);
    expect(res.tabId).toBe(101);
    expect(mockSend).toHaveBeenCalledWith({
      type: 'TAB_ORCHESTRATE_OPEN',
      url: 'https://example.com/item/1',
      active: false,
    });
  });

  it('sends TAB_ORCHESTRATE_CLOSE message with target tabId', async () => {
    const mockSend = vi.fn().mockResolvedValue({ success: true });

    const res = await TabOrchestrator.close(mockSend, 101);
    expect(res.success).toBe(true);
    expect(mockSend).toHaveBeenCalledWith({
      type: 'TAB_ORCHESTRATE_CLOSE',
      tabId: 101,
    });
  });

  it('broadcasts messages on specific channels', async () => {
    const mockSend = vi.fn().mockResolvedValue({ success: true });

    await TabOrchestrator.broadcast(mockSend, 'scraped-records', { count: 42 });
    expect(mockSend).toHaveBeenCalledWith({
      type: 'TAB_ORCHESTRATE_BROADCAST',
      channel: 'scraped-records',
      payload: { count: 42 },
    });
  });

  it('allows registering and unregistering channel listeners', () => {
    const handler = vi.fn();
    const sub = TabOrchestrator.on('tasks-completed', handler);
    expect(typeof sub.unregister).toBe('function');
    expect(() => sub.unregister()).not.toThrow();
  });
});
