/**
 * Cross-Tab Orchestrator & Communication Bus module for Autobrow.
 * Enables userscripts to coordinate multi-tab workflows, parallel batch page processing,
 * and publish/subscribe messaging across different tabs and domains.
 */

export interface OpenTabOptions {
  active?: boolean;
  timeoutMs?: number;
}

export class TabOrchestrator {
  private static listeners: Map<string, Set<(payload: any) => void>> = new Map();
  private static isListeningToRuntime = false;

  /**
   * Opens a URL in a new browser tab via the background worker.
   */
  static async open(
    sendMessage: (msg: any) => Promise<any>,
    url: string,
    options: OpenTabOptions = {}
  ): Promise<{ success: boolean; tabId?: number; error?: string }> {
    return sendMessage({
      type: 'TAB_ORCHESTRATE_OPEN',
      url,
      active: options.active ?? false,
    });
  }

  /**
   * Closes a specified browser tab by ID.
   */
  static async close(
    sendMessage: (msg: any) => Promise<any>,
    tabId: number
  ): Promise<{ success: boolean; error?: string }> {
    return sendMessage({
      type: 'TAB_ORCHESTRATE_CLOSE',
      tabId,
    });
  }

  /**
   * Broadcasts a message to all active tabs listening on a specific channel.
   */
  static async broadcast(
    sendMessage: (msg: any) => Promise<any>,
    channel: string,
    payload: any
  ): Promise<void> {
    await sendMessage({
      type: 'TAB_ORCHESTRATE_BROADCAST',
      channel,
      payload,
    });
  }

  /**
   * Subscribes to broadcast messages on a specific channel from other tabs.
   */
  static on(channel: string, handler: (payload: any) => void): { unregister: () => void } {
    if (!this.listeners.has(channel)) {
      this.listeners.set(channel, new Set());
    }
    this.listeners.get(channel)!.add(handler);

    if (!this.isListeningToRuntime && typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      this.isListeningToRuntime = true;
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg.type === 'CROSS_TAB_MESSAGE' && msg.channel) {
          const channelListeners = this.listeners.get(msg.channel);
          if (channelListeners) {
            channelListeners.forEach((fn) => {
              try {
                fn(msg.payload);
              } catch (e) {
                console.error('[Autobrow CrossTab] Error in listener:', e);
              }
            });
          }
        }
      });
    }

    return {
      unregister: () => {
        const set = this.listeners.get(channel);
        if (set) {
          set.delete(handler);
        }
      },
    };
  }
}
