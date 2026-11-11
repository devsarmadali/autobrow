export interface ScriptSchedule {
  scriptId: string;
  scriptName: string;
  intervalMinutes: number;
  lastRun?: number;
  nextRun?: number;
  enabled: boolean;
}

export class ScheduleEngine {
  private static STORAGE_KEY = 'autobrow_schedules';

  static async getSchedules(): Promise<ScriptSchedule[]> {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([this.STORAGE_KEY], (res) => {
          resolve(res[this.STORAGE_KEY] || []);
        });
      });
    }
    return [];
  }

  static async saveSchedule(schedule: ScriptSchedule): Promise<void> {
    const list = await this.getSchedules();
    const index = list.findIndex((s) => s.scriptId === schedule.scriptId);
    if (index >= 0) {
      list[index] = schedule;
    } else {
      list.push(schedule);
    }

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [this.STORAGE_KEY]: list });
    }

    // Register or clear alarm with chrome.alarms API
    if (typeof chrome !== 'undefined' && chrome.alarms) {
      const alarmName = `autobrow_alarm_${schedule.scriptId}`;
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

  static async removeSchedule(scriptId: string): Promise<void> {
    const list = await this.getSchedules();
    const filtered = list.filter((s) => s.scriptId !== scriptId);

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [this.STORAGE_KEY]: filtered });
    }

    if (typeof chrome !== 'undefined' && chrome.alarms) {
      chrome.alarms.clear(`autobrow_alarm_${scriptId}`);
    }
  }
}
