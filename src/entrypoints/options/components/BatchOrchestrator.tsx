import React, { useState, useEffect, useRef } from 'react';
import { UserScript } from '../../../types/script';
import { storage } from '../../../utils/storage';
import { createTab, removeTab, runSafeScriptInTab } from '../../../utils/webext';
import {
  ListOrdered,
  Play,
  Pause,
  RotateCcw,
  Square,
  Upload,
  CheckCircle2,
  XCircle,
  Clock,
  ExternalLink,
  Settings2,
  Database,
  ArrowRight,
  Layers,
  Sparkles,
  AlertCircle,
} from 'lucide-react';

interface BatchItem {
  id: string;
  url: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  durationMs?: number;
  error?: string;
  recordsHarvested?: number;
}

interface BatchOrchestratorProps {
  scripts: UserScript[];
}

export function BatchOrchestrator({ scripts }: BatchOrchestratorProps) {
  const [urlInput, setUrlInput] = useState<string>(
    'https://news.ycombinator.com\nhttps://github.com/trending\nhttps://lobste.rs'
  );
  const [selectedScriptId, setSelectedScriptId] = useState<string>(scripts[0]?.id || '');
  const [concurrency, setConcurrency] = useState<number>(2);
  const [delayMs, setDelayMs] = useState<number>(1500);
  const [autoCloseTabs, setAutoCloseTabs] = useState<boolean>(true);
  const [queue, setQueue] = useState<BatchItem[]>([]);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const abortControllerRef = useRef<boolean>(false);
  const isPausedRef = useRef<boolean>(false);

  useEffect(() => {
    if (scripts.length > 0 && !selectedScriptId) {
      setSelectedScriptId(scripts[0].id);
    }
  }, [scripts]);

  // Load URLs into queue
  function handleInitializeQueue(): BatchItem[] {
    const urls = urlInput
      .split('\n')
      .map((u) => u.trim())
      .filter((u) => u.length > 0 && (u.startsWith('http://') || u.startsWith('https://')));

    if (urls.length === 0) {
      alert('Please enter at least one valid HTTP/HTTPS URL.');
      return [];
    }

    const items: BatchItem[] = urls.map((url, idx) => ({
      id: `item-${Date.now()}-${idx}`,
      url,
      status: 'pending',
    }));

    setQueue(items);
    setIsRunning(false);
    setIsPaused(false);
    isPausedRef.current = false;
    return items;
  }

  // Handle CSV file upload
  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const extractedUrls: string[] = [];

      for (const line of lines) {
        const matches = line.match(/https?:\/\/[^\s,"]+/g);
        if (matches) {
          extractedUrls.push(...matches);
        }
      }

      if (extractedUrls.length > 0) {
        setUrlInput(Array.from(new Set(extractedUrls)).join('\n'));
      } else {
        alert('No URLs found in the uploaded file.');
      }
    };
    reader.readAsText(file);
  }

  // Start / Resume batch pipeline
  async function handleStartBatch() {
    const activeQueue = queue.length > 0 ? queue : handleInitializeQueue();
    if (activeQueue.length === 0) return;

    setIsRunning(true);
    setIsPaused(false);
    isPausedRef.current = false;
    abortControllerRef.current = false;

    const pendingItems = activeQueue.filter((i) => i.status === 'pending' || i.status === 'failed');
    if (pendingItems.length === 0) {
      setIsRunning(false);
      return;
    }

    // Process with pool concurrency
    let cursor = 0;
    const executeWorker = async () => {
      while (cursor < activeQueue.length && !abortControllerRef.current) {
        if (isPausedRef.current) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }

        const currentIndex = cursor++;
        const item = activeQueue[currentIndex];
        if (!item || item.status === 'success') continue;

        // Mark running
        setQueue((prev) =>
          prev.map((q, idx) => (idx === currentIndex ? { ...q, status: 'running' } : q))
        );

        const startTime = Date.now();

        try {
          // Open tab and trigger script execution
          let openedTabId: number | null = null;

          if (typeof chrome !== 'undefined' && typeof chrome.tabs?.create === 'function') {
            const tab = await createTab({ url: item.url, active: false });
            openedTabId = tab?.id || null;

            // Wait for page load and delay
            await new Promise((resolve) => setTimeout(resolve, delayMs));

            // Execute script if tab is still alive
            if (openedTabId) {
              const scriptToRun = scripts.find((s) => s.id === selectedScriptId);
              if (scriptToRun) {
                const execRes = await runSafeScriptInTab(openedTabId, scriptToRun);
                if (!execRes.success) {
                  throw new Error(execRes.error || 'Safe script execution unsupported in this browser context');
                }
              }

              // Optional auto close
              if (autoCloseTabs) {
                await new Promise((r) => setTimeout(r, 1000));
                try {
                  await removeTab(openedTabId);
                } catch {}
              }
            }
          } else {
            // Emulated headless delay for testing/simulation
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }

          const durationMs = Date.now() - startTime;
          setQueue((prev) =>
            prev.map((q, idx) =>
              idx === currentIndex
                ? {
                    ...q,
                    status: 'success',
                    durationMs,
                  }
                : q
            )
          );
        } catch (err: any) {
          const durationMs = Date.now() - startTime;
          setQueue((prev) =>
            prev.map((q, idx) =>
              idx === currentIndex
                ? {
                    ...q,
                    status: 'failed',
                    durationMs,
                    error: err.message || 'Execution failed',
                  }
                : q
            )
          );
        }

        // Inter-task jitter delay
        const jitter = Math.floor(Math.random() * 500);
        await new Promise((r) => setTimeout(r, jitter));
      }
    };

    const workers = Array.from({ length: concurrency }, () => executeWorker());
    await Promise.all(workers);

    setIsRunning(false);
  }

  function handleStop() {
    abortControllerRef.current = true;
    setIsRunning(false);
    setIsPaused(false);
    isPausedRef.current = false;
  }

  function handleResetQueue() {
    handleStop();
    setQueue([]);
  }

  const completedCount = queue.filter((i) => i.status === 'success').length;
  const failedCount = queue.filter((i) => i.status === 'failed').length;
  const totalCount = queue.length;
  const progressPct = totalCount > 0 ? Math.round(((completedCount + failedCount) / totalCount) * 100) : 0;

  return (
    <div className="p-5 md:p-6 h-full overflow-y-auto space-y-5 bg-transparent text-slate-900 dark:text-slate-100 min-w-0 pb-16 max-w-6xl mx-auto">
      {/* Header */}
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Batch URL Pipeline</span>
          </h1>
          <p className="ui-view-subtitle">
            Execute userscripts across lists of target URLs with concurrency controls and automatic tab cleanup.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {!isRunning ? (
            <button
              type="button"
              onClick={handleStartBatch}
              disabled={queue.length === 0 && !urlInput.trim()}
              className="ui-btn-primary"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{queue.length > 0 ? 'Resume / Start Batch' : 'Load & Run Batch'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  const next = !isPausedRef.current;
                  isPausedRef.current = next;
                  setIsPaused(next);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-medium transition-colors shadow-xs cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>{isPaused ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-medium transition-colors shadow-xs cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            </>
          )}

          {queue.length > 0 && (
            <button
              type="button"
              onClick={handleResetQueue}
              className="ui-btn-secondary !px-2"
              title="Reset Queue"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar (if queue initialized) */}
      {queue.length > 0 && (
        <div className="ui-card p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-slate-900 dark:text-slate-100 flex items-center gap-2 tabular-nums">
              <span className={`w-2 h-2 rounded-full ${isRunning ? 'bg-indigo-500 animate-ping' : 'bg-slate-400 dark:bg-slate-500'}`} />
              Pipeline Progress: {completedCount} / {totalCount} completed ({progressPct}%)
            </span>
            <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">{completedCount} success</span>
              <span className="text-rose-600 dark:text-rose-400 font-medium">{failedCount} failed</span>
              <span className="text-slate-500 dark:text-slate-400">{totalCount - completedCount - failedCount} remaining</span>
            </div>
          </div>
          <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Configuration & Input Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left Column: Target URLs Input */}
        <div className="lg:col-span-2 ui-card p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="ui-section-label flex items-center gap-1.5">
                <ListOrdered className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Target URLs (One per line)</span>
              </label>
              <label className="cursor-pointer text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
                <Upload className="w-3.5 h-3.5" />
                <span>Import CSV / TXT</span>
                <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
            <textarea
              rows={8}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              disabled={isRunning}
              placeholder="https://example.com/item/1&#10;https://example.com/item/2"
              className="ui-input font-mono"
            />
          </div>

          <div className="mt-3 flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium tabular-nums">
              {urlInput.split('\n').filter((l) => l.trim().length > 0).length} target URLs configured
            </span>
            <button
              type="button"
              onClick={handleInitializeQueue}
              disabled={isRunning}
              className="ui-btn-secondary"
            >
              Parse into Queue
            </button>
          </div>
        </div>

        {/* Right Column: Execution Settings */}
        <div className="ui-card p-4 space-y-4">
          <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <Settings2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="ui-section-label">Pipeline Settings</h2>
          </div>

          {/* Script Selection */}
          <div>
            <label className="ui-label">Script to Run</label>
            <select
              value={selectedScriptId}
              onChange={(e) => setSelectedScriptId(e.target.value)}
              disabled={isRunning}
              className="ui-select w-full"
            >
              {scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (v{s.version || '1.0'})
                </option>
              ))}
            </select>
          </div>

          {/* Concurrency Slider */}
          <div>
            <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              <span>Parallel Tabs</span>
              <span className="font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">{concurrency} tabs</span>
            </div>
            <input
              type="range"
              min={1}
              max={5}
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              disabled={isRunning}
              className="w-full accent-indigo-600 bg-slate-200 dark:bg-slate-800 h-1.5 rounded-lg appearance-none cursor-pointer"
            />
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Keep low (1–2) to avoid browser throttling.</span>
          </div>

          {/* Delay Settings */}
          <div>
            <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              <span>Inter-Tab Delay</span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">{delayMs} ms</span>
            </div>
            <input
              type="range"
              min={500}
              max={5000}
              step={250}
              value={delayMs}
              onChange={(e) => setDelayMs(Number(e.target.value))}
              disabled={isRunning}
              className="w-full accent-emerald-600 bg-slate-200 dark:bg-slate-800 h-1.5 rounded-lg appearance-none cursor-pointer"
            />
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Adds natural randomized jitter (0–500ms).</span>
          </div>

          {/* Auto Close Tabs Toggle */}
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">Auto-close tabs when done</span>
            <input
              type="checkbox"
              checked={autoCloseTabs}
              onChange={(e) => setAutoCloseTabs(e.target.checked)}
              disabled={isRunning}
              className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Queue Execution Status Table */}
      {queue.length > 0 && (
        <div className="ui-card overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/50">
            <h3 className="ui-section-label flex items-center gap-2">
              <Database className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>Execution Queue ({queue.length} items)</span>
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium tabular-nums">
              {completedCount} Success · {failedCount} Failed
            </span>
          </div>

          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs text-slate-800 dark:text-slate-200">
              <thead className="bg-slate-50 dark:bg-slate-950 sticky top-0 border-b border-slate-200 dark:border-slate-800 font-semibold text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3 w-12 text-center">#</th>
                  <th className="py-2.5 px-3">Target URL</th>
                  <th className="py-2.5 px-3 w-28 text-center">Status</th>
                  <th className="py-2.5 px-3 w-24 text-center">Duration</th>
                  <th className="py-2.5 px-3 w-32 text-center">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {queue.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors">
                    <td className="py-2 px-3 text-center text-slate-500 dark:text-slate-400 font-mono tabular-nums">{idx + 1}</td>
                    <td className="py-2 px-3 text-slate-900 dark:text-slate-100 truncate max-w-md font-medium">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline flex items-center gap-1.5"
                      >
                        <span className="truncate">{item.url}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                    </td>
                    <td className="py-2 px-3 text-center">
                      {item.status === 'pending' && (
                        <span className="ui-badge-neutral">Pending</span>
                      )}
                      {item.status === 'running' && (
                        <span className="ui-badge-indigo animate-pulse">Running</span>
                      )}
                      {item.status === 'success' && (
                        <span className="ui-badge-emerald">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Done</span>
                        </span>
                      )}
                      {item.status === 'failed' && (
                        <span className="ui-badge-rose" title={item.error}>
                          <XCircle className="w-3 h-3" />
                          <span>Failed</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {item.durationMs ? `${(item.durationMs / 1000).toFixed(1)}s` : '—'}
                    </td>
                    <td className="py-2 px-3 text-center text-indigo-600 dark:text-indigo-300 font-medium">
                      {item.recordsHarvested !== undefined ? `${item.recordsHarvested} items` : item.status === 'success' ? 'Executed' : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
