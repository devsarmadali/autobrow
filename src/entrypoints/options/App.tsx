import React, { useState, useEffect, Suspense } from 'react';
import { UserScript, CVProfile } from '../../types/script';
import { storage } from '../../utils/storage';
import { parseUserScript } from '../../utils/parser';
import { validateScriptCode } from '../../utils/security';
import { ScriptList } from './components/ScriptList';
import { CommandPalette } from './components/CommandPalette';

// Code-split heavy views for optimal initial paint performance
const CodeEditor = React.lazy(() => import('./components/CodeEditor').then((m) => ({ default: m.CodeEditor })));
const CVProfileManager = React.lazy(() => import('./components/CVProfileManager').then((m) => ({ default: m.CVProfileManager })));
const TemplateLibrary = React.lazy(() => import('./components/TemplateLibrary').then((m) => ({ default: m.TemplateLibrary })));
const MacroStudio = React.lazy(() => import('./components/MacroStudio').then((m) => ({ default: m.MacroStudio })));
const VaultManager = React.lazy(() => import('./components/VaultManager').then((m) => ({ default: m.VaultManager })));
const LogsViewer = React.lazy(() => import('./components/LogsViewer').then((m) => ({ default: m.LogsViewer })));
const SettingsView = React.lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const ScrapedDataInspector = React.lazy(() => import('./components/ScrapedDataInspector').then((m) => ({ default: m.ScrapedDataInspector })));
const SystemDiagnostics = React.lazy(() => import('./components/SystemDiagnostics').then((m) => ({ default: m.SystemDiagnostics })));
const SecurityFirewall = React.lazy(() => import('./components/SecurityFirewall').then((m) => ({ default: m.SecurityFirewall })));
const BatchOrchestrator = React.lazy(() => import('./components/BatchOrchestrator').then((m) => ({ default: m.BatchOrchestrator })));
const TaskScheduler = React.lazy(() => import('./components/TaskScheduler').then((m) => ({ default: m.TaskScheduler })));

