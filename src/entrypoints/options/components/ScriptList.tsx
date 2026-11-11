import React, { useState } from 'react';
import { UserScript } from '../../../types/script';
import { Search, Plus, Upload, Download, Copy, Trash2, Edit3, Globe, Code, Clock, CheckCircle2, XCircle } from 'lucide-react';

interface ScriptListProps {
  scripts: UserScript[];
  onEditScript: (script: UserScript) => void;
  onNewScript: () => void;
  onToggleScript: (script: UserScript) => void;
  onDeleteScript: (id: string) => void;
  onDuplicateScript: (script: UserScript) => void;
  onExportScript: (script: UserScript) => void;
  onImportFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export const ScriptList: React.FC<ScriptListProps> = ({
  scripts,
  onEditScript,
  onNewScript,
  onToggleScript,
  onDeleteScript,
  onDuplicateScript,
  onExportScript,
  onImportFile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('all');

  // Extract all unique tags
  const allTags = Array.from(
    new Set(scripts.flatMap((s) => s.tags || []).filter(Boolean))
  );

  const filteredScripts = scripts.filter((s) => {
    const matchesSearch =
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (s.description || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.matches.some((m) => m.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesTag =
      selectedTag === 'all' || (s.tags && s.tags.includes(selectedTag));

    return matchesSearch && matchesTag;
  });

  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      {/* Top Action Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="relative w-64 md:w-80">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search scripts, @match rules, tags..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500 transition-colors"
            />
          </div>

          {allTags.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto text-xs py-1">
              <button
                onClick={() => setSelectedTag('all')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                  selectedTag === 'all'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                All ({scripts.length})
              </button>
              {allTags.map((tag) => (
                <button
                  key={tag}
                  onClick={() => setSelectedTag(tag)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                    selectedTag === tag
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Hidden File Input for Import */}
          <label className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium cursor-pointer border border-slate-700 transition-colors">
            <Upload className="w-3.5 h-3.5 text-slate-400" />
            <span>Import</span>
            <input
              type="file"
              accept=".js,.user.js,.json"
              onChange={onImportFile}
              className="hidden"
            />
          </label>

          <button
            onClick={onNewScript}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors shadow-indigo-600/20"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Script</span>
          </button>
        </div>
      </div>

      {/* Scripts Grid / List */}
      <div className="flex-1 overflow-y-auto py-4 space-y-3">
        {filteredScripts.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs space-y-2 border border-dashed border-slate-800 rounded-xl p-8 bg-slate-950/20">
            <Code className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="font-medium text-slate-300 text-sm">No scripts found matching your criteria</p>
            <p className="text-slate-500">Create a new script or import a .user.js file to get started.</p>
          </div>
        ) : (
          filteredScripts.map((script) => (
            <div
              key={script.id}
              className={`p-4 rounded-xl border transition-all ${
                script.enabled
                  ? 'bg-slate-800/60 border-slate-700/60 hover:border-indigo-500/40'
                  : 'bg-slate-900/60 border-slate-800/60 opacity-60 hover:opacity-90'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-semibold text-white tracking-tight hover:text-indigo-300 cursor-pointer" onClick={() => onEditScript(script)}>
                      {script.name}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-300">
                      v{script.version}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-950/70 border border-indigo-800/40 text-indigo-300">
                      {script.runAt}
                    </span>
                    {script.tags?.map((t) => (
                      <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-medium">
                        #{t}
                      </span>
                    ))}
                  </div>

                  {script.description && (
                    <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                      {script.description}
                    </p>
                  )}

                  {/* Matching rules preview */}
                  <div className="flex items-center gap-2 mt-2.5 text-[11px] text-slate-400 flex-wrap">
                    <div className="flex items-center gap-1 text-slate-500">
                      <Globe className="w-3.5 h-3.5" />
                      <span>Matches:</span>
                    </div>
                    {script.matches.slice(0, 3).map((match, idx) => (
                      <span key={idx} className="font-mono text-[10px] bg-slate-950/60 px-1.5 py-0.5 rounded text-indigo-300 border border-slate-800">
                        {match}
                      </span>
                    ))}
                    {script.matches.length > 3 && (
                      <span className="text-[10px] text-slate-500 font-mono">
                        +{script.matches.length - 3} more
                      </span>
                    )}
                  </div>
                </div>

                {/* Right controls */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  {/* Enable/Disable Toggle */}
                  <button
                    onClick={() => onToggleScript(script)}
                    title={script.enabled ? 'Click to disable' : 'Click to enable'}
                    className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      script.enabled ? 'bg-indigo-600' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        script.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>

                  <div className="h-4 w-[1px] bg-slate-700/50 mx-1" />

                  {/* Action Buttons */}
                  <button
                    onClick={() => onEditScript(script)}
                    title="Edit Script"
                    className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => onDuplicateScript(script)}
                    title="Duplicate Script"
                    className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    <Copy className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => onExportScript(script)}
                    title="Export as .user.js"
                    className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    <Download className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => onDeleteScript(script.id)}
                    title="Delete Script"
                    className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
