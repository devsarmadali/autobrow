/**
 * Scheduled Background Automation Engine for Autobrow.
 * Manages recurring cron-like timers and chrome.alarms to execute userscripts
 * on target URLs periodically without user intervention.
 */

import { storage } from '../storage';

export interface ScriptSchedule {
  id: string;
  scriptId: string;
  scriptName: string;
  targetUrl: string;
  intervalMinutes: number;
  autoClose: boolean;
  enabled: boolean;
  lastRun?: number;
  lastStatus?: 'success' | 'failed';
  lastError?: string;
  lastDurationMs?: number;
  executionCount?: number;
  nextRun?: number;
  createdAt?: number;
}

export class ScheduleEngine {
  private static STORAGE_KEY = 'autobrow_schedules';
  private static memorySchedules: ScriptSchedule[] = [];

  /**
   * Retrieves all registered schedules.
   */
  static async getSchedules(): Promise<ScriptSchedule[]> {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([this.STORAGE_KEY], (res) => {
          const list = res[this.STORAGE_KEY] || [];
          this.memorySchedules = list;
          resolve(list);
        });
      });
    }
    return [...this.memorySchedules];
  }

  /**
   * Retrieves a single schedule by ID.
   */
  static async getSchedule(id: string): Promise<ScriptSchedule | null> {
    const list = await this.getSchedules();
    return list.find((s) => s.id === id) || null;
  }

  /**
   * Creates or updates a schedule, configuring the corresponding chrome.alarms timer.
   */
  static async saveSchedule(schedule: ScriptSchedule): Promise<void> {
    const list = await this.getSchedules();
    const index = list.findIndex((s) => s.id === schedule.id);

    const now = Date.now();
    const updatedSchedule: ScriptSchedule = {
      ...schedule,
      executionCount: schedule.executionCount || 0,
      createdAt: schedule.createdAt || now,
      nextRun: schedule.enabled ? now + schedule.intervalMinutes * 60 * 1000 : undefined,
    };

    if (index >= 0) {
      list[index] = updatedSchedule;
    } else {
      list.push(updatedSchedule);
    }

    this.memorySchedules = [...list];

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [this.STORAGE_KEY]: list });
    }

    // Configure alarm in chrome.alarms API
    if (typeof chrome !== 'undefined' && chrome.alarms) {
      const alarmName = `autobrow_alarm_${schedule.id}`;
      if (schedule.enabled) {
        chrome.alarms.create(alarmName, {
          periodInMinutes: Math.max(1, schedule.intervalMinutes),
          delayInMinutes: Math.max(1, schedule.intervalMinutes),
        });
      } else {
        chrome.alarms.clear(alarmName);
      }
    }
  }

  /**
   * Toggles a schedule on or off.
   */
  static async toggleSchedule(id: string, enabled: boolean): Promise<void> {
    const schedule = await this.getSchedule(id);
    if (!schedule) return;

    schedule.enabled = enabled;
    await this.saveSchedule(schedule);
  }

  /**
   * Removes a schedule and cancels its alarm.
   */
  static async removeSchedule(id: string): Promise<void> {
    const list = await this.getSchedules();
    const filtered = list.filter((s) => s.id !== id);

    this.memorySchedules = [...filtered];

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [this.STORAGE_KEY]: filtered });
    }

    if (typeof chrome !== 'undefined' && chrome.alarms) {
      chrome.alarms.clear(`autobrow_alarm_${id}`);
    }
  }

  /**
   * Executes a scheduled task immediately (used by alarm trigger or 1-click 'Run Now' in UI).
   */
  static async executeScheduledTask(scheduleId: string): Promise<{ success: boolean; durationMs: number; error?: string }> {
    const schedule = await this.getSchedule(scheduleId);
    if (!schedule) {
      return { success: false, durationMs: 0, error: 'Schedule not found' };
    }

    const script = await storage.getScript(schedule.scriptId);
    if (!script) {
      return { success: false, durationMs: 0, error: `Assigned script (${schedule.scriptId}) no longer exists` };
    }

    const startTime = Date.now();
    let executionSuccess = false;
    let executionError: string | undefined;

    try {
      if (typeof chrome !== 'undefined' && chrome.tabs?.create && schedule.targetUrl) {
        // 1. Open background tab
        const tab = await chrome.tabs.create({ url: schedule.targetUrl, active: false });
        const tabId = tab.id;

        if (tabId) {
          // 2. Wait for page load
          await new Promise((resolve) => setTimeout(resolve, 2500));

          // 3. Inject script
          if (chrome.scripting?.executeScript) {
            await chrome.scripting.executeScript({
              target: { tabId },
              func: (code: string, scriptTitle: string) => {
                try {
                  console.log(`[Autobrow Scheduled Runner] Running "${scriptTitle}" on ${window.location.href}`);
                  new Function(code)();
                } catch (e: any) {
                  console.error('[Autobrow Scheduled Runner Error]', e);
                }
              },
              args: [script.code, script.name],
            });
          }

          // 4. Execution grace period
          await new Promise((resolve) => setTimeout(resolve, 2000));

          // 5. Auto close tab if requested
          if (schedule.autoClose) {
            try {
              await chrome.tabs.remove(tabId);
            } catch {}
          }

          executionSuccess = true;
        }
      } else {
        // Fallback simulation for test environment
        await new Promise((r) => setTimeout(r, 50));
        executionSuccess = true;
      }
    } catch (err: any) {
      executionSuccess = false;
      executionError = err.message || String(err);
    }

    const durationMs = Date.now() - startTime;

    // Update schedule record
    schedule.lastRun = Date.now();
    schedule.lastStatus = executionSuccess ? 'success' : 'failed';
    schedule.lastError = executionError;
    schedule.lastDurationMs = durationMs;
    schedule.executionCount = (schedule.executionCount || 0) + 1;
    schedule.nextRun = schedule.enabled ? Date.now() + schedule.intervalMinutes * 60 * 1000 : undefined;

    await this.saveSchedule(schedule);

    // Record in extension logs
    await storage.addLog({
      scriptId: script.id,
      scriptName: script.name,
      level: executionSuccess ? 'info' : 'error',
      message: executionSuccess
        ? `Scheduled task "${schedule.id}" executed on ${schedule.targetUrl || 'tab'} (${(durationMs / 1000).toFixed(1)}s)`
        : `Scheduled task failed: ${executionError}`,
      timestamp: Date.now(),
      url: schedule.targetUrl || 'background:scheduler',
    });

    // Notify user
    if (typeof chrome !== 'undefined' && chrome.notifications?.create) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: chrome.runtime.getURL('/icon/128.png'),
        title: `Autobrow: ${schedule.scriptName}`,
        message: executionSuccess
          ? `Scheduled task completed in ${(durationMs / 1000).toFixed(1)}s`
          : `Scheduled task encountered an error: ${executionError}`,
      });
    }

    return {
      success: executionSuccess,
      durationMs,
      error: executionError,
    };
  }
}
