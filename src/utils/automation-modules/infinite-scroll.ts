/**
 * Infinite Scroll and Lazy Loading Automation Engine.
 * Enables automated scraping and interactions on dynamic infinite feeds (LinkedIn, Twitter/X, job boards, e-commerce).
 * Emulates human-like scrolling with jitter, dynamic DOM wait, and end-of-feed detection.
 */

export interface InfiniteScrollOptions {
  maxScrolls?: number;
  scrollDelayMs?: number;
  jitterMs?: number;
  containerSelector?: string;
  scrollDistance?: number;
  smooth?: boolean;
  stopCondition?: (scrollCount: number, currentHeight: number) => boolean | Promise<boolean>;
  onProgress?: (progress: { scrollCount: number; currentHeight: number }) => void;
}

export interface InfiniteScrollResult {
  totalScrolls: number;
  finalHeight: number;
  reachedEnd: boolean;
}

export class InfiniteScrollEngine {
  /**
   * Performs an automated scrolling loop until maxScrolls, end of page, or custom stopCondition is met.
   */
  static async scrollUntil(options: InfiniteScrollOptions = {}): Promise<InfiniteScrollResult> {
    const maxScrolls = options.maxScrolls ?? 20;
    const baseDelay = options.scrollDelayMs ?? 1000;
    const jitter = options.jitterMs ?? 250;
    const smooth = options.smooth ?? true;

    let targetElement: Element | null = null;
    if (options.containerSelector && typeof document !== 'undefined') {
      targetElement = document.querySelector(options.containerSelector);
    }

    const getScrollHeight = (): number => {
      if (targetElement) {
        return targetElement.scrollHeight || 0;
      }
      if (typeof document === 'undefined') {
        return 1000;
      }
      return Math.max(
        document.documentElement?.scrollHeight || 0,
        document.body?.scrollHeight || 0
      );
    };

    let scrollCount = 0;
    let reachedEnd = false;
    let consecutiveUnchangedHeights = 0;
    let previousHeight = getScrollHeight();

    while (scrollCount < maxScrolls) {
      const currentHeight = getScrollHeight();

      // Check user-defined stop condition
      if (options.stopCondition) {
        const shouldStop = await options.stopCondition(scrollCount, currentHeight);
        if (shouldStop) {
          break;
        }
      }

      // Check if page height stopped growing (end of feed detection)
      if (currentHeight === previousHeight && scrollCount > 0) {
        consecutiveUnchangedHeights++;
        if (consecutiveUnchangedHeights >= 3) {
          reachedEnd = true;
          break;
        }
      } else {
        consecutiveUnchangedHeights = 0;
      }
      previousHeight = currentHeight;

      // Scroll action
      const defaultDistance = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight * 0.85 : 600;
      const distance = options.scrollDistance || defaultDistance;

      if (targetElement && typeof (targetElement as any).scrollBy === 'function') {
        (targetElement as any).scrollBy({
          top: distance,
          behavior: smooth ? 'smooth' : 'auto',
        });
      } else if (typeof window !== 'undefined' && typeof (window as any).scrollBy === 'function') {
        window.scrollBy({
          top: distance,
          behavior: smooth ? 'smooth' : 'auto',
        });
      }

      scrollCount++;

      if (options.onProgress) {
        options.onProgress({ scrollCount, currentHeight });
      }

      // Wait with random jitter for human-like behavior
      const delay = baseDelay + Math.floor(Math.random() * jitter);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    return {
      totalScrolls: scrollCount,
      finalHeight: getScrollHeight(),
      reachedEnd,
    };
  }

  /**
   * Scrolls an element or page to the absolute bottom once.
   */
  static scrollToBottom(containerSelector?: string): void {
    if (containerSelector) {
      const container = document.querySelector(containerSelector);
      if (container) {
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
        return;
      }
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({
        top: Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0),
        behavior: 'smooth',
      });
    }
  }

  /**
   * Scrolls an element or page back to the top.
   */
  static scrollToTop(containerSelector?: string): void {
    if (containerSelector) {
      const container = document.querySelector(containerSelector);
      if (container) {
        container.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
}
