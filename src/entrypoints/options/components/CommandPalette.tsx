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
  Command,
  ArrowRight,
  ShieldAlert,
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
      // Navigation Tabs
      {
        id: 'tab-scripts',
        title: 'Installed Scripts',
        subtitle: 'View and manage all active userscripts',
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
        subtitle: 'CodeMirror 6 IDE with AST security heuristics',
        category: 'Tabs',
        icon: FileText,
        action: () => {
          onNavigate('editor');
          onClose();
        },
      },
      {
        id: 'tab-profiles',
        title: 'CV & Form Profiles',
        subtitle: 'Manage structured profile autofill profiles',
        category: 'Tabs',
        icon: User,
        action: () => {
          onNavigate('cv-profiles');
          onClose();
        },
      },
      {
        id: 'tab-macros',
        title: 'Macro & Workflow Studio',
        subtitle: 'Visual node-based interaction builder',
        category: 'Tabs',
        icon: Workflow,
        action: () => {
          onNavigate('macros');
          onClose();
        },
      },
      {
        id: 'tab-batch',
        title: 'Batch URL Pipeline',
        subtitle: 'Multi-tab concurrent web processing runner',
        category: 'Tabs',
        icon: Layers,
        action: () => {
          onNavigate('batch');
          onClose();
        },
      },
      {
        id: 'tab-scheduler',
        title: 'Automated Task Schedules',
        subtitle: 'Background cron and recurring alarm jobs',
        category: 'Tabs',
        icon: Clock,
        action: () => {
          onNavigate('scheduler');
          onClose();
        },
      },
      {
        id: 'tab-datasets',
        title: 'Scraped Datasets & Profiler',
        subtitle: 'Inspect, profile, deduplicate and transform scraped data',
        category: 'Tabs',
        icon: Database,
        action: () => {
          onNavigate('datasets');
          onClose();
        },
      },
      {
        id: 'tab-firewall',
        title: 'Cyber Defense & Egress Firewall',
        subtitle: 'Outbound network filters, script permissions, token limits',
        category: 'Tabs',
        icon: ShieldCheck,
        action: () => {
          onNavigate('firewall');
          onClose();
        },
      },
      {
        id: 'tab-diagnostics',
        title: 'System Diagnostics & Smoke Tests',
        subtitle: '12-point automated verification suite',
        category: 'Tabs',
        icon: Activity,
        action: () => {
          onNavigate('diagnostics');
          if (onRunDiagnostics) onRunDiagnostics();
          onClose();
        },
      },
      {
        id: 'tab-vault',
        title: 'Encrypted Credential Vault',
        subtitle: 'AES-GCM 256-bit secure secret storage',
        category: 'Tabs',
        icon: KeyRound,
        action: () => {
          onNavigate('vault');
          onClose();
        },
      },
      {
        id: 'tab-templates',
        title: 'Automation Template Library',
        subtitle: 'Pre-built workflows for forms, scrapers, and alerts',
        category: 'Tabs',
        icon: Sparkles,
        action: () => {
          onNavigate('templates');
          onClose();
        },
      },
      {
        id: 'tab-logs',
        title: 'System Console & Logs',
        subtitle: 'Runtime execution logs and security alerts',
        category: 'Tabs',
        icon: Terminal,
        action: () => {
          onNavigate('logs');
          onClose();
        },
      },
      {
        id: 'tab-settings',
        title: 'Settings & Backups',
        subtitle: 'Extension configuration and full data migration',
        category: 'Tabs',
        icon: Settings,
        action: () => {
          onNavigate('settings');
          onClose();
        },
      },

      // Quick Actions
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
        subtitle: 'Execute full 12-point system diagnostic test',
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
        subtitle: 'Download all scripts, profiles, and settings as JSON',
        category: 'Actions',
        icon: Download,
        action: () => {
          onExportBackup();
          onClose();
        },
      });
    }

    // Scripts
    for (const s of scripts) {
      list.push({
        id: `script-${s.id}`,
        title: s.name,
        subtitle: `${s.version ? 'v' + s.version + ' • ' : ''}${s.matches?.join(', ') || 'All sites'}`,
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

  // Filter based on query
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

  // Keyboard navigation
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

  // Keep selected item scrolled into view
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
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-start justify-center pt-20 px-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-800 bg-slate-950">
          <Search className="w-5 h-5 text-indigo-400 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Type a command, script, or tab name..."
            className="flex-1 bg-transparent border-none text-white text-sm placeholder-slate-500 focus:outline-none"
          />
          <div className="flex items-center gap-1.5">
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-slate-800 border border-slate-700 rounded">
              ESC
            </kbd>
          </div>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-slate-500 text-xs">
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
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-indigo-600/25 border border-indigo-500/40 text-white'
                      : 'hover:bg-slate-800/60 text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate flex items-center gap-2">
                        <span>{item.title}</span>
                        <span className="text-[10px] font-normal px-1.5 py-0.2 rounded bg-slate-800 text-slate-400">
                          {item.category}
                        </span>
                      </div>
                      {item.subtitle && (
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                  </div>

                  <ArrowRight
                    className={`w-4 h-4 transition-transform ${
                      isSelected ? 'text-indigo-400 translate-x-0.5' : 'text-slate-600'
                    }`}
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Helper Bar */}
        <div className="px-4 py-2 border-t border-slate-800 bg-slate-950 flex items-center justify-between text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="font-mono text-[10px] bg-slate-800 px-1 py-0.5 rounded border border-slate-700 mr-1">↑↓</kbd>
              Navigate
            </span>
            <span>
              <kbd className="font-mono text-[10px] bg-slate-800 px-1 py-0.5 rounded border border-slate-700 mr-1">↵</kbd>
              Select
            </span>
          </div>
          <div className="flex items-center gap-1 font-mono text-[10px] text-slate-400">
            <span>Autobrow Palette</span>
          </div>
        </div>
      </div>
    </div>
  );
}
