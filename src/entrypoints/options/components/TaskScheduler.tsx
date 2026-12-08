import React, { useState, useEffect } from 'react';
import { UserScript } from '../../../types/script';
import { ScheduleEngine, ScriptSchedule } from '../../../utils/automation-modules/scheduler';
import {
  Clock,
  Play,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  XCircle,
  RefreshCw,
  AlertCircle,
  Calendar,
  X,
  Layers,
  ArrowRight,
} from 'lucide-react';

interface TaskSchedulerProps {
  scripts: UserScript[];
}

export function TaskScheduler({ scripts }: TaskSchedulerProps) {
  const [schedules, setSchedules] = useState<ScriptSchedule[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // New schedule form state
  const [formScriptId, setFormScriptId] = useState<string>(scripts[0]?.id || '');
  const [formTargetUrl, setFormTargetUrl] = useState<string>('https://news.ycombinator.com');
  const [formIntervalMinutes, setFormIntervalMinutes] = useState<number>(30);
  const [formAutoClose, setFormAutoClose] = useState<boolean>(true);

  useEffect(() => {
    loadSchedules();
  }, []);

  useEffect(() => {
    if (scripts.length > 0 && !formScriptId) {
      setFormScriptId(scripts[0].id);
    }
  }, [scripts]);

  async function loadSchedules() {
    const list = await ScheduleEngine.getSchedules();
    setSchedules(list);
  }

  function showToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }

  async function handleToggleSchedule(schedule: ScriptSchedule) {
    const updated = !schedule.enabled;
    await ScheduleEngine.toggleSchedule(schedule.id, updated);
    await loadSchedules();
    showToast(`Schedule "${schedule.scriptName}" ${updated ? 'activated' : 'paused'}`);
  }

  async function handleDeleteSchedule(id: string) {
    if (confirm('Delete this automated schedule?')) {
      await ScheduleEngine.removeSchedule(id);
      await loadSchedules();
      showToast('Schedule deleted');
    }
  }

  async function handleRunNow(schedule: ScriptSchedule) {
    setRunningId(schedule.id);
    try {
      const res = await ScheduleEngine.executeScheduledTask(schedule.id);
      await loadSchedules();
      if (res.success) {
        showToast(`Task finished in ${(res.durationMs / 1000).toFixed(1)}s ✨`);
      } else {
        showToast(`Task error: ${res.error || 'Failed'}`);
      }
    } catch (err: any) {
      showToast(`Error: ${err.message || String(err)}`);
    } finally {
      setRunningId(null);
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    const script = scripts.find((s) => s.id === formScriptId);
    if (!script) {
      alert('Please select a valid script.');
      return;
    }

    const newSchedule: ScriptSchedule = {
      id: `sched_${Math.random().toString(36).slice(2, 10)}`,
      scriptId: script.id,
      scriptName: script.name,
      targetUrl: formTargetUrl.trim(),
      intervalMinutes: Math.max(1, formIntervalMinutes),
      autoClose: formAutoClose,
      enabled: true,
      createdAt: Date.now(),
      executionCount: 0,
    };

    await ScheduleEngine.saveSchedule(newSchedule);
    await loadSchedules();
    setIsModalOpen(false);
    showToast(`Scheduled "${script.name}" every ${formIntervalMinutes} min! ⏰`);
  }

  return (
    <div className="p-5 md:p-6 h-full overflow-y-auto space-y-5 bg-transparent text-slate-900 dark:text-slate-100 min-w-0 pb-16 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Scheduled Automations</span>
          </h1>
          <p className="ui-view-subtitle">
            Run scripts periodically in background tabs with automated page loading and tab cleanup.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="ui-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Schedule</span>
          </button>
        </div>
      </div>

      {/* Toast Alert */}
      {toastMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs rounded-lg flex items-center gap-2 font-medium">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Schedule List */}
      <div className="space-y-3">
        {schedules.length === 0 ? (
          <div className="ui-card p-10 text-center space-y-3">
            <Clock className="w-9 h-9 text-slate-400 dark:text-slate-500 mx-auto" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">No Scheduled Tasks Yet</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1">
                Configure background schedules to monitor website changes, scrape data hourly, or run automated checks hands-free.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="ui-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Schedule</span>
            </button>
          </div>
        ) : (
          <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {schedules.map((schedule) => (
              <div
                key={schedule.id}
                className={`p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850 ${
                  !schedule.enabled ? 'opacity-65 hover:opacity-100' : ''
                }`}
              >
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                        {schedule.scriptName}
                      </span>
                      <span className="ui-badge-indigo font-mono tabular-nums">
                        Every {schedule.intervalMinutes}m
                      </span>
                      {schedule.autoClose && (
                        <span className="ui-badge-neutral">Auto-close tab</span>
                      )}
                    </div>

                    {schedule.targetUrl && (
                      <a
                        href={schedule.targetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1 mt-1 truncate hover:underline"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{schedule.targetUrl}</span>
                      </a>
                    )}

                    <div className="flex flex-wrap items-center gap-4 mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        Runs: <strong className="text-slate-800 dark:text-slate-200 font-medium">{schedule.executionCount || 0}</strong>
                      </span>
                      {schedule.lastRun && (
                        <span>
                          Last run:{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-medium">
                            {new Date(schedule.lastRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </span>
                      )}
                      {schedule.lastStatus && (
                        <span className="flex items-center gap-1">
                          Status:{' '}
                          {schedule.lastStatus === 'success' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              Success {schedule.lastDurationMs ? `(${(schedule.lastDurationMs / 1000).toFixed(1)}s)` : ''}
                            </span>
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1" title={schedule.lastError}>
                              <XCircle className="w-3 h-3" />
                              Failed
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right Action Buttons */}
                  <div className="flex items-center gap-2 self-end md:self-center">
                    <button
                      type="button"
                      onClick={() => handleRunNow(schedule)}
                      disabled={runningId === schedule.id}
                      className="ui-btn-secondary"
                      title="Trigger immediate execution"
                    >
                      {runningId === schedule.id ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
                          <span>Running…</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current text-indigo-600 dark:text-indigo-400" />
                          <span>Run Now</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleSchedule(schedule)}
                      className={schedule.enabled ? 'ui-badge-emerald py-1.5 px-3 cursor-pointer' : 'ui-badge-neutral py-1.5 px-3 cursor-pointer'}
                    >
                      {schedule.enabled ? 'Active' : 'Paused'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSchedule(schedule.id)}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-md transition-colors cursor-pointer"
                      title="Delete schedule"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Schedule Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
              <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Create Automated Schedule</span>
              </span>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white p-1 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSchedule} className="p-5 space-y-4">
              <div>
                <label className="ui-label">Userscript to Execute</label>
                <select
                  value={formScriptId}
                  onChange={(e) => setFormScriptId(e.target.value)}
                  className="ui-select w-full"
                >
                  {scripts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (v{s.version || '1.0'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="ui-label">Target Website URL</label>
                <input
                  type="url"
                  required
                  placeholder="https://example.com/feed"
                  value={formTargetUrl}
                  onChange={(e) => setFormTargetUrl(e.target.value)}
                  className="ui-input"
                />
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  Autobrow opens this URL in a background tab to execute your script.
                </span>
              </div>

              <div>
                <label className="ui-label">Recurring Interval (Minutes)</label>
                <div className="flex gap-1.5 mb-2">
                  {[15, 30, 60, 360, 1440].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setFormIntervalMinutes(mins)}
                      className={`flex-1 py-1 px-2 rounded-md text-xs font-mono border transition-colors cursor-pointer ${
                        formIntervalMinutes === mins
                          ? 'bg-indigo-600 text-white border-indigo-600 font-medium'
                          : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {mins < 60 ? `${mins}m` : mins === 60 ? '1h' : mins === 360 ? '6h' : '24h'}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={formIntervalMinutes}
                  onChange={(e) => setFormIntervalMinutes(Number(e.target.value))}
                  className="ui-input font-mono"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 block">Auto-close Tab</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Close background tab after script finishes</span>
                </div>
                <input
                  type="checkbox"
                  checked={formAutoClose}
                  onChange={(e) => setFormAutoClose(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="ui-btn-ghost"
                >
                  Cancel
                </button>
                <button type="submit" className="ui-btn-primary">
                  Save Schedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
