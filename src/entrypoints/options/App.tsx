import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { UserScript, CVProfile } from '../../types/script';
import { ELEMENT_BLOCKER_STORAGE_KEY } from '../../utils/element-blocker';
import { storage, isStarterTemplateScript } from '../../utils/storage';
import { parseUserScript } from '../../utils/parser';
import { validateScriptCode } from '../../utils/security';
import { ScriptList } from './components/ScriptList';
import { runSafeScriptInTab, sendRuntimeMessage } from '../../utils/webext';
import {
  buildUserScriptExecutionCode,
  resolveUserScriptWorld,
  USERSCRIPTS_STATUS_STORAGE_KEY,
  UserScriptsSyncStatus,
} from '../../utils/userscript-registration';
import {
  extractMacroStepsFromRecordedCode,
  isRecordedFlowScript,
} from '../../utils/recorded-script-runner';
import {
  buildScriptsJsonExport,
  buildScriptsZipBlob,
  mergeImportedScripts,
  parseImportedScriptFiles,
} from '../../utils/script-archive';
import { doesScriptMatchUrl, hasAllUrlsPattern } from '../../utils/matcher';
import { EXTENSION_VERSION, getExtensionVersion } from '../../utils/version';
import { GoogleDriveSyncEngine, GoogleUserProfile } from '../../utils/automation-modules/google-drive-sync';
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
  ChevronRight,
  ChevronDown,
  X,
  Cloud,
  EyeOff,
  Power,
} from 'lucide-react';

// Code-split heavy views and command palette for optimal initial paint performance
const CommandPalette = React.lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const CodeEditor = React.lazy(() =>
  import('./components/CodeEditor').then((m) => ({ default: m.CodeEditor }))
);
const CVProfileManager = React.lazy(() =>
  import('./components/CVProfileManager').then((m) => ({ default: m.CVProfileManager }))
);
const TemplateLibrary = React.lazy(() =>
  import('./components/TemplateLibrary').then((m) => ({ default: m.TemplateLibrary }))
);
const MacroStudio = React.lazy(() =>
  import('./components/MacroStudio').then((m) => ({ default: m.MacroStudio }))
);
const VaultManager = React.lazy(() =>
  import('./components/VaultManager').then((m) => ({ default: m.VaultManager }))
);
const LogsViewer = React.lazy(() =>
  import('./components/LogsViewer').then((m) => ({ default: m.LogsViewer }))
);
const SettingsView = React.lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const ScrapedDataInspector = React.lazy(() =>
  import('./components/ScrapedDataInspector').then((m) => ({ default: m.ScrapedDataInspector }))
);
const SystemDiagnostics = React.lazy(() =>
  import('./components/SystemDiagnostics').then((m) => ({ default: m.SystemDiagnostics }))
);
const SecurityFirewall = React.lazy(() =>
  import('./components/SecurityFirewall').then((m) => ({ default: m.SecurityFirewall }))
);
const BatchOrchestrator = React.lazy(() =>
  import('./components/BatchOrchestrator').then((m) => ({ default: m.BatchOrchestrator }))
);
const TaskScheduler = React.lazy(() =>
  import('./components/TaskScheduler').then((m) => ({ default: m.TaskScheduler }))
);
const ElementBlockerManager = React.lazy(() =>
  import('./components/ElementBlockerManager').then((m) => ({ default: m.ElementBlockerManager }))
);

function TabLoading() {
  return (
    <div className="flex h-full items-center justify-center p-8 text-slate-500 dark:text-slate-400">
      <div className="flex items-center gap-2 text-xs font-medium">
        <div className="w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        <span>Loading module…</span>
      </div>
    </div>
  );
}

type NavigationTab =
  | 'scripts'
  | 'editor'
  | 'cv-profiles'
  | 'macros'
  | 'batch'
  | 'scheduler'
  | 'element-blocker'
  | 'datasets'
  | 'firewall'
  | 'diagnostics'
  | 'vault'
  | 'templates'
  | 'logs'
  | 'settings';

const ADVANCED_TABS = new Set<NavigationTab>(['firewall', 'vault', 'logs', 'diagnostics']);
const VALID_TABS = new Set<NavigationTab>([
  'scripts',
  'editor',
  'cv-profiles',
  'macros',
  'batch',
  'scheduler',
  'element-blocker',
  'datasets',
  'firewall',
  'diagnostics',
  'vault',
  'templates',
  'logs',
  'settings',
]);

interface NavItem {
  id: NavigationTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  count?: number;
}

