import { describe, it, expect, beforeEach } from 'vitest';
import { ScheduleEngine, ScriptSchedule } from '../src/utils/automation-modules/scheduler';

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
});
