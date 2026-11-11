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
    <div className="p-6 h-full overflow-y-auto space-y-6 bg-slate-900 text-slate-200">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Clock className="w-6 h-6 text-indigo-400" />
            <span>Scheduled Background Automations</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Run scripts periodically in background tabs with automated page loading, execution timers, and auto-close.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsModalOpen(true)}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-indigo-600/30"
          >
            <Plus className="w-4 h-4" />
            <span>New Schedule</span>
          </button>
        </div>
      </div>

      {/* Toast Alert */}
      {toastMessage && (
        <div className="p-3 bg-indigo-950/90 border border-indigo-500/50 text-indigo-200 text-xs rounded-lg flex items-center gap-2 shadow-lg">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Schedule List */}
      <div className="space-y-3">
        {schedules.length === 0 ? (
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-8 text-center text-slate-400 space-y-3">
            <Clock className="w-12 h-12 text-slate-700 mx-auto" />
            <div>
              <h3 className="text-sm font-semibold text-slate-200">No Scheduled Tasks Yet</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                Configure background schedules to monitor website changes, scrape data hourly, or run automated form checks hands-free.
              </p>
            </div>
            <button
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Your First Schedule</span>
            </button>
          </div>
        ) : (
          schedules.map((schedule) => (
            <div
              key={schedule.id}
              className={`p-4 bg-slate-950 border rounded-xl transition-colors ${
                schedule.enabled ? 'border-slate-800 hover:border-slate-700' : 'border-slate-850 opacity-60'
              }`}
            >
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="font-bold text-sm text-white truncate">{schedule.scriptName}</span>
                    <span className="px-2 py-0.5 rounded bg-indigo-950/80 border border-indigo-800/60 text-indigo-300 text-[10px] font-mono font-semibold">
                      Every {schedule.intervalMinutes}m
                    </span>
                    {schedule.autoClose && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px]">
                        Auto-close tab
                      </span>
                    )}
                  </div>

                  {schedule.targetUrl && (
                    <a
                      href={schedule.targetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-slate-400 hover:text-indigo-400 flex items-center gap-1 mt-1 truncate hover:underline"
                    >
                      <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
                      <span className="truncate">{schedule.targetUrl}</span>
                    </a>
                  )}

                  <div className="flex flex-wrap items-center gap-4 mt-2 text-[11px] text-slate-500">
                    <span>
                      Runs: <strong className="text-slate-300">{schedule.executionCount || 0}</strong> times
                    </span>
                    {schedule.lastRun && (
                      <span>
                        Last run:{' '}
                        <span className="text-slate-300">
                          {new Date(schedule.lastRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </span>
                    )}
                    {schedule.lastStatus && (
                      <span className="flex items-center gap-1">
                        Status:{' '}
                        {schedule.lastStatus === 'success' ? (
                          <span className="text-emerald-400 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Success {schedule.lastDurationMs ? `(${(schedule.lastDurationMs / 1000).toFixed(1)}s)` : ''}
                          </span>
                        ) : (
                          <span className="text-rose-400 font-semibold flex items-center gap-1" title={schedule.lastError}>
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
                    onClick={() => handleRunNow(schedule)}
                    disabled={runningId === schedule.id}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-700"
                    title="Trigger immediate execution"
                  >
                    {runningId === schedule.id ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                        <span>Running...</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current text-indigo-400" />
                        <span>Run Now</span>
                      </>
                    )}
                  </button>

                  {/* Toggle button */}
                  <button
                    onClick={() => handleToggleSchedule(schedule)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${
                      schedule.enabled
                        ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-300 hover:bg-emerald-900/60'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'
                    }`}
                  >
                    {schedule.enabled ? 'Active' : 'Paused'}
                  </button>

                  <button
                    onClick={() => handleDeleteSchedule(schedule.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors"
                    title="Delete schedule"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create Schedule Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
              <span className="text-sm font-bold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-400" />
                Create Automated Schedule
              </span>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSchedule} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Userscript to Execute
                </label>
                <select
                  value={formScriptId}
                  onChange={(e) => setFormScriptId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  {scripts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (v{s.version || '1.0'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Target Website URL
                </label>
                <input
                  type="url"
                  required
                  placeholder="https://example.com/feed"
                  value={formTargetUrl}
                  onChange={(e) => setFormTargetUrl(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Autobrow will open this URL in a background tab to execute your script.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Recurring Interval (Minutes)
                </label>
                <div className="flex gap-2 mb-2">
                  {[15, 30, 60, 360, 1440].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setFormIntervalMinutes(mins)}
                      className={`flex-1 py-1 px-2 rounded text-[11px] font-mono border transition-colors ${
                        formIntervalMinutes === mins
                          ? 'bg-indigo-600 text-white border-indigo-500 font-semibold'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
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
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                <div>
                  <span className="text-xs font-semibold text-slate-300 block">Auto-close Tab</span>
                  <span className="text-[10px] text-slate-500">Close background tab after script finishes</span>
                </div>
                <input
                  type="checkbox"
                  checked={formAutoClose}
                  onChange={(e) => setFormAutoClose(e.target.checked)}
                  className="w-4 h-4 accent-indigo-500 rounded bg-slate-950 border-slate-700 cursor-pointer"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition-colors"
                >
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
