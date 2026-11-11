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
    const interval = setInterval(loadLogs, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleClear = async () => {
    await storage.clearLogs();
    setLogs([]);
  };

  const filteredLogs = logs.filter((l) => filter === 'all' || l.level === filter);

  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Terminal className="w-5 h-5 text-indigo-400" />
            Execution Console & Logs
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Real-time outputs from <code className="text-indigo-300">GM_log()</code> and script execution lifecycles.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadLogs}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
            title="Refresh logs"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={handleClear}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium transition-colors border border-slate-700"
          >
            <Trash2 className="w-3.5 h-3.5 text-slate-400" /> Clear Logs
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 py-3 border-b border-slate-800 text-xs">
        {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
          <button
            key={lvl}
            onClick={() => setFilter(lvl)}
            className={`px-2.5 py-1 rounded-md capitalize font-medium transition-colors ${
              filter === lvl
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            {lvl} ({logs.filter((l) => lvl === 'all' || l.level === lvl).length})
          </button>
        ))}
      </div>

      {/* Logs Window */}
      <div className="flex-1 overflow-y-auto py-3 space-y-2 font-mono text-xs">
        {filteredLogs.length === 0 ? (
          <div className="py-16 text-center text-slate-500">
            No logs recorded yet. Scripts will stream execution status here.
          </div>
        ) : (
          filteredLogs.map((log) => {
            const timeStr = new Date(log.timestamp).toLocaleTimeString();
            return (
              <div
                key={log.id}
                className="p-2.5 bg-slate-950/60 rounded-lg border border-slate-800/80 flex items-start gap-3"
              >
                <div className="flex-shrink-0 mt-0.5">
                  {log.level === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-rose-400" />
                  ) : log.level === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Info className="w-4 h-4 text-indigo-400" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-[11px] text-slate-500">{timeStr}</span>
                    <span className="text-[11px] font-semibold text-indigo-300 bg-indigo-950/80 px-1.5 py-0.5 rounded border border-indigo-800/40">
                      {log.scriptName}
                    </span>
                    {log.url && (
                      <span className="text-[10px] text-slate-500 truncate max-w-xs">
                        {log.url}
                      </span>
                    )}
                  </div>
                  <div className={`break-words ${log.level === 'error' ? 'text-rose-300' : 'text-slate-200'}`}>
                    {log.message}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
