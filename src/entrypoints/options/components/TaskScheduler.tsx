import React, { useState, useEffect, useMemo, useRef } from 'react';
import { UserScript } from '../../../types/script';
import {
  ScheduleEngine,
  ScheduleType,
  ScriptSchedule,
  computeNextRunTimestamp,
  deriveCandidateUrlsFromScript,
  deriveTargetUrlFromScript,
  formatScheduleCadence,
} from '../../../utils/automation-modules/scheduler';
import {
  Clock,
  Play,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Edit3,
  X,
  Calendar,
} from 'lucide-react';
import { ClockTimePicker } from './ClockTimePicker';

interface TaskSchedulerProps {
  scripts: UserScript[];
}

const DAY_BUTTONS: Array<{ id: number; label: string }> = [
  { id: 0, label: 'Sun' },
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
];

function toDatetimeLocalValue(ms: number): string {
  const dt = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function TaskScheduler({ scripts }: TaskSchedulerProps) {
  const [schedules, setSchedules] = useState<ScriptSchedule[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Schedule form state
  const [formScriptId, setFormScriptId] = useState<string>(scripts[0]?.id || '');
  const [formTargetUrl, setFormTargetUrl] = useState<string>('');
  const [formScheduleType, setFormScheduleType] = useState<ScheduleType>('daily');
  const [formIntervalMinutes, setFormIntervalMinutes] = useState<number>(30);
  const [formTimeOfDay, setFormTimeOfDay] = useState<string>('09:00');
  const [formDaysOfWeek, setFormDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);
  const [formRunAtLocal, setFormRunAtLocal] = useState<string>(() =>
    toDatetimeLocalValue(Date.now() + 60 * 60_000)
  );
  const [formReuseExistingTab, setFormReuseExistingTab] = useState<boolean>(true);
  const [formAutoClose, setFormAutoClose] = useState<boolean>(true);

  useEffect(() => {
    loadSchedules();
    const cleanupTimer = () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
      const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (area === 'local' && changes.autobrow_schedules) {
          loadSchedules();
        }
      };
      chrome.storage.onChanged.addListener(onChange);
      return () => {
        cleanupTimer();
        chrome.storage.onChanged.removeListener(onChange);
      };
    }
    return cleanupTimer;
  }, []);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen]);

  const selectedScript = useMemo(
    () => scripts.find((s) => s.id === formScriptId) || null,
    [scripts, formScriptId]
  );

  const candidateUrls = useMemo(
    () => deriveCandidateUrlsFromScript(selectedScript),
    [selectedScript]
  );

  const previewNextRun = useMemo(() => {
    const runAtMs = formRunAtLocal ? Date.parse(formRunAtLocal) : undefined;
    return computeNextRunTimestamp(
      {
        scheduleType: formScheduleType,
        intervalMinutes: formIntervalMinutes,
        timeOfDay: formTimeOfDay,
        daysOfWeek: formDaysOfWeek,
        runAtTimestamp: Number.isFinite(runAtMs) ? runAtMs : undefined,
        enabled: true,
      },
      Date.now()
    );
  }, [formScheduleType, formIntervalMinutes, formTimeOfDay, formDaysOfWeek, formRunAtLocal]);

  async function loadSchedules() {
    const list = await ScheduleEngine.getSchedules();
    setSchedules(list);
  }

  function showToast(msg: string) {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage(null);
    }, 3000);
  }

  function openCreateModal() {
    const firstScript = scripts[0];
    setEditingId(null);
    setFormScriptId(firstScript?.id || '');
    setFormTargetUrl(deriveTargetUrlFromScript(firstScript));
    setFormScheduleType('daily');
    setFormIntervalMinutes(30);
    setFormTimeOfDay('09:00');
    setFormDaysOfWeek([1, 2, 3, 4, 5]);
    setFormRunAtLocal(toDatetimeLocalValue(Date.now() + 60 * 60_000));
    setFormReuseExistingTab(true);
    setFormAutoClose(true);
    setIsModalOpen(true);
  }

  function openEditModal(schedule: ScriptSchedule) {
    const matchedScript = scripts.find((s) => s.id === schedule.scriptId);
    setEditingId(schedule.id);
    setFormScriptId(schedule.scriptId);
    setFormTargetUrl(schedule.targetUrl || deriveTargetUrlFromScript(matchedScript));
    setFormScheduleType(schedule.scheduleType || 'interval');
    setFormIntervalMinutes(schedule.intervalMinutes || 30);
    setFormTimeOfDay(schedule.timeOfDay || '09:00');
    setFormDaysOfWeek(
      Array.isArray(schedule.daysOfWeek) && schedule.daysOfWeek.length > 0
        ? schedule.daysOfWeek
        : [1, 2, 3, 4, 5]
    );
    setFormRunAtLocal(
      toDatetimeLocalValue(
        schedule.runAtTimestamp && schedule.runAtTimestamp > Date.now()
          ? schedule.runAtTimestamp
          : Date.now() + 60 * 60_000
      )
    );
    setFormReuseExistingTab(Boolean(schedule.reuseExistingTab));
    setFormAutoClose(schedule.autoClose);
    setIsModalOpen(true);
  }

  function handleScriptSelectionChange(nextScriptId: string) {
    setFormScriptId(nextScriptId);
    const nextScript = scripts.find((s) => s.id === nextScriptId);
    setFormTargetUrl(deriveTargetUrlFromScript(nextScript));
  }

  function toggleDayOfWeek(dayId: number) {
    setFormDaysOfWeek((prev) => {
      if (prev.includes(dayId)) {
        if (prev.length === 1) return prev; // Keep at least 1 day selected
        return prev.filter((d) => d !== dayId);
      }
      return [...prev, dayId].sort((a, b) => a - b);
    });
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
        showToast(`Task finished in ${(res.durationMs / 1000).toFixed(1)}s`);
      } else {
        showToast(`Task error: ${res.error || 'Failed'}`);
      }
    } catch (err: any) {
      showToast(`Error: ${err.message || String(err)}`);
    } finally {
      setRunningId(null);
    }
  }

  async function handleSubmitSchedule(e: React.FormEvent) {
    e.preventDefault();
    const script = scripts.find((s) => s.id === formScriptId);
    if (!script) {
      alert('Please select a valid script.');
      return;
    }

    const trimmedUrl = formTargetUrl.trim();
    if (!trimmedUrl) {
      alert('Please enter a target website URL to run this script on.');
      return;
    }

    let runAtTimestamp: number | undefined;
    if (formScheduleType === 'once') {
      const parsedMs = Date.parse(formRunAtLocal);
      if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
        alert('Please choose a future date and time for a one-time schedule.');
        return;
      }
      runAtTimestamp = parsedMs;
    }

    const existing = editingId ? schedules.find((s) => s.id === editingId) : undefined;
    const saved = await ScheduleEngine.saveSchedule({
      id: existing?.id || `sched_${Math.random().toString(36).slice(2, 10)}`,
      scriptId: script.id,
      scriptName: script.name,
      targetUrl: trimmedUrl,
      scheduleType: formScheduleType,
      intervalMinutes: Math.max(1, formIntervalMinutes),
      timeOfDay:
        formScheduleType === 'daily' || formScheduleType === 'weekly'
          ? formTimeOfDay
          : existing?.timeOfDay,
      daysOfWeek: formScheduleType === 'weekly' ? [...formDaysOfWeek] : existing?.daysOfWeek,
      runAtTimestamp: formScheduleType === 'once' ? runAtTimestamp : undefined,
      reuseExistingTab: formReuseExistingTab,
      autoClose: formAutoClose,
      enabled: existing ? existing.enabled : true,
      executionCount: existing?.executionCount || 0,
      createdAt: existing?.createdAt || Date.now(),
      lastRun: existing?.lastRun,
      lastStatus: existing?.lastStatus,
      lastError: existing?.lastError,
      lastDurationMs: existing?.lastDurationMs,
    });

    await loadSchedules();
    setIsModalOpen(false);
    setEditingId(null);
    showToast(`${editingId ? 'Updated' : 'Scheduled'} "${script.name}" (${formatScheduleCadence(saved)})`);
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
            Run scripts at an exact time of day, weekly schedule, one-time date, or recurring interval — synced across PCs.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={openCreateModal}
            className="ui-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Schedule</span>
          </button>
        </div>
      </div>

      {/* Toast Alert */}
      {toastMessage && (
        <div className="ui-fade-in p-3 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs rounded-lg flex items-center gap-2 font-medium shadow-xs">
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
                Pick any userscript and Autobrow automatically pulls its target URL from <code className="font-mono">@match</code> so you can schedule exact times hands-free.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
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
                        {formatScheduleCadence(schedule)}
                      </span>
                      {schedule.reuseExistingTab && (
                        <span className="ui-badge-neutral">Reuse tab</span>
                      )}
                      {schedule.autoClose && !schedule.reuseExistingTab && (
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
                      {schedule.enabled && schedule.nextRun && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-indigo-500" />
                          <span>
                            Next:{' '}
                            <strong className="text-slate-800 dark:text-slate-200 font-medium">
                              {new Date(schedule.nextRun).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </strong>
                          </span>
                        </span>
                      )}
                      <span>
                        Runs: <strong className="text-slate-800 dark:text-slate-200 font-medium">{schedule.executionCount || 0}</strong>
                      </span>
                      {schedule.lastRun && (
                        <span>
                          Last:{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-medium">
                            {new Date(schedule.lastRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </span>
                      )}
                      {schedule.lastStatus && (
                        <span className="flex items-center gap-1">
                          {schedule.lastStatus === 'success' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              OK {schedule.lastDurationMs ? `(${(schedule.lastDurationMs / 1000).toFixed(1)}s)` : ''}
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
                      onClick={() => openEditModal(schedule)}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 rounded-md transition-colors cursor-pointer"
                      title="Edit schedule"
                    >
                      <Edit3 className="w-4 h-4" />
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

      {/* Compact, Responsive Create / Edit Schedule Modal */}
      {isModalOpen && (
        <div
          className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="ui-modal-panel bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-xl max-h-[86vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between bg-slate-50 dark:bg-slate-950 flex-shrink-0">
              <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />
                <span>{editingId ? 'Edit Schedule' : 'New Schedule'}</span>
              </span>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitSchedule} className="p-4 space-y-3 overflow-y-auto">
              {/* Row 1: Userscript + Schedule Mode side-by-side */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="ui-label">Userscript</label>
                  <select
                    value={formScriptId}
                    onChange={(e) => handleScriptSelectionChange(e.target.value)}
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
                  <label className="ui-label">Schedule Mode</label>
                  <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-700">
                    {(
                      [
                        { id: 'daily', label: 'Daily' },
                        { id: 'weekly', label: 'Weekly' },
                        { id: 'interval', label: 'Every' },
                        { id: 'once', label: 'Once' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setFormScheduleType(mode.id)}
                        className={`py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          formScheduleType === mode.id
                            ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Row 2: Target URL + compact quick-pick chips */}
              <div>
                <label className="ui-label">Target Website URL</label>
                <input
                  type="url"
                  required
                  placeholder={candidateUrls[0] || 'https://example.com/target-page'}
                  value={formTargetUrl}
                  onChange={(e) => setFormTargetUrl(e.target.value)}
                  className="ui-input"
                />
                {candidateUrls.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {candidateUrls.slice(0, 3).map((url) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => setFormTargetUrl(url)}
                        className={`text-[11px] font-mono px-2 py-0.5 rounded-md border transition-colors cursor-pointer truncate max-w-full ${
                          formTargetUrl === url
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-500/25 dark:border-indigo-400/50 dark:text-indigo-100'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-indigo-300 dark:bg-slate-950 dark:border-slate-700 dark:text-slate-200'
                        }`}
                        title={url}
                      >
                        {url}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-[11px] text-amber-700 dark:text-amber-300 mt-1 block">
                    No specific <code className="font-mono">@match</code> URL found — enter the exact URL to open.
                  </span>
                )}
              </div>

              {/* Row 3: Compact Mode-Specific Controls */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700/80 space-y-2.5">
                {formScheduleType === 'daily' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <ClockTimePicker
                        value={formTimeOfDay}
                        onChange={setFormTimeOfDay}
                        showQuickChips
                      />
                      {previewNextRun && (
                        <span className="text-xs text-indigo-700 dark:text-indigo-200 font-medium inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 flex-shrink-0" />
                          <span>Next: {new Date(previewNextRun).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {formScheduleType === 'weekly' && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <ClockTimePicker
                        value={formTimeOfDay}
                        onChange={setFormTimeOfDay}
                      />
                      <div className="grid grid-cols-7 gap-1 flex-1 min-w-[210px]">
                        {DAY_BUTTONS.map((day) => {
                          const selected = formDaysOfWeek.includes(day.id);
                          return (
                            <button
                              key={day.id}
                              type="button"
                              onClick={() => toggleDayOfWeek(day.id)}
                              title={day.label}
                              className={`py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                              }`}
                            >
                              {day.label.slice(0, 2)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {formScheduleType === 'interval' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 flex-1 min-w-[210px]">
                      {[15, 30, 60, 360, 1440].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setFormIntervalMinutes(mins)}
                          className={`flex-1 py-1.5 px-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                            formIntervalMinutes === mins
                              ? 'bg-indigo-600 text-white border-indigo-600 font-semibold'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-indigo-400'
                          }`}
                        >
                          {mins < 60 ? `${mins}m` : mins === 60 ? '1h' : mins === 360 ? '6h' : '24h'}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={10080}
                        value={formIntervalMinutes}
                        onChange={(e) => setFormIntervalMinutes(Number(e.target.value))}
                        className="ui-input font-mono !w-20"
                      />
                      <span className="text-xs text-slate-600 dark:text-slate-300">min</span>
                    </div>
                  </div>
                )}

                {formScheduleType === 'once' && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="date"
                        required
                        value={formRunAtLocal.split('T')[0] || ''}
                        onChange={(e) => {
                          const timePart = formRunAtLocal.split('T')[1] || '09:00';
                          setFormRunAtLocal(`${e.target.value}T${timePart}`);
                        }}
                        className="ui-input font-mono !w-40"
                      />
                      <ClockTimePicker
                        value={formRunAtLocal.split('T')[1]?.slice(0, 5) || '09:00'}
                        onChange={(hhmm) => {
                          const datePart =
                            formRunAtLocal.split('T')[0] ||
                            toDatetimeLocalValue(Date.now()).split('T')[0];
                          setFormRunAtLocal(`${datePart}T${hhmm}`);
                        }}
                      />
                    </div>
                    {previewNextRun && (
                      <span className="text-xs text-indigo-700 dark:text-indigo-200 font-medium inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>{new Date(previewNextRun).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Row 4: Compact side-by-side Tab Option Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950/60 cursor-pointer">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white block">Reuse open tab</span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-300 block truncate">Keep user tab open</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={formReuseExistingTab}
                    onChange={(e) => setFormReuseExistingTab(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded cursor-pointer flex-shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950/60 cursor-pointer">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white block">Auto-close new tab</span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-300 block truncate">Clean up after run</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={formAutoClose}
                    onChange={(e) => setFormAutoClose(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded cursor-pointer flex-shrink-0"
                  />
                </label>
              </div>

              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700/80 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="ui-btn-ghost"
                >
                  Cancel
                </button>
                <button type="submit" className="ui-btn-primary">
                  {editingId ? 'Save Changes' : 'Save Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
