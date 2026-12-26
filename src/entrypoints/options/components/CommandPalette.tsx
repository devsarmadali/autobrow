import React, { useState, useEffect, useRef, useMemo } from 'react';
import { UserScript } from '../../../types/script';
import {
  Search,
  Code,
  FileText,
  User,
  Workflow,
  Layers,
  Clock,
  Database,
  ShieldCheck,
  Activity,
  KeyRound,
  Sparkles,
  Terminal,
  Settings,
  Plus,
  Download,
  ArrowRight,
  EyeOff,
} from 'lucide-react';

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (tab: any) => void;
  scripts: UserScript[];
  onSelectScript: (script: UserScript) => void;
  onNewScript: () => void;
  onRunDiagnostics?: () => void;
  onExportBackup?: () => void;
}

interface PaletteItem {
  id: string;
  title: string;
  subtitle?: string;
  category: 'Tabs' | 'Actions' | 'Scripts';
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function CommandPalette({
  isOpen,
  onClose,
  onNavigate,
  scripts,
  onSelectScript,
  onNewScript,
  onRunDiagnostics,
  onExportBackup,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const items: PaletteItem[] = useMemo(() => {
    const list: PaletteItem[] = [
      {
        id: 'tab-scripts',
        title: 'Scripts',
        subtitle: 'View and manage installed userscripts',
        category: 'Tabs',
        icon: Code,
        action: () => {
          onNavigate('scripts');
          onClose();
        },
      },
      {
        id: 'tab-editor',
        title: 'Script Code Editor',
        subtitle: 'CodeMirror 6 IDE with AST security checks',
        category: 'Tabs',
        icon: FileText,
        action: () => {
          onNavigate('editor');
          onClose();
        },
      },
      {
        id: 'tab-macros',
        title: 'Macros & Flows',
        subtitle: 'Visual step-by-step browser automation studio',
        category: 'Tabs',
        icon: Workflow,
        action: () => {
          onNavigate('macros');
          onClose();
        },
      },
      {
        id: 'tab-profiles',
        title: 'CV Profiles',
        subtitle: 'Manage structured form autofill profiles',
        category: 'Tabs',
        icon: User,
        action: () => {
          onNavigate('cv-profiles');
          onClose();
        },
      },
      {
        id: 'tab-templates',
        title: 'Templates',
        subtitle: 'Pre-built workflows for forms, scrapers, and batch queues',
        category: 'Tabs',
        icon: Sparkles,
        action: () => {
          onNavigate('templates');
          onClose();
        },
      },
      {
        id: 'tab-batch',
        title: 'Batch Pipeline',
        subtitle: 'Multi-tab concurrent URL runner',
        category: 'Tabs',
        icon: Layers,
        action: () => {
          onNavigate('batch');
          onClose();
        },
      },
      {
        id: 'tab-scheduler',
        title: 'Schedules',
        subtitle: 'Background recurring automation jobs',
        category: 'Tabs',
        icon: Clock,
        action: () => {
          onNavigate('scheduler');
          onClose();
        },
      },
      {
        id: 'tab-element-blocker',
        title: 'Element Blocker',
        subtitle: 'Visual element hiding rules and per-site CSS filters',
        category: 'Tabs',
        icon: EyeOff,
        action: () => {
          onNavigate('element-blocker');
          onClose();
        },
      },
      {
        id: 'tab-datasets',
        title: 'Datasets',
        subtitle: 'Inspect, profile, deduplicate, and export scraped data',
        category: 'Tabs',
        icon: Database,
        action: () => {
          onNavigate('datasets');
          onClose();
        },
      },
      {
        id: 'tab-firewall',
        title: 'Firewall',
        subtitle: 'Outbound network filters, script permissions, rate limits',
        category: 'Tabs',
        icon: ShieldCheck,
        action: () => {
          onNavigate('firewall');
          onClose();
        },
      },
      {
        id: 'tab-vault',
        title: 'Credential Vault',
        subtitle: 'AES-GCM 256-bit encrypted secret storage',
        category: 'Tabs',
        icon: KeyRound,
        action: () => {
          onNavigate('vault');
          onClose();
        },
      },
      {
        id: 'tab-logs',
        title: 'Console Logs',
        subtitle: 'Runtime execution logs and alerts',
        category: 'Tabs',
        icon: Terminal,
        action: () => {
          onNavigate('logs');
          onClose();
        },
      },
      {
        id: 'tab-diagnostics',
        title: 'Diagnostics',
        subtitle: 'Automated subsystem verification suite',
        category: 'Tabs',
        icon: Activity,
        action: () => {
          onNavigate('diagnostics');
          if (onRunDiagnostics) onRunDiagnostics();
          onClose();
        },
      },
      {
        id: 'tab-settings',
        title: 'Settings',
        subtitle: 'Appearance, URL rules, cloud sync, and backups',
        category: 'Tabs',
        icon: Settings,
        action: () => {
          onNavigate('settings');
          onClose();
        },
      },
      {
        id: 'action-new-script',
        title: 'Create New Script',
        subtitle: 'Initialize blank automation userscript',
        category: 'Actions',
        icon: Plus,
        action: () => {
          onNewScript();
          onClose();
        },
      },
      {
        id: 'action-smoke-tests',
        title: 'Run Smoke Test Suite',
        subtitle: 'Execute automated system diagnostic checks',
        category: 'Actions',
        icon: Activity,
        action: () => {
          onNavigate('diagnostics');
          if (onRunDiagnostics) onRunDiagnostics();
          onClose();
        },
      },
    ];

    if (onExportBackup) {
      list.push({
        id: 'action-export-all',
        title: 'Export Full Autobrow Backup',
        subtitle: 'Download scripts, profiles, and settings as JSON',
        category: 'Actions',
        icon: Download,
        action: () => {
          onExportBackup();
          onClose();
        },
      });
    }

    for (const s of scripts) {
      list.push({
        id: `script-${s.id}`,
        title: s.name,
        subtitle: `${s.version ? 'v' + s.version + ' · ' : ''}${s.matches?.join(', ') || 'All sites'}`,
        category: 'Scripts',
        icon: Code,
        action: () => {
          onSelectScript(s);
          onClose();
        },
      });
    }

    return list;
  }, [scripts, onNavigate, onClose, onNewScript, onSelectScript, onRunDiagnostics, onExportBackup]);

  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    const lower = query.toLowerCase();
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(lower) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(lower)) ||
        item.category.toLowerCase().includes(lower)
    );
  }, [items, query]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1 < filtered.length ? prev + 1 : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 >= 0 ? prev - 1 : Math.max(0, filtered.length - 1)));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filtered[selectedIndex]) {
          filtered[selectedIndex].action();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filtered, selectedIndex, onClose]);

  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.children[selectedIndex] as HTMLElement;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-start justify-center pt-20 px-4"
      onClick={onClose}
    >
      <div
        className="ui-modal-panel w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <Search className="w-4 h-4 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search commands, scripts, or views…"
            className="flex-1 bg-transparent border-none text-slate-900 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 text-[11px] font-mono font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-0.5 bg-white dark:bg-slate-900">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-slate-500 dark:text-slate-400 text-xs font-medium">
              No matching commands or scripts found for "{query}".
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={item.id}
                  onClick={item.action}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition-colors border ${
                    isSelected
                      ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-200 dark:border-indigo-500/30 text-indigo-900 dark:text-white'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-850 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate flex items-center gap-2">
                        <span>{item.title}</span>
                        <span className="ui-badge-neutral !py-0">
                          {item.category}
                        </span>
                      </div>
                      {item.subtitle && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                  </div>

                  <ArrowRight
                    className={`w-4 h-4 transition-transform flex-shrink-0 ${
                      isSelected ? 'text-indigo-600 dark:text-indigo-400 translate-x-0.5' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Helper Bar */}
        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3 font-medium">
            <span>
              <kbd className="font-mono bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 mr-1 text-slate-600 dark:text-slate-300">
                ↑↓
              </kbd>
              Navigate
            </span>
            <span>
              <kbd className="font-mono bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 mr-1 text-slate-600 dark:text-slate-300">
                ↵
              </kbd>
              Select
            </span>
          </div>
          <span className="font-mono text-slate-500 dark:text-slate-400">
            Autobrow Palette
          </span>
        </div>
      </div>
    </div>
  );
}
