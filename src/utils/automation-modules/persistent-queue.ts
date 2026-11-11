import { storage } from '../storage';

export interface PersistentJob<T = any> {
  id: string;
  name: string;
  totalItems: number;
  completedItems: number;
  failedItems: number;
  status: 'idle' | 'running' | 'paused' | 'completed' | 'failed';
  items: T[];
  currentIndex: number;
  lastUpdated: number;
  results: Array<{ index: number; success: boolean; data?: any; error?: string }>;
}

export class PersistentQueueEngine {
  private static STORAGE_PREFIX = 'autobrow_pqueue_';

  static async createJob<T>(jobId: string, name: string, items: T[]): Promise<PersistentJob<T>> {
    const job: PersistentJob<T> = {
      id: jobId,
      name,
      totalItems: items.length,
      completedItems: 0,
      failedItems: 0,
      status: 'idle',
      items,
      currentIndex: 0,
      lastUpdated: Date.now(),
      results: [],
    };
    await storage.set(`${this.STORAGE_PREFIX}${jobId}`, job);
    return job;
  }

  static async getJob<T>(jobId: string): Promise<PersistentJob<T> | null> {
    return storage.get<PersistentJob<T> | null>(`${this.STORAGE_PREFIX}${jobId}`, null);
  }

  static async updateProgress<T>(
    jobId: string,
    currentIndex: number,
    itemResult: { success: boolean; data?: any; error?: string }
  ): Promise<PersistentJob<T> | null> {
    const job = await this.getJob<T>(jobId);
    if (!job) return null;

    job.currentIndex = currentIndex;
    if (itemResult.success) {
      job.completedItems++;
    } else {
      job.failedItems++;
    }
    job.results.push({ index: currentIndex, ...itemResult });
    job.lastUpdated = Date.now();

    if (job.completedItems + job.failedItems >= job.totalItems) {
      job.status = job.failedItems === 0 ? 'completed' : 'failed';
    }

    await storage.set(`${this.STORAGE_PREFIX}${jobId}`, job);
    return job;
  }

  static async listJobs(): Promise<Array<PersistentJob<any>>> {
    // In chrome.storage.local, list keys matching STORAGE_PREFIX
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get(null, (all) => {
          const jobs: PersistentJob<any>[] = [];
          for (const [key, value] of Object.entries(all)) {
            if (key.startsWith(this.STORAGE_PREFIX)) {
              jobs.push(value as PersistentJob<any>);
            }
          }
          resolve(jobs);
        });
      });
    }
    return [];
  }
}
