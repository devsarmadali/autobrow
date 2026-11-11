/**
 * High-performance DOM Mutation Watcher & Overlay Dismissal Engine.
 * Allows userscripts to declaratively react to asynchronously rendered DOM elements,
 * dynamic step-wizards, infinite feed cards, and automatically dismiss blocking cookie/GDPR modals.
 */

export interface WatcherOptions {
  selector: string;
  filterText?: string | RegExp;
  once?: boolean;
  debounceMs?: number;
  onAppear?: (element: Element) => void;
  onDisappear?: () => void;
}

export class MutationWatcherEngine {
  private static observer: MutationObserver | null = null;
  private static activeWatchers: Set<WatcherOptions> = new Set();
  private static observedElements: Map<WatcherOptions, Set<Element>> = new Map();
  private static debounceTimer: any = null;

  /**
   * Watches the DOM for elements matching a selector and optional text filter.
   * Returns a handle with a `.disconnect()` method.
   */
  static watch(options: WatcherOptions): { disconnect: () => void } {
    this.activeWatchers.add(options);
    this.observedElements.set(options, new Set());

    // Check immediate presence
    this.checkOptions(options);

    // Initialize root MutationObserver if not running
    if (!this.observer && typeof document !== 'undefined') {
      this.initObserver();
    }

    return {
      disconnect: () => {
        this.activeWatchers.delete(options);
        this.observedElements.delete(options);
        if (this.activeWatchers.size === 0 && this.observer) {
          this.observer.disconnect();
          this.observer = null;
        }
      },
    };
  }

  /**
   * Automatically discovers and dismisses common cookie consent banners,
   * GDPR dialogs, notification prompt modals, and blocking overlay backdrops.
   */
  static dismissOverlays(): { dismissedCount: number; dismissedSelectors: string[] } {
    if (typeof document === 'undefined') return { dismissedCount: 0, dismissedSelectors: [] };

    const candidateSelectors = [
      '#onetrust-accept-btn-handler',
      '#accept-cookie-notification',
      '.cookie-banner button',
      'button[data-testid="cookie-accept"]',
      'button[aria-label*="cookie" i]',
      'button[aria-label*="accept" i]',
      '.modal-backdrop',
      'div[role="dialog"] button.close',
      'button.cookie-consent__agree',
      '#cookie-accept-all',
      'a.cc-btn.cc-dismiss',
    ];

    let count = 0;
    const dismissed: string[] = [];

    for (const sel of candidateSelectors) {
      try {
        const matches = document.querySelectorAll(sel);
        matches.forEach((el) => {
          if (el instanceof HTMLElement && el.offsetParent !== null) {
            el.click();
            count++;
            dismissed.push(sel);
          }
        });
      } catch {}
    }

    return { dismissedCount: count, dismissedSelectors: dismissed };
  }

  private static initObserver(): void {
    this.observer = new MutationObserver(() => {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.activeWatchers.forEach((opts) => this.checkOptions(opts));
      }, 50);
    });

    const target = document.documentElement || document.body;
    if (target) {
      this.observer.observe(target, {
        childList: true,
        subtree: true,
        attributes: false,
      });
    }
  }

  private static checkOptions(opts: WatcherOptions): void {
    if (typeof document === 'undefined') return;

    try {
      const elements = Array.from(document.querySelectorAll(opts.selector));
      const seen = this.observedElements.get(opts) || new Set();

      const matched = elements.filter((el) => {
        if (!opts.filterText) return true;
        const text = el.textContent || '';
        if (typeof opts.filterText === 'string') {
          return text.includes(opts.filterText);
        } else if (opts.filterText instanceof RegExp) {
          return opts.filterText.test(text);
        }
        return false;
      });

      if (matched.length > 0) {
        for (const el of matched) {
          if (!seen.has(el)) {
            seen.add(el);
            opts.onAppear?.(el);
            if (opts.once) {
              this.activeWatchers.delete(opts);
              break;
            }
          }
        }
      } else if (seen.size > 0) {
        seen.clear();
        opts.onDisappear?.();
      }
    } catch {}
  }
}
