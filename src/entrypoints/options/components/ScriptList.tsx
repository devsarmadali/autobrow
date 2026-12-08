import React, { useMemo, useState } from 'react';
import { UserScript } from '../../../types/script';
import { isStarterTemplateScript } from '../../../utils/storage';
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
} from 'lucide-react';

interface ScriptListProps {
  scripts: UserScript[];
  enableStarterScripts?: boolean;
  onEditScript: (script: UserScript) => void;
  onNewScript: () => void;
  onToggleScript: (script: UserScript) => void;
  onDeleteScript: (id: string) => void;
  onDuplicateScript: (script: UserScript) => void;
  onRemixScript?: (script: UserScript) => void;
  onOpenSettings?: () => void;
  onExportScript: (script: UserScript) => void;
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

function formatMatchPreview(matches: string[]): string {
  if (!matches || matches.length === 0) return 'No match rules';
  const preview = matches.slice(0, 2).join(', ');
  return matches.length > 2 ? `${preview} +${matches.length - 2}` : preview;
}

export const ScriptList: React.FC<ScriptListProps> = ({
  scripts,
  enableStarterScripts = false,
  onEditScript,
  onNewScript,
  onToggleScript,
  onDeleteScript,
  onDuplicateScript,
  onRemixScript,
  onOpenSettings,
  onExportScript,
  onImportFile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showDisabledStarters, setShowDisabledStarters] = useState(false);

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

  const allTags = useMemo(
    () => Array.from(new Set(visiblePool.flatMap((s) => s.tags || []).filter(Boolean))),
    [visiblePool]
  );

  const filteredScripts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visiblePool.filter((s) => {
      if (statusFilter === 'active' && !s.enabled) return false;
      if (statusFilter === 'off' && s.enabled) return false;

      if (selectedTag !== 'all' && !(s.tags && s.tags.includes(selectedTag))) {
        return false;
      }

      if (!query) return true;
      return (
        s.name.toLowerCase().includes(query) ||
        (s.description || '').toLowerCase().includes(query) ||
        s.matches.some((m) => m.toLowerCase().includes(query))
      );
    });
  }, [visiblePool, searchQuery, selectedTag, statusFilter]);

  return (
    <div className="flex flex-col h-full bg-transparent text-slate-900 dark:text-slate-100 min-w-0 max-w-5xl mx-auto">
      {/* Compact Standardized Header & Controls */}
      <div className="flex flex-col gap-3 pb-4 border-b border-slate-200 dark:border-slate-800 flex-shrink-0 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h1 className="ui-view-title">Scripts</h1>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {activeCount} active · {visiblePool.length} custom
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

            <label className="ui-btn-secondary">
              <Upload className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Import</span>
              <input
                type="file"
                accept=".js,.user.js,.json"
                onChange={onImportFile}
                className="hidden"
              />
            </label>

            <button type="button" onClick={onNewScript} className="ui-btn-primary">
              <Plus className="w-3.5 h-3.5" />
              <span>New Script</span>
            </button>
          </div>
        </div>

        {/* Slim Tag Filter Strip */}
        {allTags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto text-[11px] pb-0.5 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedTag('all')}
              className={`px-2.5 py-0.5 rounded-full font-medium transition-colors flex-shrink-0 cursor-pointer ${
                selectedTag === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
              }`}
            >
              All tags
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(tag === selectedTag ? 'all' : tag)}
                className={`px-2.5 py-0.5 rounded-full font-medium transition-colors flex-shrink-0 whitespace-nowrap cursor-pointer ${
                  selectedTag === tag
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>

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
            {filteredScripts.map((script) => {
              const kind = getScriptKind(script);
              const RowIcon = kind === 'HUD' ? FileSpreadsheet : kind === 'CV' ? Sparkles : Code;

              return (
                <div
                  key={script.id}
                  className={`group px-4 py-3 flex items-center justify-between gap-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850 ${
                    !script.enabled ? 'opacity-70 hover:opacity-100' : ''
                  }`}
                >
                  {/* Left & Center Info */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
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
                          title={script.matches.join(', ')}
                        >
                          {formatMatchPreview(script.matches)}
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
