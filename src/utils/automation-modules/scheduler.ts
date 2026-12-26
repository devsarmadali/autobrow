/**
 * Scheduled Background Automation Engine for Autobrow.
 * Supports interval, daily (time-of-day), weekly (days + time-of-day), and one-time schedules
 * backed by chrome.alarms, real tab-load detection, optional tab reuse, and Google Drive sync.
 */

import { UserScript } from '../../types/script';
import { storage } from '../storage';
import { hasAllUrlsPattern } from '../matcher';
import {
  createTab,
  queryTabs,
  removeTab,
  runSafeScriptInTab,
  storageLocalSet,
} from '../webext';

export type ScheduleType = 'interval' | 'daily' | 'weekly' | 'once';

export interface ScriptSchedule {
  id: string;
  scriptId: string;
  scriptName: string;
  targetUrl: string;
  scheduleType?: ScheduleType;
  intervalMinutes: number;
  timeOfDay?: string; // "HH:MM" 24-hour local time
  daysOfWeek?: number[]; // 0=Sun .. 6=Sat
  runAtTimestamp?: number; // epoch ms for 'once'
  reuseExistingTab?: boolean;
  autoClose: boolean;
  enabled: boolean;
  lastRun?: number;
  lastStatus?: 'success' | 'failed';
  lastError?: string;
  lastDurationMs?: number;
  executionCount?: number;
  nextRun?: number;
  createdAt?: number;
  updatedAt?: number;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function patternToRunnableUrl(rawPattern: string): string {
  if (!rawPattern || typeof rawPattern !== 'string') return '';
  const trimmed = rawPattern.trim();
  if (!trimmed) return '';
  // Skip regex rules & broad wildcards
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) return '';
  if (hasAllUrlsPattern({ matches: [trimmed] })) return '';
  if (!trimmed.includes('://')) return '';

