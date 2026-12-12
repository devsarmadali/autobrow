/**
 * Lightweight, zero-dependency storage helpers for Excel Batch tasks.
 * Kept separate from excel-runner.ts so background/options bundles do not pull in SheetJS (xlsx).
 */

export interface ExcelBatchTask {
  id: string;
  name: string;
  fileName: string;
  sheetName: string;
  rawTable: any[][];
  statusColIdx: number;
  selectedMode: string;
  skipHeader: boolean;
  customColsInput?: string;
  customDelim?: string;
  processedRows: number[];
  lastRowIndex: number;
  totalRows: number;
  completed: boolean;
  promptSuffixEnabled?: boolean;
  promptSuffixText?: string;
  postBatchPromptEnabled?: boolean;
  postBatchPromptText?: string;
  postBatchChecked?: boolean;
  createdAt: number;
  updatedAt: number;
}

export const EXCEL_STORAGE_TASKS_KEY = 'autobrow_excel_tasks_v1';
export const EXCEL_STORAGE_ACTIVE_TASK_KEY = 'autobrow_excel_active_task_v1';

let inMemoryTasks: Record<string, ExcelBatchTask> = {};
let inMemoryActiveTaskId: string = '';

export function getInMemoryExcelTasksCache(): Record<string, ExcelBatchTask> {
  return inMemoryTasks;
}

export function setInMemoryExcelTasksCache(tasks: Record<string, ExcelBatchTask>): void {
  inMemoryTasks = tasks;
}

export function getInMemoryActiveExcelTaskIdCache(): string {
  return inMemoryActiveTaskId;
}

export function setInMemoryActiveExcelTaskIdCache(taskId: string): void {
  inMemoryActiveTaskId = taskId;
}

export function isExcelExtensionContextValid(): boolean {
  try {
    return typeof chrome !== 'undefined' && typeof chrome.runtime !== 'undefined' && !!chrome.runtime.id;
  } catch {
    return false;
  }
}

export function getLocalStorageExcelTasks(): Record<string, ExcelBatchTask> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(EXCEL_STORAGE_TASKS_KEY);
      if (raw) return JSON.parse(raw);
    }
  } catch {}
  return inMemoryTasks;
}

export function getLocalStorageActiveExcelTaskId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(EXCEL_STORAGE_ACTIVE_TASK_KEY);
      if (val) return val;
    }
  } catch {}
  return inMemoryActiveTaskId;
}

export async function getStoredExcelTasks(): Promise<Record<string, ExcelBatchTask>> {
  if (isExcelExtensionContextValid() && chrome.storage?.local) {
    try {
      return await new Promise<Record<string, ExcelBatchTask>>((resolve) => {
        try {
          chrome.storage.local.get([EXCEL_STORAGE_TASKS_KEY], (res) => {
            if (chrome.runtime?.lastError) {
              resolve(getLocalStorageExcelTasks());
            } else {
              resolve(res?.[EXCEL_STORAGE_TASKS_KEY] || getLocalStorageExcelTasks());
            }
          });
        } catch {
          resolve(getLocalStorageExcelTasks());
        }
      });
    } catch {
      return getLocalStorageExcelTasks();
    }
  }
  return getLocalStorageExcelTasks();
}

export async function setStoredExcelTasks(tasks: Record<string, ExcelBatchTask>): Promise<void> {
  inMemoryTasks = tasks;

  if (isExcelExtensionContextValid() && chrome.storage?.local) {
    try {
      await new Promise<void>((resolve) => {
        try {
          chrome.storage.local.set({ [EXCEL_STORAGE_TASKS_KEY]: tasks }, () => resolve());
        } catch {
          resolve();
        }
      });
      return;
    } catch {}
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EXCEL_STORAGE_TASKS_KEY, JSON.stringify(tasks));
    }
  } catch {}
}

export async function getStoredActiveExcelTaskId(): Promise<string> {
  if (isExcelExtensionContextValid() && chrome.storage?.local) {
    try {
      return await new Promise<string>((resolve) => {
        try {
          chrome.storage.local.get([EXCEL_STORAGE_ACTIVE_TASK_KEY], (res) => {
            if (chrome.runtime?.lastError) {
              resolve(getLocalStorageActiveExcelTaskId());
            } else {
              resolve(res?.[EXCEL_STORAGE_ACTIVE_TASK_KEY] || getLocalStorageActiveExcelTaskId());
            }
          });
        } catch {
          resolve(getLocalStorageActiveExcelTaskId());
        }
      });
    } catch {
      return getLocalStorageActiveExcelTaskId();
    }
  }
  return getLocalStorageActiveExcelTaskId();
}

export async function setStoredActiveExcelTaskId(taskId: string): Promise<void> {
  inMemoryActiveTaskId = taskId;

  if (isExcelExtensionContextValid() && chrome.storage?.local) {
    try {
      await new Promise<void>((resolve) => {
        try {
          chrome.storage.local.set({ [EXCEL_STORAGE_ACTIVE_TASK_KEY]: taskId }, () => resolve());
        } catch {
          resolve();
        }
      });
      return;
    } catch {}
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EXCEL_STORAGE_ACTIVE_TASK_KEY, taskId);
    }
  } catch {}
}