function TabLoading() {
  return (
    <div className="flex h-full items-center justify-center p-8 text-slate-500">
      <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
        <div className="w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        <span>Loading Module...</span>
      </div>
    </div>
  );
}
import {
  Code,
  FileText,
  User,
  Sparkles,
  Workflow,
  KeyRound,
  Terminal,
  Settings,
  Save,
  ArrowLeft,
  Check,
  Play,
  Plus,
  AlertTriangle,
  ShieldCheck,
  Clock,
  Database,
  Activity,
  Layers,
  Search,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';

type NavigationTab = 'scripts' | 'editor' | 'cv-profiles' | 'macros' | 'batch' | 'scheduler' | 'datasets' | 'firewall' | 'diagnostics' | 'vault' | 'templates' | 'logs' | 'settings';

export default function OptionsApp() {
  const [activeTab, setActiveTab] = useState<NavigationTab>('scripts');
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('light');
  const [scripts, setScripts] = useState<UserScript[]>([]);
  const [cvProfiles, setCvProfiles] = useState<CVProfile[]>([]);
  const [currentScript, setCurrentScript] = useState<UserScript | null>(null);
  const [editorCode, setEditorCode] = useState<string>('');
  const [saveAlert, setSaveAlert] = useState<boolean>(false);
  const [testOutput, setTestOutput] = useState<{ status: 'idle' | 'running' | 'success' | 'error'; message: string; durationMs?: number } | null>(null);
  const [isPaletteOpen, setIsPaletteOpen] = useState<boolean>(false);

  useEffect(() => {
    loadData();
    checkPrefilledMatch();
    storage.getSettings().then((s) => {
      applyTheme(s?.theme || 'light');
    });
  }, []);

  function applyTheme(newTheme: 'light' | 'dark' | 'system') {
    setTheme(newTheme);
    const isDark =
      newTheme === 'dark' ||
      (newTheme === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

    if (isDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.setAttribute('data-theme', 'light');
    }
  }

  async function handleToggleTheme(next: 'light' | 'dark' | 'system') {
    applyTheme(next);
    await storage.saveSettings({ theme: next });
  }

  // Keyboard shortcuts (Ctrl+S to save, Ctrl+Enter to test run, Ctrl+K for command menu)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveEditor();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && activeTab === 'editor') {
        e.preventDefault();
        handleRunTest();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editorCode, currentScript, activeTab]);

  async function loadData() {
    const loadedScripts = await storage.getScripts();
    setScripts(loadedScripts);
    const loadedProfiles = await storage.getCVProfiles();
    setCvProfiles(loadedProfiles);
  }

  async function checkPrefilledMatch() {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['autobrow_new_script_match', 'autobrow_open_script_id'], async (result) => {
        if (result.autobrow_new_script_match) {
          handleNewScript(result.autobrow_new_script_match);
          chrome.storage.local.remove(['autobrow_new_script_match']);
        }
        if (result.autobrow_open_script_id) {
          const target = await storage.getScript(result.autobrow_open_script_id);
          if (target) {
            handleEditScript(target);
          }
          chrome.storage.local.remove(['autobrow_open_script_id']);
        }
      });
    }
  }

  const handleNewScript = (matchUrl: string = '<all_urls>') => {
    const newScript: UserScript = {
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      name: 'New Automation Script',
      version: '1.0.0',
      matches: [matchUrl],
      includes: [],
      excludes: [],
      runAt: 'document-idle',
      grants: ['GM_log', 'GM_notification'],
      enabled: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      tags: ['custom'],
      code: `// ==UserScript==
// @name         New Automation Script
// @namespace    autobrow
// @version      1.0.0
// @description  Automates page interactions and workflows.
// @match        ${matchUrl}
// @run-at       document-idle
// @grant        GM_log
// @grant        GM_notification
// ==/UserScript==

(async function() {
  'use strict';
  GM_log('[Autobrow] Script running on: ' + window.location.href);

  // Example: Auto-fill CV profile into form fields
  // await autobrow.smartFillCV();

  // Example: Wait and click an element
  // const btn = await autobrow.waitFor('button.submit-btn');
  // if (btn) await autobrow.click(btn);
})();`,
    };

    setCurrentScript(newScript);
    setEditorCode(newScript.code);
    setActiveTab('editor');
    setTestOutput(null);
  };

  const handleEditScript = (script: UserScript) => {
    setCurrentScript(script);
    setEditorCode(script.code);
    setActiveTab('editor');
    setTestOutput(null);
  };

  const handleSaveEditor = async () => {
    if (!currentScript) return;

    const { metadata } = parseUserScript(editorCode);

    const updatedScript: UserScript = {
      ...currentScript,
      ...metadata,
      code: editorCode,
      updatedAt: Date.now(),
    };

    await storage.saveScript(updatedScript);
    setCurrentScript(updatedScript);
    await loadData();

    setSaveAlert(true);
    setTimeout(() => setSaveAlert(false), 2000);
  };

  const handleRunTest = async () => {
    if (!currentScript) return;
    setTestOutput({ status: 'running', message: 'Executing script on active tab...' });

    const startTime = performance.now();

    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs[0];
        if (!tab?.id || !tab.url) {
          setTestOutput({ status: 'error', message: 'No active web tab found to execute script.' });
          return;
        }

        if (tab.url.startsWith('chrome://') || tab.url.startsWith('about:') || tab.url.startsWith('edge://')) {
          setTestOutput({ status: 'error', message: `Cannot run scripts on browser system page (${tab.url})` });
          return;
        }

        chrome.scripting.executeScript(
          {
            target: { tabId: tab.id },
            func: (codeToRun: string, scriptName: string) => {
              try {
                console.log(`[Autobrow Test Runner] Running "${scriptName}" on ${window.location.href}`);
                new Function(codeToRun)();
                return { success: true, url: window.location.href };
              } catch (err: any) {
                return { success: false, error: err.message || String(err) };
              }
            },
            args: [editorCode, currentScript.name],
          },
          (results) => {
            const elapsed = Math.round(performance.now() - startTime);
            const res = results?.[0]?.result;
            if (chrome.runtime.lastError) {
              setTestOutput({
                status: 'error',
                message: chrome.runtime.lastError.message || 'Execution failed',
                durationMs: elapsed,
              });
            } else if (res && !res.success) {
              setTestOutput({
                status: 'error',
                message: `Runtime Error: ${res.error}`,
                durationMs: elapsed,
              });
            } else {
              setTestOutput({
                status: 'success',
                message: `Executed successfully on ${res?.url || 'target tab'}!`,
                durationMs: elapsed,
              });
            }
          }
        );
      });
    } else {
      setTestOutput({ status: 'error', message: 'Browser tabs API not accessible in this context.' });
    }
  };

  const handleToggleScript = async (script: UserScript) => {
    const updated = !script.enabled;
    await storage.toggleScript(script.id, updated);
    setScripts((prev) =>
      prev.map((s) => (s.id === script.id ? { ...s, enabled: updated } : s))
    );
  };

  const handleDeleteScript = async (id: string) => {
    if (confirm('Are you sure you want to delete this script?')) {
      await storage.deleteScript(id);
      await loadData();
      if (currentScript?.id === id) {
        setCurrentScript(null);
        setActiveTab('scripts');
      }
    }
  };

  const handleDuplicateScript = async (script: UserScript) => {
    const duplicated: UserScript = {
      ...script,
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      name: `${script.name} (Copy)`,
      code: script.code.replace(script.name, `${script.name} (Copy)`),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await storage.saveScript(duplicated);
    await loadData();
  };

  const handleExportScript = (script: UserScript) => {
    const blob = new Blob([script.code], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${script.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}.user.js`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target?.result as string;
        const { metadata } = parseUserScript(text);

        const imported: UserScript = {
          id: 'script_' + Math.random().toString(36).slice(2, 10),
          ...metadata,
          code: text,
          enabled: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        await storage.saveScript(imported);
        await loadData();
        handleEditScript(imported);
      } catch (err: any) {
        alert('Failed to parse script file: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleSelectTemplate = (templateCode: string) => {
    const { metadata } = parseUserScript(templateCode);
    const templatedScript: UserScript = {
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      ...metadata,
      code: templateCode,
      enabled: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setCurrentScript(templatedScript);
    setEditorCode(templateCode);
    setActiveTab('editor');
    setTestOutput(null);
  };

  const handleExportBackup = async () => {
    const allScripts = await storage.getScripts();
    const profiles = await storage.getCVProfiles();
    const currentSettings = await storage.getSettings();

    const backup = {
      version: '1.0.0',
      timestamp: Date.now(),
      scripts: allScripts,
      cvProfiles: profiles,
      settings: currentSettings,
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autobrow-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Real-time security scan of editor code
  const securityReport = activeTab === 'editor' ? validateScriptCode(editorCode) : { safe: true, warnings: [] };

  return (
    <div className="flex h-screen bg-slate-900 text-slate-100 font-sans antialiased overflow-hidden select-none">
      {/* Left Navigation Sidebar */}
      <aside className="w-64 bg-slate-950 border-r border-slate-800 flex flex-col justify-between">
        <div>
          {/* Logo Brand Header */}
          <div className="p-4 flex items-center gap-3 border-b border-slate-800">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white shadow-lg shadow-indigo-600/30">
              ⚡
            </div>
            <div>
              <div className="font-bold text-sm tracking-tight text-white flex items-center gap-2">
                Autobrow
                <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded font-mono font-medium">v1.0</span>
              </div>
              <div className="text-[11px] text-slate-400">Enterprise Automation Suite</div>
            </div>
          </div>

          {/* Command Menu Quick Action */}
          <div className="px-3 pt-3 pb-1">
            <button
              onClick={() => setIsPaletteOpen(true)}
              className="w-full px-3 py-2 bg-slate-900 hover:bg-slate-850 border border-slate-800 rounded-lg text-slate-400 hover:text-slate-200 flex items-center justify-between text-xs transition-colors group"
            >
              <div className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-400 transition-colors" />
                <span>Command Menu</span>
              </div>
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 bg-slate-950 border border-slate-700/60 rounded text-slate-400">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Nav Items */}
          <nav className="p-3 space-y-1">
            <button
              onClick={() => setActiveTab('scripts')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'scripts'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Code className="w-4 h-4" />
                <span>Installed Scripts</span>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300">
                {scripts.length}
              </span>
            </button>

            {currentScript && (
              <button
                onClick={() => setActiveTab('editor')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'editor'
                    ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5 truncate">
                  <FileText className="w-4 h-4 flex-shrink-0" />
                  <span className="truncate">{currentScript.name}</span>
                </div>
              </button>
            )}

            <button
              onClick={() => setActiveTab('cv-profiles')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'cv-profiles'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <User className="w-4 h-4 text-emerald-400" />
              <span>CV / Form Profiles</span>
            </button>

            <button
              onClick={() => setActiveTab('macros')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'macros'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Workflow className="w-4 h-4 text-indigo-400" />
              <span>Macro & Workflow Studio</span>
            </button>

            <button
              onClick={() => setActiveTab('batch')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'batch'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Layers className="w-4 h-4 text-indigo-400" />
              <span>Batch URL Pipeline</span>
            </button>

            <button
              onClick={() => setActiveTab('scheduler')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'scheduler'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Clock className="w-4 h-4 text-indigo-400" />
              <span>Automated Schedules</span>
            </button>

            <button
              onClick={() => setActiveTab('datasets')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'datasets'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Database className="w-4 h-4 text-emerald-400" />
              <span>Scraped Datasets</span>
            </button>

            <button
              onClick={() => setActiveTab('firewall')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'firewall'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Cyber Defense & Firewall</span>
            </button>

            <button
              onClick={() => setActiveTab('diagnostics')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'diagnostics'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Activity className="w-4 h-4 text-cyan-400" />
              <span>Diagnostics & Smoke Suite</span>
            </button>

            <button
              onClick={() => setActiveTab('vault')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'vault'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Credential Vault</span>
            </button>

            <button
              onClick={() => setActiveTab('templates')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'templates'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>Automation Templates</span>
            </button>

            <button
              onClick={() => setActiveTab('logs')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'logs'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Terminal className="w-4 h-4" />
              <span>Console & Logs</span>
            </button>

            <button
              onClick={() => setActiveTab('settings')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'settings'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>Settings</span>
            </button>
          </nav>
        </div>

        {/* Bottom CTA & Theme Switcher in sidebar */}
        <div className="p-3 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] text-slate-400 font-medium">Theme</span>
            <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-lg border border-slate-700/60">
              <button
                type="button"
                onClick={() => handleToggleTheme('light')}
                className={`p-1 rounded text-xs transition-colors flex items-center gap-1 ${
                  theme === 'light'
                    ? 'bg-white text-amber-600 shadow-sm font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Switch to Light Theme"
              >
                <Sun className="w-3.5 h-3.5" />
                <span className="text-[10px]">Light</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleTheme('dark')}
                className={`p-1 rounded text-xs transition-colors flex items-center gap-1 ${
                  theme === 'dark'
                    ? 'bg-slate-900 text-indigo-400 shadow-sm font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Switch to Dark Theme"
              >
                <Moon className="w-3.5 h-3.5" />
                <span className="text-[10px]">Dark</span>
              </button>
            </div>
          </div>

          <button
            onClick={() => handleNewScript()}
            className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors shadow-indigo-600/20"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Script</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-full bg-slate-900 overflow-hidden">
        <Suspense fallback={<TabLoading />}>
          {activeTab === 'scripts' && (
            <div className="p-6 h-full overflow-hidden">
              <ScriptList
                scripts={scripts}
                onEditScript={handleEditScript}
                onNewScript={() => handleNewScript()}
                onToggleScript={handleToggleScript}
                onDeleteScript={handleDeleteScript}
                onDuplicateScript={handleDuplicateScript}
                onExportScript={handleExportScript}
                onImportFile={handleImportFile}
              />
            </div>
          )}

        {activeTab === 'editor' && currentScript && (
          <div className="flex flex-col h-full">
            {/* Editor Top Bar */}
            <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActiveTab('scripts')}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
                  title="Back to Scripts list"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div>
                  <div className="text-xs font-bold text-white tracking-tight flex items-center gap-2">
                    {currentScript.name}
                    <span className="text-[10px] font-mono text-indigo-300 bg-indigo-950/80 px-1.5 py-0.5 rounded border border-indigo-800/40">
                      {currentScript.runAt}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {currentScript.matches.join(', ')}
                  </div>
                </div>
              </div>

              {/* Security Status Badge */}
              <div className="flex items-center gap-2">
                {securityReport.warnings.length > 0 ? (
                  <div className="px-2.5 py-1 bg-amber-950/80 border border-amber-700/50 text-amber-300 text-xs rounded-lg flex items-center gap-1.5" title={securityReport.warnings.map(w => `L${w.line}: ${w.message}`).join('\n')}>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    <span>{securityReport.warnings.length} Advisory</span>
                  </div>
                ) : (
                  <div className="px-2.5 py-1 bg-emerald-950/60 border border-emerald-800/40 text-emerald-300 text-xs rounded-lg flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Security Verified</span>
                  </div>
                )}

                {/* Keyboard Shortcut hints */}
                <span className="text-[10px] font-mono text-slate-500 hidden lg:inline-block">
                  Ctrl+S to save · Ctrl+Enter to test
                </span>

                {saveAlert && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium bg-emerald-950/60 border border-emerald-800/40 px-3 py-1 rounded-lg">
                    <Check className="w-3.5 h-3.5" /> Saved!
                  </span>
                )}

                <button
                  onClick={handleRunTest}
                  title="Execute script directly on the active browser tab (Ctrl+Enter)"
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-lg text-xs font-semibold border border-indigo-700/50 shadow-sm transition-colors"
                >
                  <Play className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Test in Tab</span>
                </button>

                <button
                  onClick={handleSaveEditor}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors shadow-indigo-600/20"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            </div>

            {/* Test Run Drawer (if test is active) */}
            {testOutput && (
              <div className={`px-4 py-2 border-b text-xs flex items-center justify-between ${
                testOutput.status === 'success'
                  ? 'bg-emerald-950/70 border-emerald-800/50 text-emerald-200'
                  : testOutput.status === 'error'
                  ? 'bg-rose-950/70 border-rose-800/50 text-rose-200'
                  : 'bg-indigo-950/70 border-indigo-800/50 text-indigo-200'
              }`}>
                <div className="flex items-center gap-2">
                  <span className="font-bold uppercase text-[10px] tracking-wider">Test Execution:</span>
                  <span>{testOutput.message}</span>
                  {testOutput.durationMs !== undefined && (
                    <span className="font-mono text-[10px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {testOutput.durationMs}ms
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setTestOutput(null)}
                  className="text-slate-400 hover:text-white text-xs underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* CodeMirror Editor Area */}
            <div className="flex-1 overflow-hidden p-3 bg-slate-900">
              <CodeEditor code={editorCode} onChange={setEditorCode} />
            </div>
          </div>
        )}

        {activeTab === 'cv-profiles' && (
          <div className="p-6 h-full overflow-hidden">
            <CVProfileManager
              profiles={cvProfiles}
              onProfilesUpdated={loadData}
            />
          </div>
        )}

        {activeTab === 'macros' && (
          <div className="p-6 h-full overflow-hidden">
            <MacroStudio onConvertToScript={handleSelectTemplate} />
          </div>
        )}

        {activeTab === 'batch' && (
          <div className="h-full overflow-hidden">
            <BatchOrchestrator scripts={scripts} />
          </div>
        )}

        {activeTab === 'scheduler' && (
          <div className="h-full overflow-hidden">
            <TaskScheduler scripts={scripts} />
          </div>
        )}

        {activeTab === 'datasets' && (
          <div className="p-6 h-full overflow-hidden">
            <ScrapedDataInspector />
          </div>
        )}

        {activeTab === 'firewall' && (
          <div className="h-full overflow-hidden">
            <SecurityFirewall scripts={scripts} onRefreshScripts={loadData} />
          </div>
        )}

        {activeTab === 'diagnostics' && (
          <div className="h-full overflow-hidden">
            <SystemDiagnostics />
          </div>
        )}

        {activeTab === 'vault' && (
          <div className="p-6 h-full overflow-hidden">
            <VaultManager />
          </div>
        )}

        {activeTab === 'templates' && (
          <div className="p-6 h-full overflow-hidden">
            <TemplateLibrary onSelectTemplate={handleSelectTemplate} />
          </div>
        )}

        {activeTab === 'logs' && (
          <div className="p-6 h-full overflow-hidden">
            <LogsViewer />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="p-6 h-full overflow-hidden">
            <SettingsView />
          </div>
        )}
        </Suspense>
      </main>

      {/* Global Command Palette (Ctrl+K) */}
      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        onNavigate={(tab) => setActiveTab(tab)}
        scripts={scripts}
        onSelectScript={(script) => handleEditScript(script)}
        onNewScript={() => handleNewScript()}
        onExportBackup={handleExportBackup}
      />
    </div>
  );
}
