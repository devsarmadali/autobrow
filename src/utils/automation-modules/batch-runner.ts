export interface QueueOptions<T> {
  concurrency?: number;
  delayMs?: number;
  retries?: number;
  retryDelayMs?: number;
  onProgress?: (progress: { completed: number; total: number; currentItem?: T; percent: number }) => void;
  onError?: (error: Error, item: T, attempt: number) => void;
  signal?: AbortSignal;
}

export interface TaskResult<T, R> {
  item: T;
  result?: R;
  error?: Error;
  success: boolean;
  attempts: number;
}

/**
 * High-performance, resilient batch task runner for heavy automation jobs.
 */
export class BatchQueueRunner<T, R = any> {
  private items: T[];
  private worker: (item: T, index: number) => Promise<R>;
  private options: Required<Omit<QueueOptions<T>, 'onProgress' | 'onError' | 'signal'>> & {
    onProgress?: QueueOptions<T>['onProgress'];
    onError?: QueueOptions<T>['onError'];
    signal?: AbortSignal;
  };

  private isPaused = false;
  private isAborted = false;

  constructor(items: T[], worker: (item: T, index: number) => Promise<R>, options: QueueOptions<T> = {}) {
    this.items = [...items];
    this.worker = worker;
    this.options = {
      concurrency: Math.max(1, options.concurrency || 1),
      delayMs: Math.max(0, options.delayMs || 0),
      retries: Math.max(0, options.retries || 0),
      retryDelayMs: Math.max(100, options.retryDelayMs || 1000),
      onProgress: options.onProgress,
      onError: options.onError,
      signal: options.signal,
    };

    if (this.options.signal) {
      this.options.signal.addEventListener('abort', () => {
        this.isAborted = true;
      });
    }
  }

  pause() {
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
  }

  abort() {
    this.isAborted = true;
  }

  async run(): Promise<TaskResult<T, R>[]> {
    const total = this.items.length;
    const results: TaskResult<T, R>[] = [];
    let completedCount = 0;
    let nextIndex = 0;

    const executeWorker = async () => {
      while (nextIndex < total) {
        if (this.isAborted) break;

        while (this.isPaused && !this.isAborted) {
          await new Promise((r) => setTimeout(r, 200));
        }

        const currentIndex = nextIndex++;
        const item = this.items[currentIndex];
        let attempts = 0;
        let lastError: Error | undefined;
        let success = false;
        let result: R | undefined;

        while (attempts <= this.options.retries && !success && !this.isAborted) {
          attempts++;
          try {
            result = await this.worker(item, currentIndex);
            success = true;
          } catch (err: any) {
            lastError = err instanceof Error ? err : new Error(String(err));
            if (this.options.onError) {
              this.options.onError(lastError, item, attempts);
            }
            if (attempts <= this.options.retries) {
              await new Promise((r) => setTimeout(r, this.options.retryDelayMs * attempts));
            }
          }
        }

        results[currentIndex] = {
          item,
          result,
          error: lastError,
          success,
          attempts,
        };

        completedCount++;
        if (this.options.onProgress) {
          this.options.onProgress({
            completed: completedCount,
            total,
            currentItem: item,
            percent: Math.round((completedCount / total) * 100),
          });
        }

        if (this.options.delayMs > 0 && nextIndex < total) {
          await new Promise((r) => setTimeout(r, this.options.delayMs));
        }
      }
    };

    const pool = Array.from({ length: this.options.concurrency }, () => executeWorker());
    await Promise.all(pool);

    return results;
  }
}
