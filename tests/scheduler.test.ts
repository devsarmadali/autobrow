import { describe, it, expect, beforeEach } from 'vitest';
import {
  ScheduleEngine,
  ScriptSchedule,
  computeNextRunTimestamp,
  deriveTargetUrlFromScript,
  deriveCandidateUrlsFromScript,
  formatScheduleCadence,
} from '../src/utils/automation-modules/scheduler';

describe('ScheduleEngine (Scheduled Background Automations)', () => {
  beforeEach(async () => {
    // Clear schedules
    const existing = await ScheduleEngine.getSchedules();
    for (const item of existing) {
      await ScheduleEngine.removeSchedule(item.id);
    }
  });

  it('saves and retrieves schedules', async () => {
    const testSchedule: ScriptSchedule = {
      id: 'sched_test_1',
      scriptId: 'script_123',
      scriptName: 'HackerNews Top Stories Scraper',
      targetUrl: 'https://news.ycombinator.com',
      intervalMinutes: 15,
      autoClose: true,
      enabled: true,
    };

    await ScheduleEngine.saveSchedule(testSchedule);
    const retrieved = await ScheduleEngine.getSchedule('sched_test_1');

    expect(retrieved).not.toBeNull();
    expect(retrieved?.scriptName).toBe('HackerNews Top Stories Scraper');
    expect(retrieved?.intervalMinutes).toBe(15);
    expect(retrieved?.enabled).toBe(true);
    expect(retrieved?.executionCount).toBe(0);
    expect(retrieved?.nextRun).toBeGreaterThan(Date.now());
  });

  it('toggles schedule activation state', async () => {
    const testSchedule: ScriptSchedule = {
      id: 'sched_test_2',
      scriptId: 'script_456',
      scriptName: 'Price Monitor',
      targetUrl: 'https://example.com/products',
      intervalMinutes: 60,
      autoClose: false,
      enabled: true,
    };

    await ScheduleEngine.saveSchedule(testSchedule);
    await ScheduleEngine.toggleSchedule('sched_test_2', false);

    const updated = await ScheduleEngine.getSchedule('sched_test_2');
    expect(updated?.enabled).toBe(false);
  });

  it('removes schedule cleanly', async () => {
    const testSchedule: ScriptSchedule = {
      id: 'sched_test_3',
      scriptId: 'script_789',
      scriptName: 'Form Check',
      targetUrl: 'https://example.com',
      intervalMinutes: 30,
      autoClose: true,
      enabled: true,
    };

    await ScheduleEngine.saveSchedule(testSchedule);
    await ScheduleEngine.removeSchedule('sched_test_3');

    const result = await ScheduleEngine.getSchedule('sched_test_3');
    expect(result).toBeNull();
  });

  it('derives runnable target URLs from script @match rules (preserving ports & skipping <all_urls>)', () => {
    expect(
      deriveTargetUrlFromScript({
        matches: ['http://116.0.52.43:90/PunjabHighway/*'],
        includes: [],
      })
    ).toBe('http://116.0.52.43:90/PunjabHighway/');

    expect(
      deriveTargetUrlFromScript({
        matches: ['<all_urls>', '*://*.example.com/app/*'],
        includes: [],
      })
    ).toBe('https://example.com/app/');

    expect(
      deriveTargetUrlFromScript({
        matches: ['<all_urls>', '*://*/*'],
        includes: [],
      })
    ).toBe('');

    expect(
      deriveCandidateUrlsFromScript({
        matches: [
          'http://116.0.52.52:82/Property/SearchPropertyETI*',
          'http://116.0.52.52:82/Property/AddProperty*',
        ],
        includes: [],
      })
    ).toEqual([
      'http://116.0.52.52:82/Property/SearchPropertyETI',
      'http://116.0.52.52:82/Property/AddProperty',
    ]);
  });

  it('computes next run timestamps accurately for interval, daily, weekly, and once schedules', () => {
    const base = new Date(2026, 11, 24, 10, 0, 0, 0).getTime(); // Thursday Dec 24, 2026 10:00

    const intervalNext = computeNextRunTimestamp(
      { scheduleType: 'interval', intervalMinutes: 45, enabled: true },
      base
    );
    expect(intervalNext).toBe(base + 45 * 60_000);

    // Daily later today
    const dailySameDay = computeNextRunTimestamp(
      { scheduleType: 'daily', intervalMinutes: 30, timeOfDay: '14:30', enabled: true },
      base
    );
    const d1 = new Date(dailySameDay!);
    expect([d1.getDate(), d1.getHours(), d1.getMinutes()]).toEqual([24, 14, 30]);

    // Daily already passed today -> tomorrow
    const dailyTomorrow = computeNextRunTimestamp(
      { scheduleType: 'daily', intervalMinutes: 30, timeOfDay: '08:15', enabled: true },
      base
    );
    const d2 = new Date(dailyTomorrow!);
    expect([d2.getDate(), d2.getHours(), d2.getMinutes()]).toEqual([25, 8, 15]);

    // Weekly on Mondays (day 1) at 09:00 -> Mon Dec 28, 2026
    const weeklyNext = computeNextRunTimestamp(
      {
        scheduleType: 'weekly',
        intervalMinutes: 30,
        timeOfDay: '09:00',
        daysOfWeek: [1],
        enabled: true,
      },
      base
    );
    const d3 = new Date(weeklyNext!);
    expect([d3.getDay(), d3.getDate(), d3.getHours(), d3.getMinutes()]).toEqual([1, 28, 9, 0]);

    // One-time future vs past
    const futureMs = base + 3600_000;
    expect(
      computeNextRunTimestamp(
        { scheduleType: 'once', intervalMinutes: 30, runAtTimestamp: futureMs, enabled: true },
        base
      )
    ).toBe(futureMs);
    expect(
      computeNextRunTimestamp(
        { scheduleType: 'once', intervalMinutes: 30, runAtTimestamp: base - 1000, enabled: true },
        base
      )
    ).toBeUndefined();

    expect(
      formatScheduleCadence({
        id: 's1',
        scriptId: 'a',
        scriptName: 'A',
        targetUrl: 'https://x.com',
        scheduleType: 'daily',
        timeOfDay: '09:30',
        intervalMinutes: 30,
        autoClose: true,
        enabled: true,
      })
    ).toBe('Daily at 09:30');
  });
});
