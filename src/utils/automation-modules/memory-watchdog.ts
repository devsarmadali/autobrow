/**
 * Memory Watchdog & Garbage Collection Safeguards for Autobrow.
 * Monitors DOM bloat, detached nodes, and JS heap pressure during heavy batch automation
 * and long-running infinite feed scraping to prevent tab crashes.
 */

export interface MemoryHealthSnapshot {
  domNodeCount: number;
  jsHeapSizeMb?: number;
  isMemoryHeavy: boolean;
  recommendation?: string;
  timestamp: number;
}

export class MemoryWatchdogEngine {
  private static readonly HIGH_DOM_THRESHOLD = 15000;
  private static readonly CRITICAL_DOM_THRESHOLD = 30000;

  /**
   * Captures a health snapshot of the current DOM and memory consumption.
   */
  static getHealth(): MemoryHealthSnapshot {
    const domNodeCount =
      typeof document !== 'undefined' && typeof document.getElementsByTagName === 'function'
        ? document.getElementsByTagName('*').length
        : 0;

    let jsHeapSizeMb: number | undefined;
    if (typeof performance !== 'undefined' && (performance as any).memory) {
      jsHeapSizeMb = Math.round((performance as any).memory.usedJSHeapSize / (1024 * 1024));
    }

    const isMemoryHeavy = domNodeCount > this.HIGH_DOM_THRESHOLD || (jsHeapSizeMb !== undefined && jsHeapSizeMb > 250);

    let recommendation: string | undefined;
    if (domNodeCount > this.CRITICAL_DOM_THRESHOLD) {
      recommendation = 'Critical DOM bloat detected. Prune off-screen elements to prevent browser tab crash.';
    } else if (domNodeCount > this.HIGH_DOM_THRESHOLD) {
      recommendation = 'High DOM node count. Consider trimming scraped table rows or lazy-loaded cards.';
    }

    return {
      domNodeCount,
      jsHeapSizeMb,
      isMemoryHeavy,
      recommendation,
      timestamp: Date.now(),
    };
  }

  /**
   * Trims off-screen elements matching a selector, keeping only the most recent N elements in the DOM.
   */
  static pruneExcessNodes(selector: string, keepCount: number = 200): number {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return 0;

    const elements = Array.from(document.querySelectorAll(selector));
    if (elements.length <= keepCount) return 0;

    const toRemove = elements.slice(0, elements.length - keepCount);
    let removed = 0;
    for (const el of toRemove) {
      try {
        el.remove();
        removed++;
      } catch {}
    }

    return removed;
  }
}