  const parts = trimmed.match(/^(\*|https?):\/\/([^/?#]+)(.*)$/i);
  if (!parts) return '';

  const scheme = parts[1].toLowerCase() === '*' ? 'https' : parts[1].toLowerCase();
  let host = parts[2].trim();
  if (host === '*' || host === '*:*') return '';
  // Convert `*.example.com` to `example.com`
  if (host.startsWith('*.')) {
    host = host.slice(2);
  }
  // Reject remaining wildcards in host
  if (host.includes('*')) return '';

  let rest = parts[3] || '/';
  // Trim trailing wildcard suffixes cleanly while preserving directory slash or exact path
  if (rest.includes('*')) {
    const firstStar = rest.indexOf('*');
    rest = rest.slice(0, firstStar);
  }
  if (!rest) rest = '/';
  if (!rest.startsWith('/')) rest = `/${rest}`;
  // Strip dangling trailing `?` or `&` left after trimming query wildcards
  rest = rest.replace(/[?&]+$/, '');

  const candidate = `${scheme}://${host}${rest}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return candidate;
  } catch {
    return '';
  }
}

/**
 * Extracts all unique concrete runnable URLs declared in a script's @match / @include rules.
 */
export function deriveCandidateUrlsFromScript(
  script: Pick<UserScript, 'matches' | 'includes'> | null | undefined
): string[] {
  if (!script) return [];
  const rawList = [...(script.matches || []), ...(script.includes || [])];
  const seen = new Set<string>();
  const results: string[] = [];

  for (const raw of rawList) {
    const url = patternToRunnableUrl(raw);
    if (url && !seen.has(url)) {
      seen.add(url);
      results.push(url);
    }
  }
  return results;
}

/**
 * Returns the primary runnable target URL derived from a script's @match / @include metadata,
 * or empty string if the script only uses broad `<all_urls>` wildcards.
 */
export function deriveTargetUrlFromScript(
  script: Pick<UserScript, 'matches' | 'includes'> | null | undefined
): string {
  return deriveCandidateUrlsFromScript(script)[0] || '';
}

function parseTimeOfDay(timeOfDay?: string): { hours: number; minutes: number } {
  const m = String(timeOfDay || '09:00').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { hours: 9, minutes: 0 };
  const hours = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const minutes = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return { hours, minutes };
}

/**
 * Computes the next scheduled execution timestamp (local wall-clock time for daily/weekly/once).
 */
export function computeNextRunTimestamp(
  schedule: Pick<
    ScriptSchedule,
    'scheduleType' | 'intervalMinutes' | 'timeOfDay' | 'daysOfWeek' | 'runAtTimestamp' | 'enabled'
  >,
  nowMs: number = Date.now()
): number | undefined {
  if (!schedule.enabled) return undefined;

  const type: ScheduleType = schedule.scheduleType || 'interval';

  if (type === 'interval') {
    const mins = Math.max(1, Number(schedule.intervalMinutes) || 1);
    return nowMs + mins * 60_000;
  }

  if (type === 'once') {
    if (typeof schedule.runAtTimestamp === 'number' && schedule.runAtTimestamp > nowMs) {
      return schedule.runAtTimestamp;
    }
    return undefined;
  }

  const { hours, minutes } = parseTimeOfDay(schedule.timeOfDay);

  if (type === 'daily') {
    const candidate = new Date(nowMs);
    candidate.setHours(hours, minutes, 0, 0);
    if (candidate.getTime() <= nowMs) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.getTime();
  }

  if (type === 'weekly') {
    const validDays =
      Array.isArray(schedule.daysOfWeek) && schedule.daysOfWeek.length > 0
        ? schedule.daysOfWeek.filter((d) => d >= 0 && d <= 6)
        : [1, 2, 3, 4, 5];
    const daySet = new Set(validDays.length > 0 ? validDays : [1]);

    for (let offset = 0; offset <= 7; offset++) {
      const candidate = new Date(nowMs);
      candidate.setDate(candidate.getDate() + offset);
      candidate.setHours(hours, minutes, 0, 0);
      if (daySet.has(candidate.getDay()) && candidate.getTime() > nowMs) {
        return candidate.getTime();
      }
    }
    return undefined;
  }

  return nowMs + Math.max(1, Number(schedule.intervalMinutes) || 30) * 60_000;
}

/**
 * Formats a concise human-readable cadence badge for a schedule.
 */
export function formatScheduleCadence(schedule: ScriptSchedule): string {
  const type: ScheduleType = schedule.scheduleType || 'interval';
  const timeStr = schedule.timeOfDay || '09:00';

  if (type === 'daily') {
    return `Daily at ${timeStr}`;
  }
  if (type === 'weekly') {
    const days =
      Array.isArray(schedule.daysOfWeek) && schedule.daysOfWeek.length > 0
        ? [...new Set(schedule.daysOfWeek)].sort((a, b) => a - b)
        : [1, 2, 3, 4, 5];
    const dayLabel =
      days.length === 7
        ? 'Every day'
        : days.map((d) => DAY_NAMES[d] || '').filter(Boolean).join(', ');
    return `${dayLabel} at ${timeStr}`;
  }
  if (type === 'once') {
    if (schedule.runAtTimestamp) {
      const dt = new Date(schedule.runAtTimestamp);
      return `Once · ${dt.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    }
    return 'One-time';
  }
  const mins = Math.max(1, schedule.intervalMinutes || 1);
  if (mins >= 60 && mins % 60 === 0) {
    return `Every ${mins / 60}h`;
  }
  return `Every ${mins}m`;
}

function waitForTabLoadComplete(tabId: number, timeoutMs: number = 15000): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.onUpdated?.addListener) {
    return new Promise((resolve) => setTimeout(resolve, 1500));
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        chrome.tabs.onUpdated.removeListener(onUpdated);
      } catch {}
      // Allow SPA hydration briefly after status=complete
      setTimeout(resolve, 600);
    };

    const onUpdated = (updatedId: number, info: chrome.tabs.TabChangeInfo) => {
      if (updatedId === tabId && info.status === 'complete') {
        finish();
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

function scheduleAlarmForItem(schedule: ScriptSchedule): void {
  if (typeof chrome === 'undefined' || !chrome.alarms) return;
  const alarmName = `autobrow_alarm_${schedule.id}`;
  if (!schedule.enabled || !schedule.nextRun) {
    chrome.alarms.clear(alarmName);
    return;
  }

  const type: ScheduleType = schedule.scheduleType || 'interval';
  if (type === 'interval') {
    chrome.alarms.create(alarmName, {
      when: schedule.nextRun,
      periodInMinutes: Math.max(1, schedule.intervalMinutes || 1),
    });
  } else {
    chrome.alarms.create(alarmName, {
      when: schedule.nextRun,
    });
  }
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
          const list = Array.isArray(res?.[this.STORAGE_KEY]) ? res[this.STORAGE_KEY] : [];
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
   * Creates or updates a schedule, computing nextRun and configuring chrome.alarms.
   */
  static async saveSchedule(schedule: ScriptSchedule): Promise<ScriptSchedule> {
    const list = await this.getSchedules();
    const index = list.findIndex((s) => s.id === schedule.id);

    const now = Date.now();
    const updatedSchedule: ScriptSchedule = {
      ...schedule,
      scheduleType: schedule.scheduleType || 'interval',
      intervalMinutes: Math.max(1, Number(schedule.intervalMinutes) || 30),
      executionCount: schedule.executionCount || 0,
      createdAt: schedule.createdAt || now,
      updatedAt: now,
      nextRun: computeNextRunTimestamp(schedule, now),
    };

    if (index >= 0) {
      list[index] = updatedSchedule;
    } else {
      list.push(updatedSchedule);
    }

    this.memorySchedules = [...list];
    await storageLocalSet({ [this.STORAGE_KEY]: list });
    scheduleAlarmForItem(updatedSchedule);
    return updatedSchedule;
  }

  /**
   * Reconciles chrome.alarms with stored schedules (call on startup, install & cloud pull).
   */
  static async reconcileAlarms(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.alarms) return;
    const list = await this.getSchedules();
    const now = Date.now();
    const activeIds = new Set<string>();
    let changed = false;

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      activeIds.add(`autobrow_alarm_${s.id}`);
      if (!s.enabled) {
        chrome.alarms.clear(`autobrow_alarm_${s.id}`);
        continue;
      }
      let nextRun = s.nextRun;
      if (!nextRun || nextRun <= now) {
        nextRun = computeNextRunTimestamp(s, now);
        list[i] = { ...s, nextRun, updatedAt: now };
        changed = true;
      }
      scheduleAlarmForItem(list[i]);
    }

    if (changed) {
      this.memorySchedules = [...list];
      await storageLocalSet({ [this.STORAGE_KEY]: list });
    }

    if (typeof chrome.alarms.getAll === 'function') {
      chrome.alarms.getAll((alarms) => {
        for (const a of alarms || []) {
          if (a.name.startsWith('autobrow_alarm_') && !activeIds.has(a.name)) {
            chrome.alarms.clear(a.name);
          }
        }
      });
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
    await storageLocalSet({ [this.STORAGE_KEY]: filtered });

    if (typeof chrome !== 'undefined' && chrome.alarms) {
      chrome.alarms.clear(`autobrow_alarm_${id}`);
    }
  }

  /**
   * Executes a scheduled task immediately (used by alarm trigger or 1-click 'Run Now' in UI).
   */
  static async executeScheduledTask(
    scheduleId: string
  ): Promise<{ success: boolean; durationMs: number; error?: string }> {
    const schedule = await this.getSchedule(scheduleId);
    if (!schedule) {
      return { success: false, durationMs: 0, error: 'Schedule not found' };
    }

    const script = await storage.getScript(schedule.scriptId);
    if (!script) {
      return {
        success: false,
        durationMs: 0,
        error: `Assigned script (${schedule.scriptId}) no longer exists`,
      };
    }

    const settings = await storage.getSettings();
    if (settings.scriptsEnabled === false) {
      return {
        success: false,
        durationMs: 0,
        error: 'Scripts engine is turned off',
      };
    }

    const startTime = Date.now();
    let executionSuccess = false;
    let executionError: string | undefined;

    try {
      if (
        typeof chrome !== 'undefined' &&
        typeof chrome.tabs?.create === 'function' &&
        schedule.targetUrl
      ) {
        let tabId: number | undefined;
        let reusedTab = false;

        if (schedule.reuseExistingTab) {
          const allTabs = await queryTabs({});
          let targetOriginPath = '';
          try {
            const parsed = new URL(schedule.targetUrl);
            targetOriginPath = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
          } catch {}
          const existing = allTabs.find((t) => {
            if (!t?.id || typeof t.url !== 'string') return false;
            if (t.url.startsWith(schedule.targetUrl)) return true;
            if (targetOriginPath) {
              try {
                const tp = new URL(t.url);
                return `${tp.origin}${tp.pathname}`.replace(/\/+$/, '') === targetOriginPath;
              } catch {
                return false;
              }
            }
            return false;
          });
          if (existing?.id) {
            tabId = existing.id;
            reusedTab = true;
          }
        }

        if (!tabId) {
          const tab = await createTab({ url: schedule.targetUrl, active: false });
          tabId = tab?.id;
          if (tabId) {
            await waitForTabLoadComplete(tabId, 15000);
          }
        }

        if (tabId) {
          const execRes = await runSafeScriptInTab(tabId, script);
          if (!execRes.success) {
            executionError = execRes.error;
          }

          await new Promise((resolve) => setTimeout(resolve, 1500));

          if (schedule.autoClose && !reusedTab) {
            try {
              await removeTab(tabId);
            } catch {}
          }

          executionSuccess = execRes.success;
        }
      } else {
        await new Promise((r) => setTimeout(r, 50));
        executionSuccess = true;
      }
    } catch (err: any) {
      executionSuccess = false;
      executionError = err?.message || String(err);
    }

    const durationMs = Date.now() - startTime;
    const finishedAt = Date.now();

    schedule.lastRun = finishedAt;
    schedule.lastStatus = executionSuccess ? 'success' : 'failed';
    schedule.lastError = executionError;
    schedule.lastDurationMs = durationMs;
    schedule.executionCount = (schedule.executionCount || 0) + 1;

    if (schedule.scheduleType === 'once') {
      schedule.enabled = false;
      schedule.nextRun = undefined;
    } else {
      schedule.nextRun = computeNextRunTimestamp(schedule, finishedAt);
    }

    await this.saveSchedule(schedule);

    await storage.addLog({
      scriptId: script.id,
      scriptName: script.name,
      level: executionSuccess ? 'info' : 'error',
      message: executionSuccess
        ? `Scheduled task "${schedule.scriptName}" executed on ${schedule.targetUrl || 'tab'} (${(durationMs / 1000).toFixed(1)}s)`
        : `Scheduled task failed: ${executionError}`,
      timestamp: finishedAt,
      url: schedule.targetUrl || 'background:scheduler',
    });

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
