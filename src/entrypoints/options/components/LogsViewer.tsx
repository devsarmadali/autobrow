import React, { useState, useEffect } from 'react';
import { ScriptLog } from '../../../types/script';
import { storage } from '../../../utils/storage';
import { Terminal, Trash2, RefreshCw, AlertCircle, Info, AlertTriangle } from 'lucide-react';

export const LogsViewer: React.FC = () => {
  const [logs, setLogs] = useState<ScriptLog[]>([]);
  const [filter, setFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');

  const loadLogs = async () => {
    const list = await storage.getLogs();
    setLogs(list);
  };

  useEffect(() => {
    loadLogs();
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
      const handleStorageChange = (
        changes: Record<string, chrome.storage.StorageChange>,
        areaName: string
      ) => {
        if (areaName === 'local' && changes.autobrow_logs) {
          setLogs(Array.isArray(changes.autobrow_logs.newValue) ? changes.autobrow_logs.newValue : []);
        }
      };
      chrome.storage.onChanged.addListener(handleStorageChange);
      return () => chrome.storage.onChanged.removeListener(handleStorageChange);
    }
    const interval = setInterval(loadLogs, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleClear = async () => {
    await storage.clearLogs();
    setLogs([]);
  };

  const filteredLogs = logs.filter((l) => filter === 'all' || l.level === filter);

  return (
    <div className="flex flex-col h-full bg-transparent text-slate-900 dark:text-slate-100 min-w-0 max-w-5xl mx-auto">
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <Terminal className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Console Logs</span>
          </h1>
          <p className="ui-view-subtitle">
            Real-time outputs from <code className="text-indigo-600 dark:text-indigo-300">GM_log()</code> and script execution lifecycles.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={loadLogs}
            className="ui-btn-secondary !px-2"
            title="Refresh logs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="ui-btn-secondary"
          >
            <Trash2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Clear Logs</span>
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="py-3 border-b border-slate-200 dark:border-slate-800 flex-shrink-0">
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs gap-0.5">
          {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setFilter(lvl)}
              className={`px-2.5 py-1 rounded-md capitalize font-medium tabular-nums transition-colors cursor-pointer ${
                filter === lvl
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {lvl} ({logs.filter((l) => lvl === 'all' || l.level === lvl).length})
            </button>
          ))}
        </div>
      </div>

      {/* Logs Window */}
      <div className="flex-1 overflow-y-auto min-h-0 py-3 font-mono text-xs">
        {filteredLogs.length === 0 ? (
          <div className="py-16 text-center text-slate-500 dark:text-slate-400 font-sans font-medium">
            No logs recorded yet. Scripts will stream execution status here.
          </div>
        ) : (
          <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {filteredLogs.map((log) => {
              const timeStr = new Date(log.timestamp).toLocaleTimeString();
              return (
                <div
                  key={log.id}
                  className="px-4 py-2.5 flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors"
                >
                  <div className="flex-shrink-0 mt-0.5">
                    {log.level === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    ) : log.level === 'warn' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{timeStr}</span>
                      <span className="ui-badge-indigo font-sans">
                        {log.scriptName}
                      </span>
                      {log.url && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xs">
                          {log.url}
                        </span>
                      )}
                    </div>
                    <div
                      className={`break-words ${
                        log.level === 'error'
                          ? 'text-rose-700 dark:text-rose-300 font-medium'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {log.message}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
