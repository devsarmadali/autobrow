import React, { useEffect, useMemo, useRef, useState } from 'react';
import { UserScript } from '../../../types/script';
import { isStarterTemplateScript } from '../../../utils/storage';
import {
  isBuiltinPortalScript,
  isBuiltinPortalScriptUnmodified,
} from '../../../utils/builtin-portal-scripts';
import { UserScriptsSyncStatus } from '../../../utils/userscript-registration';
import {
  Search,
  Plus,
  Upload,
  Download,
  Copy,
  Trash2,
  Edit3,
  Code,
  FileSpreadsheet,
  Sparkles,
  Repeat,
  ChevronRight,
  ChevronDown,
  Settings,
  AlertTriangle,
  RefreshCw,
  FileArchive,
  X,
} from 'lucide-react';

interface ScriptListProps {
  scripts: UserScript[];
  enableStarterScripts?: boolean;
  userScriptsStatus?: UserScriptsSyncStatus | null;
  importNotice?: { type: 'success' | 'error'; message: string } | null;
  onDismissImportNotice?: () => void;
  onRetrySyncUserScripts?: () => void;
  onEditScript: (script: UserScript) => void;
  onNewScript: () => void;
  onToggleScript: (script: UserScript) => void;
  onToggleScriptsBulk?: (ids: string[], enabled: boolean) => Promise<void> | void;
  onDeleteScript: (id: string) => void;
  onDeleteScriptsBulk?: (ids: string[]) => Promise<boolean> | boolean | Promise<void> | void;
  onDuplicateScript: (script: UserScript) => void;
  onRemixScript?: (script: UserScript) => void;
  onOpenSettings?: () => void;
  onExportScript: (script: UserScript) => void;
  onExportAllJson?: (scriptsToExport: UserScript[]) => void;
  onExportAllZip?: (scriptsToExport: UserScript[]) => void;
  onImportFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

type StatusFilter = 'all' | 'active' | 'off';

function isExcelScript(script: UserScript): boolean {
  const lower = (script.name || '').toLowerCase();
  return (
    script.id === 'script-chatgpt-excel-batch' ||
    lower.includes('excel') ||
    lower.includes('knowsights') ||
    Boolean(script.code?.includes('autobrow-excel-hud'))
  );
}

function getScriptKind(script: UserScript): 'HUD' | 'CV' | null {
  if (isExcelScript(script)) return 'HUD';
  const lower = (script.name || '').toLowerCase();
  if (script.id === 'script-cv-autofill' || lower.includes('cv') || lower.includes('autofill')) {
    return 'CV';
  }
  return null;
}

function formatMatchPreview(script: Pick<UserScript, 'matches' | 'includes'>): string {
  const combined = [...(script.matches || []), ...(script.includes || [])].filter(Boolean);
  if (combined.length === 0) return 'No match rules';
  const preview = combined.slice(0, 2).join(', ');
  return combined.length > 2 ? `${preview} +${combined.length - 2}` : preview;
}

export const ScriptList: React.FC<ScriptListProps> = ({
  scripts,
  enableStarterScripts = false,
  userScriptsStatus,
  importNotice,
  onDismissImportNotice,
  onRetrySyncUserScripts,
  onEditScript,
  onNewScript,
  onToggleScript,
  onToggleScriptsBulk,
  onDeleteScript,
  onDeleteScriptsBulk,
  onDuplicateScript,
  onRemixScript,
  onOpenSettings,
  onExportScript,
  onExportAllJson,
  onExportAllZip,
  onImportFile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showDisabledStarters, setShowDisabledStarters] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const visiblePool = useMemo(
    () =>
      enableStarterScripts
        ? scripts
        : scripts.filter((s) => !isStarterTemplateScript(s)),
    [scripts, enableStarterScripts]
  );

  const hiddenStarterScripts = useMemo(
    () =>
      enableStarterScripts
        ? []
        : scripts.filter((s) => isStarterTemplateScript(s)),
    [scripts, enableStarterScripts]
  );

  const activeCount = useMemo(
    () => visiblePool.filter((s) => s.enabled).length,
    [visiblePool]
  );

  useEffect(() => {
    const validIds = new Set(visiblePool.map((s) => s.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [visiblePool]);

  const filteredScripts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visiblePool.filter((s) => {
      if (statusFilter === 'active' && !s.enabled) return false;
      if (statusFilter === 'off' && s.enabled) return false;

      if (!query) return true;
      return (
        s.name.toLowerCase().includes(query) ||
        (s.description || '').toLowerCase().includes(query) ||
        s.matches.some((m) => m.toLowerCase().includes(query)) ||
        (s.includes || []).some((m) => m.toLowerCase().includes(query))
      );
    });
  }, [visiblePool, searchQuery, statusFilter]);

  const selectedVisibleCount = useMemo(
    () => filteredScripts.filter((s) => selectedIds.has(s.id)).length,
    [filteredScripts, selectedIds]
  );

  const allFilteredSelected =
    filteredScripts.length > 0 && selectedVisibleCount === filteredScripts.length;
  const someFilteredSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < filteredScripts.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const selectedScripts = useMemo(
    () => visiblePool.filter((s) => selectedIds.has(s.id)),
    [visiblePool, selectedIds]
  );

  const selectedIdList = useMemo(() => Array.from(selectedIds), [selectedIds]);

  const handleToggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const s of filteredScripts) next.delete(s.id);
      } else {
        for (const s of filteredScripts) next.add(s.id);
      }
      return next;
    });
  };

  const handleToggleRowSelection = (scriptId: string, shiftKey: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedId) {
        const startIdx = filteredScripts.findIndex((s) => s.id === lastSelectedId);
        const endIdx = filteredScripts.findIndex((s) => s.id === scriptId);
        if (startIdx >= 0 && endIdx >= 0) {
          const [lo, hi] = startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const shouldSelect = !prev.has(scriptId);
          for (let i = lo; i <= hi; i++) {
            if (shouldSelect) next.add(filteredScripts[i].id);
            else next.delete(filteredScripts[i].id);
          }
          return next;
        }
      }
      if (next.has(scriptId)) next.delete(scriptId);
      else next.add(scriptId);
      return next;
    });
    setLastSelectedId(scriptId);
  };

  const handleBulkDeleteClick = async () => {
    if (selectedIdList.length === 0) return;
    if (onDeleteScriptsBulk) {
      const deleted = await onDeleteScriptsBulk(selectedIdList);
      if (deleted !== false) {
        setSelectedIds(new Set());
        setLastSelectedId(null);
      }
    } else if (
      confirm(`Are you sure you want to delete ${selectedIdList.length} selected scripts?`)
    ) {
      for (const id of selectedIdList) {
        onDeleteScript(id);
      }
      setSelectedIds(new Set());
      setLastSelectedId(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-transparent text-slate-900 dark:text-slate-100 min-w-0 max-w-5xl mx-auto">
      {/* Compact Standardized Header & Controls */}
      <div className="flex flex-col gap-3 pb-4 border-b border-slate-200 dark:border-slate-800 flex-shrink-0 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h1 className="ui-view-title">Scripts</h1>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {activeCount} active · {visiblePool.length} total
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Compact Status Segmented Control */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'off', label: 'Off' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-52 sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-400" />
              <input
                type="text"
                placeholder="Search scripts or @match…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ui-input !pl-8 !py-1.5"
              />
            </div>

            <label
              className="ui-btn-secondary"
              title="Bulk import one or more .user.js, .json, or .zip script bundles"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Import</span>
              <input
                type="file"
                multiple
                accept=".js,.user.js,.json,.zip"
                onChange={onImportFile}
                className="hidden"
              />
            </label>

            {visiblePool.length > 0 && onExportAllJson && (
              <button
                type="button"
                onClick={() => onExportAllJson(visiblePool)}
                title="Bulk export all scripts as JSON"
                className="ui-btn-secondary"
              >
                <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>JSON</span>
              </button>
            )}

            {visiblePool.length > 0 && onExportAllZip && (
              <button
                type="button"
                onClick={() => onExportAllZip(visiblePool)}
                title="Bulk export all scripts as a ZIP archive of .user.js files + JSON"
                className="ui-btn-secondary"
              >
                <FileArchive className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>ZIP</span>
              </button>
            )}

            <button type="button" onClick={onNewScript} className="ui-btn-primary">
              <Plus className="w-3.5 h-3.5" />
              <span>New Script</span>
            </button>
          </div>
        </div>
      </div>

      {/* Inline Status / Sync Warnings */}
      {importNotice && (
        <div
          className={`mt-3 px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            importNotice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{importNotice.message}</span>
          {onDismissImportNotice && (
            <button
              type="button"
              onClick={onDismissImportNotice}
              className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {userScriptsStatus && (!userScriptsStatus.available || userScriptsStatus.failedScripts.length > 0) && (
        <div className="mt-3 px-3.5 py-2.5 rounded-xl border bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              {!userScriptsStatus.available ? (
                <>
                  <div className="font-semibold">
                    Chrome User Scripts runtime is disabled — scripts cannot execute on sites yet.
                  </div>
                  <div className="text-[11px] opacity-90">
                    Open <strong>chrome://extensions</strong> → click <strong>Details</strong> on Autobrow → turn ON <strong>Allow User Scripts</strong> (and/or Developer Mode), then click Re-sync.
                  </div>
                </>
              ) : (
                <>
                  <div className="font-semibold">
                    {userScriptsStatus.failedScripts.length} userscript(s) failed to register with Chrome:
                  </div>
                  <div className="text-[11px] font-mono break-all opacity-90">
                    {userScriptsStatus.failedScripts.map((f) => `${f.name}: ${f.error}`).join(' | ')}
                  </div>
                </>
              )}
            </div>
          </div>
          {onRetrySyncUserScripts && (
            <button
              type="button"
              onClick={onRetrySyncUserScripts}
              className="ui-btn-secondary !py-1 !px-2.5 flex-shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Re-sync</span>
            </button>
          )}
        </div>
      )}

      {/* Hairline-Separated Sleek Script Rows */}
      <div className="flex-1 overflow-y-auto min-h-0 py-4 pr-0.5">
          {filteredScripts.length === 0 ? (
            <div className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs space-y-2 border border-dashed border-slate-300 dark:border-slate-800 rounded-xl p-8 bg-white dark:bg-slate-900/50">
              <Code className="w-7 h-7 text-slate-400 dark:text-slate-500 mx-auto" />
              <p className="font-semibold text-slate-800 dark:text-slate-200 text-sm">
                {visiblePool.length === 0 ? 'No custom scripts yet' : 'No matching scripts'}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                {visiblePool.length === 0
                  ? 'Built-in template scripts are disabled by default. Create a new script, import a .user.js file, or remix a starter below.'
                  : 'Adjust your filters, create a new script, or import a .user.js file.'}
              </p>
            </div>
          ) : (
          <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {/* Multi-select & Bulk Actions Bar */}
            <div
              className={`px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-100 dark:border-slate-800 ${
                selectedIdList.length > 0
                  ? 'bg-indigo-50/80 dark:bg-indigo-500/10'
                  : 'bg-slate-50/70 dark:bg-slate-900/50'
              }`}
            >
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-slate-700 dark:text-slate-200 font-medium">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={handleToggleSelectAll}
                  aria-label="Select all visible scripts"
                  className="w-3.5 h-3.5 rounded accent-indigo-600 cursor-pointer"
                />
                <span>
                  {selectedIdList.length > 0
                    ? `${selectedIdList.length} selected`
                    : `Select scripts (${filteredScripts.length})`}
                </span>
              </label>

              {selectedIdList.length > 0 ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {onToggleScriptsBulk && (
                    <>
                      <button
                        type="button"
                        onClick={() => onToggleScriptsBulk(selectedIdList, true)}
                        className="ui-btn-secondary !py-1 !px-2 text-[11px]"
                      >
                        Enable
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleScriptsBulk(selectedIdList, false)}
                        className="ui-btn-secondary !py-1 !px-2 text-[11px]"
                      >
                        Disable
                      </button>
                    </>
                  )}
                  {onExportAllZip && selectedScripts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onExportAllZip(selectedScripts)}
                      className="ui-btn-secondary !py-1 !px-2 text-[11px]"
                    >
                      <FileArchive className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                      <span>Export ZIP</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleBulkDeleteClick}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete ({selectedIdList.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds(new Set());
                      setLastSelectedId(null);
                    }}
                    className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Tip: Shift+Click checkboxes to select a range
                </span>
              )}
            </div>

            {filteredScripts.map((script) => {
              const kind = getScriptKind(script);
              const isBuiltin = isBuiltinPortalScript(script);
              const isBuiltinClean = isBuiltin && isBuiltinPortalScriptUnmodified(script);
              const isSelected = selectedIds.has(script.id);
              const RowIcon = kind === 'HUD' ? FileSpreadsheet : kind === 'CV' ? Sparkles : Code;

              return (
                <div
                  key={script.id}
                  className={`group px-4 py-3 flex items-center justify-between gap-4 transition-colors ${
                    isSelected
                      ? 'bg-indigo-50/55 dark:bg-indigo-500/10'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-850'
                  } ${!script.enabled ? 'opacity-70 hover:opacity-100' : ''}`}
                >
                  {/* Left & Center Info */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleRowSelection(script.id, e.shiftKey);
                      }}
                      aria-label={`Select ${script.name}`}
                      className="w-3.5 h-3.5 rounded accent-indigo-600 flex-shrink-0 cursor-pointer"
                    />
                    <span
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        script.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                      title={script.enabled ? 'Active' : 'Disabled'}
                    />

                    <RowIcon className="w-4 h-4 text-slate-500 dark:text-slate-400 flex-shrink-0" />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => onEditScript(script)}
                          className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 truncate text-left transition-colors cursor-pointer"
                        >
                          {script.name}
                        </button>

                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex-shrink-0">
                          v{script.version}
                        </span>

                        {isBuiltin && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex-shrink-0 ${
                              isBuiltinClean
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25'
                            }`}
                            title={
                              isBuiltinClean
                                ? 'Pre-loaded cross-browser module (runs natively in Chrome & Firefox MAIN world)'
                                : 'Built-in script edited locally (runs via Chrome User Scripts)'
                            }
                          >
                            {isBuiltinClean ? 'Built-in' : 'Built-in (Edited)'}
                          </span>
                        )}

                        {kind === 'HUD' && (
                          <span className="ui-badge-indigo font-mono flex-shrink-0">
                            HUD
                          </span>
                        )}

                        {script.runAt && script.runAt !== 'document-idle' && (
                          <span className="ui-badge-neutral font-mono flex-shrink-0">
                            {script.runAt}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                        <span
                          className="font-mono text-[11px] text-indigo-600 dark:text-indigo-300 flex-shrink-0 max-w-[260px] truncate"
                          title={[...script.matches, ...(script.includes || [])].join(', ')}
                        >
                          {formatMatchPreview(script)}
                        </span>
                        {script.description && (
                          <>
                            <span className="text-slate-300 dark:text-slate-700 flex-shrink-0">·</span>
                            <span className="truncate">{script.description}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Actions & Toggle */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => onEditScript(script)}
                        title="Edit Script"
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onDuplicateScript(script)}
                        title="Duplicate Script"
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onExportScript(script)}
                        title="Export as .user.js"
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteScript(script.id)}
                        title="Delete Script"
                        className="p-1.5 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-md transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="h-4 w-[1px] bg-slate-200 dark:bg-slate-800 mx-0.5" />

                    <button
                      type="button"
                      onClick={() => onToggleScript(script)}
                      aria-label={`Toggle ${script.name}`}
                      title={script.enabled ? 'Click to disable' : 'Click to enable'}
                      className={`relative inline-flex h-4 w-8 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out focus:outline-none ${
                        script.enabled
                          ? 'bg-indigo-600 dark:bg-indigo-500'
                          : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs ring-0 transition duration-150 ease-in-out ${
                          script.enabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Disabled Built-in Starter Templates Drawer (Inactive unless remixed or enabled in Settings) */}
        {hiddenStarterScripts.length > 0 && (
          <div className="mt-5 space-y-2">
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setShowDisabledStarters((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                {showDisabledStarters ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Built-in Starter Templates ({hiddenStarterScripts.length} disabled)</span>
              </button>

              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  <Settings className="w-3 h-3" />
                  <span>Manage in Settings</span>
                </button>
              )}
            </div>

            {showDisabledStarters && (
              <div className="ui-subcard divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                {hiddenStarterScripts.map((starter) => (
                  <div
                    key={starter.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 opacity-85 hover:opacity-100 transition-opacity"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                          {starter.name}
                        </span>
                        <span className="ui-badge-neutral font-mono !py-0">Disabled Template</span>
                      </div>
                      {starter.description && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {starter.description}
                        </div>
                      )}
                    </div>
                    {onRemixScript && (
                      <button
                        type="button"
                        onClick={() => onRemixScript(starter)}
                        className="ui-btn-secondary !py-1 !px-2.5 flex-shrink-0"
                        title="Create your own editable copy of this template (starts disabled)"
                      >
                        <Repeat className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        <span>Remix</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