export default function OptionsApp() {
  const [activeTab, setActiveTab] = useState<NavigationTab>('scripts');
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('light');
  const [scripts, setScripts] = useState<UserScript[]>([]);
  const [cvProfiles, setCvProfiles] = useState<CVProfile[]>([]);
  const [cvProfilesLoaded, setCvProfilesLoaded] = useState(false);
  const [currentScript, setCurrentScript] = useState<UserScript | null>(null);
  const [editorCode, setEditorCode] = useState<string>('');
  const [saveAlert, setSaveAlert] = useState<boolean>(false);
  const [testOutput, setTestOutput] = useState<{
    status: 'idle' | 'running' | 'success' | 'error';
    message: string;
    durationMs?: number;
  } | null>(null);
  const [isPaletteOpen, setIsPaletteOpen] = useState<boolean>(false);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState<boolean>(false);
  const [enableStarterScripts, setEnableStarterScripts] = useState<boolean>(false);
  const [scriptsEnabled, setScriptsEnabled] = useState<boolean>(true);
  const [blockedRulesCount, setBlockedRulesCount] = useState<number>(0);
  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(null);
  const [userScriptsStatus, setUserScriptsStatus] = useState<UserScriptsSyncStatus | null>(null);
  const [importNotice, setImportNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const extensionVersion = useMemo(() => getExtensionVersion(), []);
  const [securityReport, setSecurityReport] = useState<{
    safe: boolean;
    warnings: Array<{ line: number; message: string; severity: 'low' | 'medium' | 'high' }>;
  }>({
    safe: true,
    warnings: [],
  });

  useEffect(() => {
    Promise.all([
      storage.getScripts(),
      storage.getSettings(),
      GoogleDriveSyncEngine.getConfig(),
      storage.get<UserScriptsSyncStatus | null>(USERSCRIPTS_STATUS_STORAGE_KEY, null),
      storage.getElementBlockRules(),
    ]).then(([loadedScripts, settings, gCfg, usStatus, blockerRules]) => {
      setScripts(loadedScripts);
      setEnableStarterScripts(Boolean(settings?.enableStarterScripts));
      setScriptsEnabled(settings?.scriptsEnabled !== false);
      setBlockedRulesCount(blockerRules.length);
      setGoogleUser(gCfg?.signedIn && gCfg.user ? gCfg.user : null);
      if (usStatus) {
        setUserScriptsStatus(usStatus);
      } else {
        sendRuntimeMessage({ type: 'GET_USERSCRIPTS_STATUS' }).then((res) => {
          if (res?.status) setUserScriptsStatus(res.status);
        });
      }
      applyTheme(settings?.theme || 'light');
    });
    checkPrefilledMatch();
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
      const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
        if (areaName !== 'local') return;
        if (changes[ELEMENT_BLOCKER_STORAGE_KEY]) {
          storage.getElementBlockRules().then((r) => setBlockedRulesCount(r.length));
        }
        if (changes.autobrow_scripts) {
          storage.getScripts().then((fresh) => setScripts(fresh));
        }
        if (changes.autobrow_settings) {
          const nextSettings = changes.autobrow_settings.newValue;
          if (nextSettings && typeof nextSettings === 'object') {
            setScriptsEnabled(nextSettings.scriptsEnabled !== false);
            setEnableStarterScripts(Boolean(nextSettings.enableStarterScripts));
          }
        }
        if (
          changes.autobrow_open_script_id?.newValue ||
          changes.autobrow_open_tab?.newValue ||
          changes.autobrow_new_script_match?.newValue
        ) {
          checkPrefilledMatch();
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'cv-profiles' && !cvProfilesLoaded) {
      loadCVProfiles();
    }
  }, [activeTab, cvProfilesLoaded]);

  useEffect(() => {
    if (activeTab !== 'editor') {
      setSecurityReport({ safe: true, warnings: [] });
      return;
    }
    const timer = setTimeout(() => {
      setSecurityReport(validateScriptCode(editorCode));
    }, 180);
    return () => clearTimeout(timer);
  }, [editorCode, activeTab]);

  function navigateTo(tab: NavigationTab) {
    if (tab === 'editor' && !currentScript) {
      setActiveTab('scripts');
      return;
    }
    if (ADVANCED_TABS.has(tab)) {
      setIsAdvancedOpen(true);
    }
    setActiveTab(tab);
  }

  function applyTheme(newTheme: 'light' | 'dark' | 'system') {
    setTheme(newTheme);
    const isDark =
      newTheme === 'dark' ||
      (newTheme === 'system' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);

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

  async function handleToggleGlobalScripts() {
    const next = !scriptsEnabled;
    setScriptsEnabled(next);
    await storage.saveSettings({ scriptsEnabled: next });
    sendRuntimeMessage({ type: 'BROADCAST_SCRIPTS_ENABLED', enabled: next });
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

  async function loadCVProfiles() {
    const loadedProfiles = await storage.getCVProfiles();
    setCvProfiles(loadedProfiles);
    setCvProfilesLoaded(true);
  }

  const syncAndRefreshUserScriptsStatus = async () => {
    const res = await sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });
    if (res?.status) {
      setUserScriptsStatus(res.status);
    } else {
      const stored = await storage.get<UserScriptsSyncStatus | null>(
        USERSCRIPTS_STATUS_STORAGE_KEY,
        null
      );
      if (stored) setUserScriptsStatus(stored);
    }
  };

  async function loadData() {
    const [loadedScripts, settings, gCfg, usStatus, blockerRules] = await Promise.all([
      storage.getScripts(),
      storage.getSettings(),
      GoogleDriveSyncEngine.getConfig(),
      storage.get<UserScriptsSyncStatus | null>(USERSCRIPTS_STATUS_STORAGE_KEY, null),
      storage.getElementBlockRules(),
    ]);
    setScripts(loadedScripts);
    setEnableStarterScripts(Boolean(settings?.enableStarterScripts));
    setScriptsEnabled(settings?.scriptsEnabled !== false);
    setBlockedRulesCount(blockerRules.length);
    setGoogleUser(gCfg?.signedIn && gCfg.user ? gCfg.user : null);
    if (usStatus) setUserScriptsStatus(usStatus);
    applyTheme(settings?.theme || 'light');
    if (cvProfilesLoaded || activeTab === 'cv-profiles') {
      await loadCVProfiles();
    }
  }

  async function checkPrefilledMatch() {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(
        ['autobrow_new_script_match', 'autobrow_open_script_id', 'autobrow_open_tab'],
        async (result) => {
          const keysToRemove: string[] = [];
          if (result.autobrow_new_script_match) keysToRemove.push('autobrow_new_script_match');
          if (result.autobrow_open_script_id) keysToRemove.push('autobrow_open_script_id');
          if (result.autobrow_open_tab) keysToRemove.push('autobrow_open_tab');
          if (keysToRemove.length > 0) {
            chrome.storage.local.remove(keysToRemove);
          }

          if (result.autobrow_new_script_match) {
            handleNewScript(result.autobrow_new_script_match);
            return;
          }
          if (result.autobrow_open_script_id) {
            const target = await storage.getScript(result.autobrow_open_script_id);
            if (target) {
              handleEditScript(target);
              return;
            }
          }
          if (result.autobrow_open_tab && VALID_TABS.has(result.autobrow_open_tab)) {
            navigateTo(result.autobrow_open_tab as NavigationTab);
          }
        }
      );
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

    if (hasAllUrlsPattern(metadata)) {
      const confirmed = window.confirm(
        'Warning: This script targets ALL websites (<all_urls> / *://*/*).\n\n' +
          'Do you really want this script to run on every URL?\n' +
          'Click Cancel to edit @match and restrict it to a specific target URL.'
      );
      if (!confirmed) {
        setTestOutput({
          status: 'error',
          message:
            'Save cancelled: replace <all_urls> / *://*/* with a specific @match URL, or confirm if you intentionally want it on all sites.',
        });
        return;
      }
    }

    const updatedScript: UserScript = {
      ...currentScript,
      ...metadata,
      code: editorCode,
      updatedAt: Date.now(),
    };
    if (isRecordedFlowScript(updatedScript)) {
      const parsedSteps = extractMacroStepsFromRecordedCode(editorCode);
      if (parsedSteps.length > 0) {
        updatedScript.recordedSteps = parsedSteps;
      }
    }

    const savedScript = await storage.saveScript(updatedScript);
    setCurrentScript(savedScript);
    await loadData();
    await syncAndRefreshUserScriptsStatus();

    setSaveAlert(true);
    setTimeout(() => setSaveAlert(false), 2000);
  };

  const handleRunTest = async () => {
    if (!currentScript) return;
    setTestOutput({ status: 'running', message: 'Executing script on active tab...' });

    const startTime = performance.now();

    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({}, async (tabs) => {
        const webTabs = tabs.filter(
          (t) => t.id && t.url && (t.url.startsWith('http://') || t.url.startsWith('https://'))
        );
        const tab =
          webTabs.find((t) =>
            doesScriptMatchUrl(currentScript, t.url || '')
          ) ||
          webTabs.find((t) => t.active) ||
          webTabs.sort((a: any, b: any) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];

        if (!tab?.id || !tab.url) {
          setTestOutput({
            status: 'error',
            message: 'No open web tab (http/https) found. Open a webpage tab first to test your script.',
          });
          return;
        }

        setTestOutput({ status: 'running', message: `Executing script on "${tab.title || tab.url}"...` });

        try {
          const targetWorld = resolveUserScriptWorld(currentScript);
          const fullTestCode = buildUserScriptExecutionCode(
            { ...currentScript, code: editorCode },
            { skipUrlGuard: true, world: targetWorld }
          );
          const res = await runSafeScriptInTab(
            tab.id,
            {
              ...currentScript,
              code: editorCode,
              ...(isRecordedFlowScript(currentScript)
                ? {
                    recordedSteps:
                      currentScript.recordedSteps?.length
                        ? currentScript.recordedSteps
                        : extractMacroStepsFromRecordedCode(editorCode),
                  }
                : {}),
            },
            { wrappedCode: fullTestCode, world: targetWorld }
          );

          const elapsed = Math.round(performance.now() - startTime);
          if (!res.success) {
            setTestOutput({
              status: 'error',
              message:
                res.mode === 'unsupported'
                  ? res.error ||
                    'Ad-hoc eval/new Function testing is disabled for AMO & Chrome Web Store compliance. Save & enable the script (with Chrome Developer Mode enabled for native chrome.userScripts) or run via Macro Studio.'
                  : `Runtime Error: ${res.error}`,
              durationMs: elapsed,
            });
          } else {
            setTestOutput({
              status: 'success',
              message: `Executed successfully on "${tab.title || tab.url}" (${res.mode})!`,
              durationMs: elapsed,
            });
          }
        } catch (execErr: any) {
          const elapsed = Math.round(performance.now() - startTime);
          setTestOutput({
            status: 'error',
            message: execErr?.message || 'Execution failed',
            durationMs: elapsed,
          });
        }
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
    await syncAndRefreshUserScriptsStatus();
  };

  const handleToggleScriptsBulk = async (ids: string[], enabled: boolean) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    await storage.toggleScriptsBulk(ids, enabled);
    setScripts((prev) =>
      prev.map((s) => (idSet.has(s.id) ? { ...s, enabled, updatedAt: Date.now() } : s))
    );
    await syncAndRefreshUserScriptsStatus();
    setImportNotice({
      type: 'success',
      message: `${enabled ? 'Enabled' : 'Disabled'} ${ids.length} selected script${ids.length === 1 ? '' : 's'}.`,
    });
  };

  const handleDeleteScript = async (id: string) => {
    if (confirm('Are you sure you want to delete this script?')) {
      await storage.deleteScript(id);
      await loadData();
      await syncAndRefreshUserScriptsStatus();
      if (currentScript?.id === id) {
        setCurrentScript(null);
        setActiveTab('scripts');
      }
    }
  };

  const handleDeleteScriptsBulk = async (ids: string[]): Promise<boolean> => {
    if (ids.length === 0) return false;
    if (
      !confirm(
        `Are you sure you want to delete ${ids.length} selected script${ids.length === 1 ? '' : 's'}?`
      )
    ) {
      return false;
    }
    await storage.deleteScriptsBulk(ids);
    await loadData();
    await syncAndRefreshUserScriptsStatus();
    if (currentScript && ids.includes(currentScript.id)) {
      setCurrentScript(null);
      setActiveTab('scripts');
    }
    setImportNotice({
      type: 'success',
      message: `Deleted ${ids.length} script${ids.length === 1 ? '' : 's'}.`,
    });
    return true;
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
    await syncAndRefreshUserScriptsStatus();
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

  const handleExportAllJson = (scriptsToExport: UserScript[]) => {
    if (scriptsToExport.length === 0) return;
    const jsonText = buildScriptsJsonExport(scriptsToExport, extensionVersion || EXTENSION_VERSION);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autobrow-scripts-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setImportNotice({
      type: 'success',
      message: `Exported ${scriptsToExport.length} script${scriptsToExport.length === 1 ? '' : 's'} as JSON.`,
    });
  };

  const handleExportAllZip = (scriptsToExport: UserScript[]) => {
    if (scriptsToExport.length === 0) return;
    const blob = buildScriptsZipBlob(scriptsToExport, extensionVersion || EXTENSION_VERSION);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autobrow-scripts-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    setImportNotice({
      type: 'success',
      message: `Exported ${scriptsToExport.length} script${scriptsToExport.length === 1 ? '' : 's'} as ZIP (.user.js + manifest).`,
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0) return;

    try {
      const inputs = await Promise.all(
        fileList.map(async (f) => {
          if (f.name.toLowerCase().endsWith('.zip')) {
            return { name: f.name, arrayBuffer: await f.arrayBuffer() };
          }
          return { name: f.name, text: await f.text() };
        })
      );

      const parsed = await parseImportedScriptFiles(inputs);
      if (parsed.scripts.length === 0) {
        setImportNotice({
          type: 'error',
          message:
            parsed.errors[0] ||
            'No valid scripts were found in the selected file(s).',
        });
        return;
      }

      const existingScripts = await storage.getScripts();
      const { mergedToSave, addedCount, updatedCount } = mergeImportedScripts(
        existingScripts,
        parsed.scripts
      );

      await storage.saveScriptsBulk(mergedToSave);
      await loadData();
      await syncAndRefreshUserScriptsStatus();

      const parts: string[] = [];
      if (addedCount > 0) parts.push(`${addedCount} added`);
      if (updatedCount > 0) parts.push(`${updatedCount} updated`);
      const warnSuffix = parsed.errors.length > 0 ? ` (${parsed.errors.length} skipped: ${parsed.errors[0]})` : '';
      setImportNotice({
        type: 'success',
        message: `Imported ${mergedToSave.length} script${mergedToSave.length === 1 ? '' : 's'} (${parts.join(', ')})${warnSuffix}.`,
      });

      if (parsed.singleUserJsMode && mergedToSave.length === 1) {
        handleEditScript(mergedToSave[0]);
      }
    } catch (err: any) {
      setImportNotice({
        type: 'error',
        message: 'Failed to import scripts: ' + (err?.message || String(err)),
      });
    }
  };

  const handleSelectTemplate = async (templateCode: string) => {
    const { metadata } = parseUserScript(templateCode);
    const templatedScript: UserScript = {
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      ...metadata,
      code: templateCode,
      enabled: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setCurrentScript(templatedScript);
    setEditorCode(templateCode);
    setActiveTab('editor');
    setTestOutput(null);
  };

  const handleRemixStarterScript = (script: UserScript) => {
    const remixName = script.name.includes('(Remix)') ? script.name : `${script.name} (Remix)`;
    const remixedCode = (script.code || '').replace(script.name, remixName);
    const remixed: UserScript = {
      ...script,
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      name: remixName,
      code: remixedCode,
      enabled: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setCurrentScript(remixed);
    setEditorCode(remixedCode);
    setActiveTab('editor');
    setTestOutput(null);
  };

  const handleExportBackup = async () => {
    const allScripts = await storage.getScripts();
    const profiles = cvProfilesLoaded ? cvProfiles : await storage.getCVProfiles();
    const currentSettings = await storage.getSettings();

    const backup = {
      version: EXTENSION_VERSION,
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

  const visibleScriptCount = useMemo(
    () =>
      scripts.filter((s) => enableStarterScripts || !isStarterTemplateScript(s)).length,
    [scripts, enableStarterScripts]
  );

  const activeScriptCount = useMemo(
    () =>
      scripts.filter(
        (s) => s.enabled && (enableStarterScripts || !isStarterTemplateScript(s))
      ).length,
    [scripts, enableStarterScripts]
  );

  const coreNavItems: NavItem[] = [
    {
      id: 'scripts',
      label: 'Scripts',
      icon: Code,
      iconColor: 'text-indigo-600 dark:text-indigo-400',
      count: visibleScriptCount,
    },
    ...(currentScript
      ? [
          {
            id: 'editor' as NavigationTab,
            label: currentScript.name,
            icon: FileText,
            iconColor: 'text-indigo-600 dark:text-indigo-400',
          },
        ]
      : []),
    {
      id: 'macros',
      label: 'Macros & Flows',
      icon: Workflow,
      iconColor: 'text-indigo-600 dark:text-indigo-400',
    },
    {
      id: 'cv-profiles',
      label: 'CV Profiles',
      icon: User,
      iconColor: 'text-emerald-600 dark:text-emerald-400',
      count: cvProfilesLoaded ? cvProfiles.length : undefined,
    },
    {
      id: 'templates',
      label: 'Templates',
      icon: Sparkles,
      iconColor: 'text-amber-600 dark:text-amber-400',
    },
  ];

  const automationNavItems: NavItem[] = [
    {
      id: 'batch',
      label: 'Batch Pipeline',
      icon: Layers,
      iconColor: 'text-blue-600 dark:text-blue-400',
    },
    {
      id: 'scheduler',
      label: 'Schedules',
      icon: Clock,
      iconColor: 'text-violet-600 dark:text-violet-400',
    },
    {
      id: 'element-blocker',
      label: 'Element Blocker',
      icon: EyeOff,
      iconColor: 'text-rose-600 dark:text-rose-400',
      count: blockedRulesCount,
    },
    {
      id: 'datasets',
      label: 'Datasets',
      icon: Database,
      iconColor: 'text-teal-600 dark:text-teal-400',
    },
  ];

  const advancedNavItems: NavItem[] = [
    {
      id: 'firewall',
      label: 'Firewall',
      icon: ShieldCheck,
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      id: 'vault',
      label: 'Credential Vault',
      icon: KeyRound,
      iconColor: 'text-amber-600 dark:text-amber-400',
    },
    {
      id: 'logs',
      label: 'Console Logs',
      icon: Terminal,
      iconColor: 'text-slate-500 dark:text-slate-400',
    },
    {
      id: 'diagnostics',
      label: 'Diagnostics',
      icon: Activity,
      iconColor: 'text-cyan-600 dark:text-cyan-400',
    },
  ];

  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const isSelected = activeTab === item.id;
    const isEditorTab = item.id === 'editor';

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => navigateTo(item.id)}
        className={`relative w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-all duration-150 cursor-pointer group ${
          isSelected
            ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200 font-semibold'
            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900 font-medium'
        }`}
      >
        {isSelected && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-indigo-600 dark:bg-indigo-400"
          />
        )}
        <div className="flex items-center gap-2.5 truncate min-w-0">
          <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${item.iconColor}`} />
          <span className="truncate">{item.label}</span>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {typeof item.count === 'number' && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-medium ${
                isSelected
                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-200'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.id === 'scripts' ? `${activeScriptCount}/${item.count}` : item.count}
            </span>
          )}
          {isEditorTab && (
            <span
              role="button"
              tabIndex={-1}
              title="Close editor"
              onClick={(e) => {
                e.stopPropagation();
                setCurrentScript(null);
                setActiveTab('scripts');
              }}
              className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-3 h-3" />
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-slate-925 text-slate-900 dark:text-slate-100 font-sans antialiased overflow-hidden select-none">
      {/* Left Navigation Sidebar */}
      <aside className="w-60 bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 flex flex-col h-full min-h-0 flex-shrink-0">
        {/* Brand Header */}
        <div className="px-4 py-3.5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center font-semibold text-white text-xs shadow-xs">
              ⚡
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-semibold text-sm tracking-tight text-slate-900 dark:text-white">
                Autobrow
              </span>
              <button
                type="button"
                onClick={() => {
                  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
                    chrome.storage.local.set({ autobrow_settings_section: 'version-history' });
                  }
                  navigateTo('settings');
                }}
                title="View Version History & Release Notes"
                className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 dark:bg-slate-900 dark:hover:bg-indigo-500/20 dark:text-slate-300 dark:hover:text-indigo-300 font-mono transition-colors cursor-pointer"
              >
                v{extensionVersion}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleGlobalScripts}
            aria-pressed={scriptsEnabled}
            aria-label={scriptsEnabled ? 'Pause all scripts' : 'Enable scripts engine'}
            title={
              scriptsEnabled
                ? 'Scripts Engine: ON — click to pause all scripts'
                : 'Scripts Engine: OFF — no scripts will run'
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 cursor-pointer flex-shrink-0 ${
              scriptsEnabled
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/40 dark:hover:bg-emerald-500/30'
                : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/40 dark:hover:bg-rose-500/30'
            }`}
          >
            <Power className="w-2.5 h-2.5" />
            <span>{scriptsEnabled ? 'On' : 'Off'}</span>
          </button>
        </div>

        {/* Compact Search / Command Menu Trigger */}
        <div className="px-3 pt-3 pb-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => setIsPaletteOpen(true)}
            className="w-full px-2.5 py-1.5 bg-slate-100/80 hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-between text-xs transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Quick search…</span>
            </span>
            <kbd className="text-[11px] font-mono px-1.5 py-0.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-500 dark:text-slate-400">
              Ctrl K
            </kbd>
          </button>
        </div>

        {/* Nav Groups */}
        <nav className="flex-1 overflow-y-auto px-3 py-2.5 space-y-4 min-h-0">
          {/* Core Section */}
          <div className="space-y-0.5">
            <div className="px-2.5 pb-1 ui-section-label">Core</div>
            {coreNavItems.map(renderNavButton)}
          </div>

          {/* Automation Section */}
          <div className="space-y-0.5">
            <div className="px-2.5 pb-1 ui-section-label">Automation</div>
            {automationNavItems.map(renderNavButton)}
          </div>

          {/* Collapsible Advanced Section (collapsed by default) */}
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => setIsAdvancedOpen((prev) => !prev)}
              aria-expanded={isAdvancedOpen}
              className="w-full px-2.5 pb-1 flex items-center justify-between ui-section-label hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <span>Advanced</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${isAdvancedOpen ? 'rotate-180' : ''}`}
              />
            </button>
            <div className="ui-accordion" data-open={isAdvancedOpen ? 'true' : 'false'}>
              <div className="ui-accordion-inner space-y-0.5">
                {advancedNavItems.map(renderNavButton)}
              </div>
            </div>
          </div>
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 flex-shrink-0 bg-white dark:bg-slate-950">
          {/* Google Account Sync Quick Row */}
          <button
            type="button"
            onClick={() => {
              if (typeof chrome !== 'undefined' && chrome.storage?.local) {
                chrome.storage.local.set({ autobrow_settings_section: 'google-cloud-sync' });
              }
              navigateTo('settings');
            }}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-850 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
            title={
              googleUser
                ? `Signed in as ${googleUser.email} — Click to manage Google Sync`
                : 'Sign in with Google to sync all data across PCs'
            }
          >
            {googleUser ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  {googleUser.picture ? (
                    <img
                      src={googleUser.picture}
                      alt=""
                      className="w-4 h-4 rounded-full flex-shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="w-4 h-4 rounded-full bg-indigo-600 text-white text-[10px] font-semibold flex items-center justify-center flex-shrink-0">
                      {(googleUser.name || googleUser.email || 'G')[0].toUpperCase()}
                    </span>
                  )}
                  <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {googleUser.email}
                  </span>
                </div>
                <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" title="Cloud Sync Active" />
              </>
            ) : (
              <>
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300 font-medium">
                  <Cloud className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
                  <span>Sign in with Google</span>
                </span>
                <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">Sync</span>
              </>
            )}
          </button>

          {renderNavButton({
            id: 'settings',
            label: 'Settings',
            icon: Settings,
            iconColor: 'text-slate-500 dark:text-slate-400',
          })}

          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => handleNewScript()}
              className="flex-1 ui-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Script</span>
            </button>

            <button
              type="button"
              onClick={() => handleToggleTheme(theme === 'light' ? 'dark' : 'light')}
              title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
              className="p-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-600 dark:text-slate-300 transition-colors flex-shrink-0 cursor-pointer"
            >
              {theme === 'light' ? (
                <Sun className="w-4 h-4 text-amber-500" />
              ) : (
                <Moon className="w-4 h-4 text-indigo-400" />
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-full bg-slate-50 dark:bg-slate-925 overflow-hidden min-w-0">
        <Suspense fallback={<TabLoading />}>
          <div key={activeTab} className="flex-1 h-full min-h-0 flex flex-col ui-fade-in">
          {activeTab === 'scripts' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <ScriptList
                scripts={scripts}
                enableStarterScripts={enableStarterScripts}
                userScriptsStatus={userScriptsStatus}
                importNotice={importNotice}
                onDismissImportNotice={() => setImportNotice(null)}
                onRetrySyncUserScripts={syncAndRefreshUserScriptsStatus}
                onEditScript={handleEditScript}
                onNewScript={() => handleNewScript()}
                onToggleScript={handleToggleScript}
                onToggleScriptsBulk={handleToggleScriptsBulk}
                onDeleteScript={handleDeleteScript}
                onDeleteScriptsBulk={handleDeleteScriptsBulk}
                onDuplicateScript={handleDuplicateScript}
                onRemixScript={handleRemixStarterScript}
                onOpenSettings={() => navigateTo('settings')}
                onExportScript={handleExportScript}
                onExportAllJson={handleExportAllJson}
                onExportAllZip={handleExportAllZip}
                onImportFile={handleImportFile}
              />
            </div>
          )}

          {activeTab === 'editor' && currentScript && (
            <div className="flex flex-col h-full min-w-0">
              {/* Compact Editor Top Bar */}
              <div className="px-4 py-2.5 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 flex-shrink-0 min-w-0">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('scripts')}
                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors flex-shrink-0 cursor-pointer"
                    title="Back to Scripts list"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white tracking-tight flex items-center gap-2 truncate">
                      <span className="truncate">{currentScript.name}</span>
                      <span className="ui-badge-indigo font-mono flex-shrink-0">
                        {currentScript.runAt}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                      {currentScript.matches.join(', ')}
                    </div>
                  </div>
                </div>

                {/* Security Status & Action Controls */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  {securityReport.warnings.length > 0 ? (
                    <div
                      className="ui-badge-amber py-1 px-2"
                      title={securityReport.warnings.map((w) => `L${w.line}: ${w.message}`).join('\n')}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{securityReport.warnings.length} Advisory</span>
                    </div>
                  ) : (
                    <div className="ui-badge-emerald py-1 px-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Verified</span>
                    </div>
                  )}

                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 hidden lg:inline-block">
                    Ctrl+S · Ctrl+Enter
                  </span>

                  {saveAlert && (
                    <span className="ui-badge-emerald py-1 px-2.5">
                      <Check className="w-3 h-3" /> Saved
                    </span>
                  )}

                  <label
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none"
                    title="Enable or disable automatic execution on matching pages"
                  >
                    <input
                      type="checkbox"
                      checked={currentScript.enabled}
                      onChange={(e) =>
                        setCurrentScript((prev) =>
                          prev ? { ...prev, enabled: e.target.checked } : prev
                        )
                      }
                      className="accent-indigo-600 rounded h-3.5 w-3.5 cursor-pointer"
                    />
                    <span>{currentScript.enabled ? 'Enabled' : 'Disabled'}</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleRunTest}
                    title="Execute script directly on the active browser tab (Ctrl+Enter)"
                    className="ui-btn-secondary"
                  >
                    <Play className="w-3 h-3 fill-current text-indigo-600 dark:text-indigo-400" />
                    <span>Test in Tab</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveEditor}
                    className="ui-btn-primary"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </div>

              {/* Test Run Drawer (if test is active) */}
              {testOutput && (
                <div
                  className={`px-4 py-2 border-b text-xs flex items-center justify-between ${
                    testOutput.status === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200 font-medium'
                      : testOutput.status === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-200 font-medium'
                      : 'bg-indigo-50 border-indigo-200 text-indigo-800 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-200 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold uppercase text-[11px] tracking-wider">Test:</span>
                    <span>{testOutput.message}</span>
                    {testOutput.durationMs !== undefined && (
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {testOutput.durationMs}ms
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setTestOutput(null)}
                    className="text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white text-xs underline font-medium cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* CodeMirror Editor Area */}
              <div className="flex-1 overflow-hidden p-3 bg-slate-100 dark:bg-slate-925">
                <CodeEditor code={editorCode} onChange={setEditorCode} />
              </div>
            </div>
          )}

          {activeTab === 'cv-profiles' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <CVProfileManager profiles={cvProfiles} onProfilesUpdated={loadCVProfiles} />
            </div>
          )}

          {activeTab === 'macros' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <MacroStudio onConvertToScript={handleSelectTemplate} />
            </div>
          )}

          {activeTab === 'batch' && (
            <div className="flex-1 h-full overflow-hidden min-w-0">
              <BatchOrchestrator scripts={scripts} />
            </div>
          )}

          {activeTab === 'scheduler' && (
            <div className="flex-1 h-full overflow-hidden min-w-0">
              <TaskScheduler scripts={scripts} />
            </div>
          )}

          {activeTab === 'element-blocker' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <ElementBlockerManager onRulesCountChange={setBlockedRulesCount} />
            </div>
          )}

          {activeTab === 'datasets' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <ScrapedDataInspector />
            </div>
          )}

          {activeTab === 'firewall' && (
            <div className="flex-1 h-full overflow-hidden min-w-0">
              <SecurityFirewall scripts={scripts} onRefreshScripts={loadData} />
            </div>
          )}

          {activeTab === 'diagnostics' && (
            <div className="flex-1 h-full overflow-hidden min-w-0">
              <SystemDiagnostics />
            </div>
          )}

          {activeTab === 'vault' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <VaultManager />
            </div>
          )}

          {activeTab === 'templates' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <TemplateLibrary onSelectTemplate={handleSelectTemplate} />
            </div>
          )}

          {activeTab === 'logs' && (
            <div className="flex-1 h-full overflow-hidden p-5 md:p-6 min-w-0">
              <LogsViewer />
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="flex-1 h-full overflow-y-auto p-5 md:p-6 min-w-0">
              <SettingsView
                onSettingsChanged={(updated) => {
                  setEnableStarterScripts(Boolean(updated.enableStarterScripts));
                  loadData();
                }}
              />
            </div>
          )}
          </div>
        </Suspense>
      </main>

      {/* On-Demand Lazy Command Palette (Ctrl+K) */}
      {isPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            isOpen={isPaletteOpen}
            onClose={() => setIsPaletteOpen(false)}
            onNavigate={(tab) => navigateTo(tab)}
            scripts={scripts}
            onSelectScript={(script) => handleEditScript(script)}
            onNewScript={() => handleNewScript()}
            onExportBackup={handleExportBackup}
          />
        </Suspense>
      )}
    </div>
  );
}
