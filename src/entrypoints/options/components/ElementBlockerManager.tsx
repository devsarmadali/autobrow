import React, { useEffect, useMemo, useState } from 'react';
import { ElementBlockRule, ElementBlockScope } from '../../../types/script';
import {
  buildScopeTarget,
  ELEMENT_BLOCKER_STORAGE_KEY,
  isBlockableUrl,
  sanitizeBlockSelector,
} from '../../../utils/element-blocker';
import { storage } from '../../../utils/storage';
import {
  executeTabScript,
  focusWindow,
  getExtApi,
  queryTabs,
  sendRuntimeMessage,
  sendTabMessage,
} from '../../../utils/webext';
import {
  Cloud,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
  Globe,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';

interface ElementBlockerManagerProps {
  onRulesCountChange?: (count: number) => void;
}

const SCOPE_LABELS: Record<ElementBlockScope, string> = {
  domain: 'Domain',
  exact_url: 'Exact URL',
  url_prefix: 'Prefix',
  all_sites: 'All Sites',
};

export const ElementBlockerManager: React.FC<ElementBlockerManagerProps> = ({
  onRulesCountChange,
}) => {
  const [moduleEnabled, setModuleEnabled] = useState(true);
  const [rules, setRules] = useState<ElementBlockRule[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showAddForm, setShowAddForm] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Inline manual add state
  const [newTargetUrl, setNewTargetUrl] = useState('https://example.com');
  const [newScope, setNewScope] = useState<ElementBlockScope>('domain');
  const [newSelector, setNewSelector] = useState('');
  const [newLabel, setNewLabel] = useState('');

  const flashNotice = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    setTimeout(() => setNotice(null), 3000);
  };

  const loadRules = async () => {
    const [loadedRules, settings] = await Promise.all([
      storage.getElementBlockRules(),
      storage.getSettings(),
    ]);
    setRules(loadedRules);
    setModuleEnabled(settings.enableElementBlocker !== false);
    onRulesCountChange?.(loadedRules.length);
  };

  useEffect(() => {
    loadRules();
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
      const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
        if (areaName !== 'local') return;
        if (changes[ELEMENT_BLOCKER_STORAGE_KEY] || changes.autobrow_settings) {
          void loadRules();
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
  }, []);

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rules.filter((r) => {
      if (statusFilter === 'enabled' && !r.enabled) return false;
      if (statusFilter === 'disabled' && r.enabled) return false;
      if (!q) return true;
      return (
        r.selector.toLowerCase().includes(q) ||
        r.hostname.toLowerCase().includes(q) ||
        r.urlPattern.toLowerCase().includes(q) ||
        (r.label || '').toLowerCase().includes(q)
      );
    });
  }, [rules, searchQuery, statusFilter]);

  const activeCount = useMemo(() => rules.filter((r) => r.enabled).length, [rules]);

  const handleToggleModule = async () => {
    const next = !moduleEnabled;
    setModuleEnabled(next);
    await storage.saveSettings({ enableElementBlocker: next });
    flashNotice('ok', next ? 'Element Blocker enabled globally.' : 'Element Blocker paused (all hidden elements restored).');
  };

  const handleToggleRule = async (rule: ElementBlockRule) => {
    const next = !rule.enabled;
    await storage.toggleElementBlockRule(rule.id, next);
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: next } : r)));
  };

  const handleDeleteRule = async (id: string) => {
    await storage.deleteElementBlockRule(id);
    setRules((prev) => {
      const next = prev.filter((r) => r.id !== id);
      onRulesCountChange?.(next.length);
      return next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    flashNotice('ok', 'Blocked element removed and restored.');
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await storage.deleteElementBlockRulesBulk(ids);
    setRules((prev) => {
      const next = prev.filter((r) => !selectedIds.has(r.id));
      onRulesCountChange?.(next.length);
      return next;
    });
    setSelectedIds(new Set());
    flashNotice('ok', `Removed ${ids.length} blocked element rule${ids.length === 1 ? '' : 's'}.`);
  };

  const handlePickInActiveTab = async () => {
    const tabs = await queryTabs({});
    const targetTab = tabs
      .filter((t) => t.id && t.url && isBlockableUrl(t.url))
      .sort((a: any, b: any) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];

    if (!targetTab?.id) {
      flashNotice('err', 'No open web or file:// webpage tab found to pick from.');
      return;
    }

    const api = getExtApi();
    try {
      if (targetTab.windowId != null) {
        await focusWindow(targetTab.windowId);
      }
      await Promise.resolve(api?.tabs?.update?.(targetTab.id, { active: true }));
    } catch {}

    let ok = false;
    let errMsg = '';
    const bgRes = await sendRuntimeMessage({
      type: 'INJECT_ELEMENT_BLOCKER_PICKER',
      tabId: targetTab.id,
    });
    if (bgRes?.success) {
      ok = true;
    } else {
      if (bgRes?.error) errMsg = bgRes.error;
      try {
        const directRes = await executeTabScript(targetTab.id, {
          files: ['element-blocker-picker.js'],
        });
        const first = Array.isArray(directRes) ? (directRes[0] as any)?.result : undefined;
        if (directRes !== null && first?.mounted !== false) ok = true;
        else if (first?.error) errMsg = first.error;
      } catch (err: any) {
        errMsg = err?.message || errMsg;
      }
    }
    if (!ok) {
      const tabRes = await sendTabMessage(targetTab.id, {
        type: 'START_ELEMENT_BLOCKER_PICKER',
      });
      if (tabRes?.success) ok = true;
    }

    if (ok) {
      const hostLabel = (() => {
        try {
          const u = new URL(targetTab.url || '');
          return u.protocol === 'file:' ? 'local file' : u.hostname || 'tab';
        } catch {
          return 'tab';
        }
      })();
      flashNotice('ok', `Picker opened on ${hostLabel}.`);
    } else {
      flashNotice('err', errMsg || 'Cannot inject picker on this page.');
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSel = sanitizeBlockSelector(newSelector);
    if (!cleanSel) {
      flashNotice('err', 'Enter a valid CSS selector (no {}, ;, @import, or </style).');
      return;
    }
    const { hostname, urlPattern } = buildScopeTarget(newTargetUrl, newScope);
    const saved = await storage.saveElementBlockRule({
      selector: cleanSel,
      scope: newScope,
      hostname,
      urlPattern,
      sourceUrl: newScope === 'all_sites' ? '' : newTargetUrl.trim(),
      label: newLabel.trim() || undefined,
      enabled: true,
    });
    setRules((prev) => {
      const exists = prev.some((r) => r.id === saved.id);
      const next = exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
      onRulesCountChange?.(next.length);
      return next;
    });
    setNewSelector('');
    setNewLabel('');
    setShowAddForm(false);
    flashNotice('ok', `Blocked "${cleanSel}" on ${urlPattern}.`);
  };

  const handleExportRules = () => {
    const payload = {
      app: 'Autobrow',
      kind: 'element-blocker-rules',
      exportedAt: new Date().toISOString(),
      rules,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autobrow-blocked-elements-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashNotice('ok', `Exported ${rules.length} blocked element rules.`);
  };

  const handleImportRules = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const parsed = JSON.parse(String(evt.target?.result || ''));
        const incoming = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.rules)
          ? parsed.rules
          : Array.isArray(parsed?.blockedElements)
          ? parsed.blockedElements
          : [];
        if (incoming.length === 0) {
          flashNotice('err', 'No valid element blocker rules found in file.');
          return;
        }
        await storage.saveElementBlockRulesBulk(incoming);
        await loadRules();
        flashNotice('ok', `Imported ${incoming.length} rule(s).`);
      } catch (err: any) {
        flashNotice('err', `Import failed: ${err?.message || err}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const allFilteredSelected =
    filteredRules.length > 0 && filteredRules.every((r) => selectedIds.has(r.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredRules.map((r) => r.id)));
    }
  };

  return (
    <div className="h-full flex flex-col max-w-5xl mx-auto gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <EyeOff className="w-5 h-5 text-rose-600 dark:text-rose-400" />
              <span>Visual Element Blocker</span>
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {activeCount}/{rules.length} active
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
            <span>Lightweight CSS blocker injected at document start.</span>
            <Cloud className="w-3.5 h-3.5 text-indigo-500" />
            <span>Syncs to Google Drive alongside your scripts.</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Global Module Enable/Disable */}
          <button
            type="button"
            onClick={handleToggleModule}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-2 border transition-colors cursor-pointer ${
              moduleEnabled
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200'
                : 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            {moduleEnabled ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{moduleEnabled ? 'Module Enabled' : 'Module Paused'}</span>
          </button>

          <button
            type="button"
            onClick={handlePickInActiveTab}
            className="ui-btn-primary"
            title="Launch visual element picker in your most recent webpage tab"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Pick Element</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="ui-btn-secondary"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Rule</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-3 py-2 rounded-lg text-xs font-medium border flex-shrink-0 ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Optional Manual Add Form */}
      {showAddForm && (
        <form onSubmit={handleAddRule} className="ui-card p-4 grid grid-cols-1 md:grid-cols-12 gap-3 flex-shrink-0">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Target Domain / URL
            </label>
            <input
              type="text"
              value={newTargetUrl}
              onChange={(e) => setNewTargetUrl(e.target.value)}
              disabled={newScope === 'all_sites'}
              placeholder="https://example.com/page"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Scope
            </label>
            <select
              value={newScope}
              onChange={(e) => setNewScope(e.target.value as ElementBlockScope)}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="domain">This Domain</option>
              <option value="exact_url">Exact URL</option>
              <option value="url_prefix">URL Prefix</option>
              <option value="all_sites">All Websites</option>
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              CSS Selector
            </label>
            <input
              type="text"
              value={newSelector}
              onChange={(e) => setNewSelector(e.target.value)}
              placeholder="#promo-banner, .ad-slot"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
            />
          </div>
          <div className="md:col-span-2 flex items-end gap-2">
            <button type="submit" className="ui-btn-primary w-full justify-center">
              Save
            </button>
          </div>
          <div className="md:col-span-12">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Optional description (e.g. Sidebar newsletter popup)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
        </form>
      )}

      {/* Search, Filter & Backup Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2 flex-1 min-w-[220px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by domain, URL, selector, or label…"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
            {(['all', 'enabled', 'disabled'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`px-2.5 py-1 rounded-md capitalize cursor-pointer transition-colors ${
                  statusFilter === f
                    ? 'bg-indigo-600 text-white font-medium'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={handleBulkDelete}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove Selected ({selectedIds.size})</span>
            </button>
          )}
          <button type="button" onClick={handleExportRules} className="ui-btn-secondary">
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <label className="ui-btn-secondary cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Import JSON</span>
            <input type="file" accept=".json" onChange={handleImportRules} className="hidden" />
          </label>
        </div>
      </div>

      {/* Rules Table / List */}
      <div className="ui-card flex-1 overflow-y-auto min-h-0">
        {filteredRules.length === 0 ? (
          <div className="h-full min-h-[240px] flex flex-col items-center justify-center p-8 text-center">
            <Filter className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-2" />
            <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {rules.length === 0 ? 'No blocked elements yet' : 'No rules match your current filter'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
              Click <strong>Pick Element</strong> here or in the browser toolbar popup on any site to hover and hide unwanted panels, banners, or overlays cleanly.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                aria-label="Select all filtered rules"
                className="rounded border-slate-300"
              />
              <span className="flex-1">Target &amp; CSS Selector</span>
              <span>Actions</span>
            </div>

            {filteredRules.map((rule) => {
              const checked = selectedIds.has(rule.id);
              return (
                <div
                  key={rule.id}
                  className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850 ${
                    !rule.enabled ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (checked) next.delete(rule.id);
                          else next.add(rule.id);
                          return next;
                        });
                      }}
                      className="mt-1 rounded border-slate-300"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                          <Globe className="w-3 h-3 text-rose-500" />
                          <span>{rule.urlPattern || rule.hostname || '*'}</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                          {SCOPE_LABELS[rule.scope] || rule.scope}
                        </span>
                        {rule.label && (
                          <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-md">
                            {rule.label}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="text-xs font-mono text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-500/10 px-2 py-0.5 rounded break-all">
                          {rule.selector}
                        </code>
                        {rule.sourceUrl && rule.sourceUrl.startsWith('http') && (
                          <a
                            href={rule.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-slate-400 hover:text-indigo-600 inline-flex items-center gap-0.5 truncate max-w-xs"
                            title={rule.sourceUrl}
                          >
                            <ExternalLink className="w-3 h-3 flex-shrink-0" />
                            <span className="truncate">{rule.sourceUrl}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(rule)}
                      aria-label={`Toggle rule ${rule.selector}`}
                      title={rule.enabled ? 'Disable rule (unhide element)' : 'Enable rule'}
                      className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ${
                        rule.enabled
                          ? 'bg-rose-600 dark:bg-rose-500'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition duration-150 ${
                          rule.enabled ? 'translate-x-3' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      title="Remove blocked element from filter list"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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
