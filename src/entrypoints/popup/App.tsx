import React, { useEffect, useMemo, useState } from 'react';
import { storage, isStarterTemplateScript } from '../../utils/storage';
import { doesScriptMatchUrl, isHiptTargetUrl } from '../../utils/matcher';
import { doesBlockRuleMatchUrl, isBlockableUrl } from '../../utils/element-blocker';
import { ElementBlockRule, UserScript } from '../../types/script';
import {
  executeTabScript,
  queryTabs,
  sendRuntimeMessage,
  sendTabMessage,
  storageLocalSet,
} from '../../utils/webext';
import { getExtensionVersion } from '../../utils/version';
import { GoogleDriveSyncEngine, GoogleUserProfile } from '../../utils/automation-modules/google-drive-sync';
import {
  Settings,
  Plus,
  Sparkles,
  ExternalLink,
  Check,
  Crosshair,
  Globe,
  EyeOff,
  ShieldCheck,
  ShieldAlert,
  CircleDot,
  Square,
  Sun,
  Moon,
  Play,
  FileSpreadsheet,
  Code,
  ChevronRight,
  ChevronDown,
  Cloud,
  RefreshCw,
  ZoomIn,
  Building2,
} from 'lucide-react';

function isExcelScript(script: UserScript): boolean {
  const lowerName = (script.name || '').toLowerCase();
  return (
    script.id === 'script-chatgpt-excel-batch' ||
    lowerName.includes('excel') ||
    lowerName.includes('knowsights') ||
    Boolean(script.code?.includes('autobrow-excel-hud'))
  );
}

function getScriptBadge(script: UserScript): 'HUD' | 'CV' | 'UTIL' | null {
  if (isExcelScript(script)) return 'HUD';
  if (script.id === 'script-hard-refresh' || script.id === 'script-zoom-profiles') return 'UTIL';
  const lowerName = (script.name || '').toLowerCase();
  if (script.id === 'script-cv-autofill' || lowerName.includes('cv') || lowerName.includes('autofill')) {
    return 'CV';
  }
  return null;
}

export default function PopupApp() {
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('light');
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [currentHost, setCurrentHost] = useState<string>('');
  const [currentTabId, setCurrentTabId] = useState<number | null>(null);
  const [scripts, setScripts] = useState<UserScript[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [stealthActive, setStealthActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedActionsCount, setRecordedActionsCount] = useState(0);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [enableStarterScripts, setEnableStarterScripts] = useState(false);
  const [enableHardRefreshWidget, setEnableHardRefreshWidget] = useState(false);
  const [enableZoomProfileWidget, setEnableZoomProfileWidget] = useState(false);
  const [enableElementBlocker, setEnableElementBlocker] = useState(true);
  const [blockedRules, setBlockedRules] = useState<ElementBlockRule[]>([]);
  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(null);
  const extensionVersion = useMemo(() => getExtensionVersion(), []);

  useEffect(() => {
    loadData();
  }, []);

  function applyTheme(newTheme: 'light' | 'dark' | 'system') {
    const isDark =
      newTheme === 'dark' ||
      (newTheme === 'system' &&
        typeof window !== 'undefined' &&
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

  async function handleToggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    applyTheme(next);
    await storage.saveSettings({ theme: next });
  }

  async function loadData() {
    const [tabs, allScripts, settings, googleCfg, blockerRules] = await Promise.all([
      queryTabs({ active: true, currentWindow: true }),
      storage.getScripts(),
      storage.getSettings(),
      GoogleDriveSyncEngine.getConfig(),
      storage.getElementBlockRules(),
    ]);

    const activeTheme = settings?.theme || 'light';
    setTheme(activeTheme);
    applyTheme(activeTheme);
    setEnableStarterScripts(Boolean(settings?.enableStarterScripts));
    setEnableHardRefreshWidget(Boolean(settings?.enableHardRefreshWidget));
    setEnableZoomProfileWidget(Boolean(settings?.enableZoomProfileWidget));
    setEnableElementBlocker(settings?.enableElementBlocker !== false);
    setBlockedRules(blockerRules);
    setGoogleUser(googleCfg?.signedIn && googleCfg.user ? googleCfg.user : null);
    setScripts(allScripts);

    const tab = tabs[0];
    if (tab?.id && tab.url) {
      setCurrentTabId(tab.id);
      setCurrentUrl(tab.url);
      try {
        setCurrentHost(new URL(tab.url).hostname || tab.url);
      } catch {
        setCurrentHost(tab.url);
      }

      const recRes = await sendTabMessage(tab.id, { type: 'GET_RECORDER_STATUS' });
      if (recRes) {
        setIsRecording(!!recRes.isRecording);
        setRecordedActionsCount(recRes.actionsCount || 0);
      }
    }
  }

  const matchingScripts = useMemo(() => {
    if (!currentUrl || scripts.length === 0) return [];
    const matched = scripts.filter(
      (s) =>
        (enableStarterScripts || !isStarterTemplateScript(s)) &&
        doesScriptMatchUrl(s, currentUrl)
    );
    return matched.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const aExcel = isExcelScript(a);
      const bExcel = isExcelScript(b);
      if (aExcel !== bExcel) return aExcel ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [currentUrl, scripts, enableStarterScripts]);

  const activeCount = useMemo(
    () => matchingScripts.filter((s) => s.enabled).length,
    [matchingScripts]
  );

  const hasExcelScript = useMemo(
    () => matchingScripts.some(isExcelScript),
    [matchingScripts]
  );

  const isOnHiptSite = useMemo(
    () => isHiptTargetUrl(currentUrl),
    [currentUrl]
  );

  const matchedBlockedCount = useMemo(
    () => blockedRules.filter((r) => r.enabled && doesBlockRuleMatchUrl(r, currentUrl)).length,
    [blockedRules, currentUrl]
  );

  async function handleToggleScript(script: UserScript) {
    const updated = !script.enabled;
    await storage.toggleScript(script.id, updated);
    setScripts((prev) =>
      prev.map((s) => (s.id === script.id ? { ...s, enabled: updated } : s))
    );

    sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });

    if (updated && currentTabId) {
      sendTabMessage(currentTabId, { type: 'EXECUTE_SCRIPT_NOW', script: { ...script, enabled: true } });
    }

    flashMessage(`"${script.name}" ${updated ? 'enabled' : 'disabled'}`);
  }

  async function handleRunScriptNow(script: UserScript) {
    if (!currentTabId) return;

    if (isExcelScript(script)) {
      handleLaunchExcelRunner();
      return;
    }

    const res = await sendTabMessage(currentTabId, { type: 'EXECUTE_SCRIPT_NOW', script });
    if (!res) {
      flashMessage('Cannot run on protected browser page');
    } else {
      flashMessage(`Ran "${script.name}"`);
    }
  }

  async function handleLaunchExcelRunner() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, { type: 'MOUNT_EXCEL_RUNNER' });
    if (!res) {
      flashMessage('Cannot access page: try reloading tab first');
    } else {
      flashMessage('Excel Batch HUD launched');
    }
  }

  async function handleLaunchHiptHud() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, { type: 'MOUNT_HIPT_HUD' });
    if (!res) {
      flashMessage('Cannot access page: try reloading tab first');
    } else {
      flashMessage('HIPT Property HUD launched');
    }
  }

  async function handleTriggerAutofill() {
    if (!currentTabId) return;
    setIsProcessing(true);

    const response = await sendTabMessage(currentTabId, { type: 'EXECUTE_AUTOFILL_NOW' });
    setIsProcessing(false);
    if (!response) {
      flashMessage('Cannot autofill on this protected page');
    } else if (response?.report) {
      const count = response.report.filledCount;
      flashMessage(count > 0 ? `Autofilled ${count} fields` : 'No matching empty inputs found');
    } else {
      flashMessage('Autofill finished');
    }
  }

  async function handlePickElement() {
    let targetTabId = currentTabId;
    if (!targetTabId) {
      const [tab] = await queryTabs({ active: true, currentWindow: true });
      if (tab?.id) targetTabId = tab.id;
    }
    if (!targetTabId) {
      flashMessage('No active tab found');
      return;
    }

    const res = await sendTabMessage(targetTabId, { type: 'START_ELEMENT_PICKER' });
    if (!res) {
      flashMessage('Cannot inspect selector on this page');
      return;
    }
    if (res?.selector) {
      flashMessage(`Copied: ${res.selector}`);
    }
    window.close();
  }

  async function handleDismissOverlays() {
    if (!currentTabId) return;

    const response = await sendTabMessage(currentTabId, { type: 'DISMISS_OVERLAYS_NOW' });
    if (!response) {
      flashMessage('Cannot access this protected tab');
    } else if (response?.dismissedCount > 0) {
      flashMessage(`Dismissed ${response.dismissedCount} banners`);
    } else {
      flashMessage('No blocking banners detected');
    }
  }

  async function handleApplyStealth() {
    if (!currentTabId) return;

    const response = await sendTabMessage(currentTabId, { type: 'APPLY_STEALTH' });
    if (!response) {
      flashMessage('Cannot apply stealth on this tab');
    } else if (response?.applied) {
      setStealthActive(true);
      flashMessage('Stealth enabled on this tab');
    } else {
      setStealthActive(true);
      flashMessage('Stealth already active on this tab');
    }
  }

  async function handleStartRecording() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, { type: 'START_RECORDING_FLOW' });
    if (!res) {
      flashMessage('Cannot record on this protected page');
    } else if (res?.started) {
      setIsRecording(true);
      flashMessage('Recording started');
      setTimeout(() => window.close(), 450);
    }
  }

  async function handleHardRefreshNow() {
    if (!currentTabId) return;
    const res = await sendRuntimeMessage({ type: 'HARD_REFRESH_TAB', tabId: currentTabId });
    flashMessage(res?.success ? 'Hard reloading tab…' : 'Cannot reload protected page');
  }

  async function handleOpenZoomProfiles() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, {
      type: 'MOUNT_UTILITY_WIDGETS',
      hardRefresh: enableHardRefreshWidget,
      zoomProfiles: true,
      openZoomPopover: true,
    });
    if (!res) {
      flashMessage('Cannot open Zoom Profiles on protected page');
    } else {
      flashMessage('Zoom Profiles opened on tab');
      setTimeout(() => window.close(), 350);
    }
  }

  async function handleToggleHardRefreshWidget() {
    const next = !enableHardRefreshWidget;
    setEnableHardRefreshWidget(next);
    await storage.saveSettings({ enableHardRefreshWidget: next });
    if (currentTabId) {
      sendTabMessage(currentTabId, {
        type: 'MOUNT_UTILITY_WIDGETS',
        hardRefresh: next,
        zoomProfiles: enableZoomProfileWidget,
      });
    }
    flashMessage(`Hard Refresh icon ${next ? 'enabled on all URLs' : 'hidden'}`);
  }

  async function handleToggleZoomProfileWidget() {
    const next = !enableZoomProfileWidget;
    setEnableZoomProfileWidget(next);
    await storage.saveSettings({ enableZoomProfileWidget: next });
    if (currentTabId) {
      sendTabMessage(currentTabId, {
        type: 'MOUNT_UTILITY_WIDGETS',
        hardRefresh: enableHardRefreshWidget,
        zoomProfiles: next,
      });
    }
    flashMessage(`Zoom Profiles icon ${next ? 'enabled on all URLs' : 'hidden'}`);
  }

  async function handleStartElementBlockerPicker() {
    let targetTabId = currentTabId;
    let targetUrl = currentUrl;
    if (!targetTabId || !targetUrl) {
      const [tab] = await queryTabs({ active: true, currentWindow: true });
      if (tab?.id) targetTabId = targetTabId || tab.id;
      if (tab?.url) targetUrl = targetUrl || tab.url;
    }
    if (!targetTabId) {
      flashMessage('No active tab found');
      return;
    }
    if (targetUrl && !isBlockableUrl(targetUrl)) {
      flashMessage('Browser system/store pages cannot be modified');
      return;
    }

    let lastError = '';
    try {
      const directRes = await executeTabScript(targetTabId, {
        files: ['element-blocker-picker.js'],
      });
      const first = Array.isArray(directRes) ? (directRes[0] as any)?.result : undefined;
      if (directRes !== null && first?.mounted !== false) {
        window.close();
        return;
      }
      if (first?.error) lastError = first.error;
    } catch (err: any) {
      lastError = err?.message || '';
    }

    const res = await sendRuntimeMessage({
      type: 'INJECT_ELEMENT_BLOCKER_PICKER',
      tabId: targetTabId,
    });
    if (res?.success) {
      window.close();
      return;
    }
    if (res?.error) lastError = res.error;

    const tabRes = await sendTabMessage(targetTabId, { type: 'START_ELEMENT_BLOCKER_PICKER' });
    if (tabRes?.success) {
      window.close();
      return;
    }

    flashMessage(lastError || 'Cannot block elements on this page');
  }

  async function handleToggleElementBlocker() {
    const next = !enableElementBlocker;
    setEnableElementBlocker(next);
    await storage.saveSettings({ enableElementBlocker: next });
    flashMessage(next ? 'Visual Element Blocker enabled' : 'Visual Element Blocker paused');
  }

  async function handleStopRecording() {
    if (!currentTabId) return;
    setIsProcessing(true);
    const res = await sendTabMessage(currentTabId, { type: 'STOP_RECORDING_FLOW' });
    setIsProcessing(false);
    if (!res) {
      flashMessage('Error communicating with page');
    } else if (res?.code) {
      setIsRecording(false);
      await sendRuntimeMessage({
        type: 'FINISH_RECORDING_SESSION',
        scriptCode: res.code,
        actions: res.actions,
        macroWorkflow: res.macroWorkflow,
      });
      flashMessage('Flow saved — opening editor');
      setTimeout(() => window.close(), 450);
    } else {
      flashMessage('No actions captured');
    }
  }

  function openDashboard(view?: string, matchDomain?: string, settingsSection?: string) {
    if (typeof chrome !== 'undefined') {
      const open = () => {
        if (chrome.tabs?.create) {
          chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
        } else if (chrome.runtime?.openOptionsPage) {
          chrome.runtime.openOptionsPage();
        }
      };

      const payload: Record<string, any> = {};
      if (view) payload.autobrow_open_tab = view;
      if (matchDomain) payload.autobrow_new_script_match = `*://${matchDomain}/*`;
      if (settingsSection) payload.autobrow_settings_section = settingsSection;

      if (Object.keys(payload).length > 0) {
        storageLocalSet(payload).then(open);
      } else {
        open();
      }
    }
  }

  function flashMessage(msg: string) {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3200);
  }

  const rowActionBtn =
    'px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 dark:text-slate-200 dark:border-slate-700 transition-colors flex-shrink-0 cursor-pointer';

  return (
    <div className="flex flex-col max-h-[580px] bg-slate-50 dark:bg-slate-925 text-slate-900 dark:text-slate-100 select-none font-sans min-w-0">
      {/* Compact Header (46px) */}
      <header className="h-[46px] px-3.5 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-6 h-6 rounded-md bg-indigo-600 flex items-center justify-center text-white text-xs font-semibold shadow-xs flex-shrink-0">
            ⚡
          </div>
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 flex-shrink-0">
              Autobrow
            </span>
            <button
              type="button"
              onClick={() => openDashboard('settings', undefined, 'version-history')}
              title="View Version History"
              className="text-[10px] font-mono text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 transition-colors cursor-pointer flex-shrink-0"
            >
              v{extensionVersion}
            </button>
            <span className="text-slate-300 dark:text-slate-700 text-xs">/</span>
            <span
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate"
              title={currentUrl}
            >
              <Globe className="w-3 h-3 text-slate-400 dark:text-slate-400 flex-shrink-0" />
              <span className="truncate">{currentHost || 'Browser Page'}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <span
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
            title={`${activeCount} active script${activeCount === 1 ? '' : 's'} on this page`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                activeCount > 0 ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'
              }`}
            />
            <span>{activeCount} active</span>
          </span>

          <button
            type="button"
            onClick={handleToggleTheme}
            title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
          >
            {theme === 'light' ? (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-indigo-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => openDashboard()}
            title="Open Full Dashboard"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Transient Status Toast */}
      {statusMessage && (
        <div className="mx-3 mt-2 px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200 text-xs rounded-lg flex items-center gap-1.5 font-medium flex-shrink-0">
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {/* Main Scrollable Area */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-3 min-h-0">
        {/* Section 1: Matched Site Scripts */}
        <section className="space-y-1.5">
          <div className="px-1 flex items-center justify-between">
            <span className="ui-section-label">On this page</span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {matchingScripts.length}
            </span>
          </div>

          <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {matchingScripts.length === 0 ? (
              <div className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 truncate">
                  No scripts for{' '}
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {currentHost || 'this site'}
                  </span>
                </span>
                {currentHost && (
                  <button
                    type="button"
                    onClick={() => openDashboard('editor', currentHost)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex-shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Create</span>
                  </button>
                )}
              </div>
            ) : (
              matchingScripts.map((script) => {
                const badge = getScriptBadge(script);
                const RowIcon =
                  script.id === 'script-hard-refresh'
                    ? RefreshCw
                    : script.id === 'script-zoom-profiles'
                    ? ZoomIn
                    : badge === 'HUD'
                    ? FileSpreadsheet
                    : badge === 'CV'
                    ? Sparkles
                    : Code;
                return (
                  <div
                    key={script.id}
                    className={`px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850 ${
                      !script.enabled ? 'opacity-75 hover:opacity-100' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                          script.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      />
                      <RowIcon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 flex-shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate"
                            title={script.name}
                          >
                            {script.name}
                          </span>
                          {badge && (
                            <span className="ui-badge-indigo !px-1.5 !py-0 font-mono flex-shrink-0">
                              {badge}
                            </span>
                          )}
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex-shrink-0">
                            v{script.version}
                          </span>
                        </div>
                        {script.description && (
                          <div
                            className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4 mt-0.5"
                            title={script.description}
                          >
                            {script.description}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRunScriptNow(script)}
                        title={
                          badge === 'HUD'
                            ? 'Launch Excel Batch HUD on this page'
                            : `Run "${script.name}" now`
                        }
                        className={rowActionBtn}
                      >
                        <Play className="w-2.5 h-2.5 fill-current text-indigo-600 dark:text-indigo-400" />
                        <span>{badge === 'HUD' ? 'Launch' : 'Run'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleScript(script)}
                        aria-label={`Toggle ${script.name}`}
                        title={script.enabled ? 'Disable script' : 'Enable script'}
                        className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                          script.enabled
                            ? 'bg-indigo-600 dark:bg-indigo-500'
                            : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition duration-150 ${
                            script.enabled ? 'translate-x-3' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Section 2: Built-in Automations (Unified Script-Row Style) */}
        <section className="space-y-1.5">
          <div className="px-1 flex items-center justify-between">
            <span className="ui-section-label">Automations</span>
          </div>

          <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {/* HIPT Property HUD Launcher Row */}
            <div
              className={`px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                isOnHiptSite
                  ? 'bg-emerald-50/70 dark:bg-emerald-500/10 hover:bg-emerald-50 dark:hover:bg-emerald-500/15'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-850'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    isOnHiptSite ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      HIPT Property HUD
                    </span>
                    <span className="ui-badge-indigo !px-1.5 !py-0 font-mono">
                      HIPT
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4 mt-0.5">
                    Single static fill &amp; Bulk Excel property units
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLaunchHiptHud}
                title="Launch HIPT Property HUD on this page"
                className={rowActionBtn}
              >
                <Play className="w-2.5 h-2.5 fill-current text-emerald-600 dark:text-emerald-400" />
                <span>Launch</span>
              </button>
            </div>

            {/* Excel Batch HUD Launcher Row (only shown when not already listed in matched scripts) */}
            {!hasExcelScript && (
              <div className="px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 flex-shrink-0" />
                  <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        Excel Batch HUD
                      </span>
                      <span className="ui-badge-indigo !px-1.5 !py-0 font-mono">
                        HUD
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4 mt-0.5">
                      Run up to 500 spreadsheet rows on demand
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => openDashboard('settings', undefined, 'excel-hud-settings')}
                    title="Configure target websites & auto-load behavior"
                    className="p-1 text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
                  >
                    <Settings className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleLaunchExcelRunner}
                    title="Mount the Excel Batch Automation HUD on this page"
                    className={rowActionBtn}
                  >
                    <Play className="w-2.5 h-2.5 fill-current text-indigo-600 dark:text-indigo-400" />
                    <span>Launch</span>
                  </button>
                </div>
              </div>
            )}

            {/* Record Web Flow Row */}
            <div
              className={`px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                isRecording
                  ? 'bg-rose-50/80 dark:bg-rose-500/10'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-850'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    isRecording ? 'bg-rose-500 animate-pulse' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                {isRecording ? (
                  <Square className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 fill-current animate-pulse flex-shrink-0" />
                ) : (
                  <CircleDot className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 flex-shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    Record Web Flow
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4 mt-0.5">
                    {isRecording
                      ? `Recording · ${recordedActionsCount} step${recordedActionsCount === 1 ? '' : 's'}`
                      : 'Capture clicks & inputs'}
                  </div>
                </div>
              </div>
              {isRecording ? (
                <button
                  type="button"
                  onClick={handleStopRecording}
                  disabled={isProcessing}
                  className="px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 bg-rose-600 hover:bg-rose-500 text-white transition-colors flex-shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>{isProcessing ? 'Saving…' : 'Stop'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartRecording}
                  className={rowActionBtn}
                >
                  <CircleDot className="w-2.5 h-2.5 text-rose-500 dark:text-rose-400" />
                  <span>Record</span>
                </button>
              )}
            </div>

            {/* Smart Autofill Row */}
            <div className="px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600 flex-shrink-0" />
                <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    Smart Autofill
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4 mt-0.5">
                    Fill forms from CV profile
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleTriggerAutofill}
                disabled={isProcessing}
                className={`${rowActionBtn} disabled:opacity-50`}
              >
                <Sparkles className="w-2.5 h-2.5 text-indigo-600 dark:text-indigo-400" />
                <span>{isProcessing ? 'Filling…' : 'Fill'}</span>
              </button>
            </div>

            {/* Tiny Floating Page Icons: Hard Refresh (All URLs) */}
            <div className="px-3 py-2 flex items-center justify-between gap-2 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    enableHardRefreshWidget ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                <RefreshCw className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    Hard Refresh Icon
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4">
                    Bypass cache on all URLs
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleHardRefreshNow}
                  title="Hard Refresh active tab now (bypasses cache)"
                  className={rowActionBtn}
                >
                  <RefreshCw className="w-2.5 h-2.5 text-sky-600 dark:text-sky-400" />
                  <span>Reload</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleHardRefreshWidget}
                  aria-label="Toggle Hard Refresh Floating Mini-Icon"
                  title={enableHardRefreshWidget ? 'Hide floating icon' : 'Show tiny floating icon on all URLs'}
                  className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                    enableHardRefreshWidget
                      ? 'bg-indigo-600 dark:bg-indigo-500'
                      : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition duration-150 ${
                      enableHardRefreshWidget ? 'translate-x-3' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Tiny Floating Page Icons: Per-URL Zoom Profiles */}
            <div className="px-3 py-2 flex items-center justify-between gap-2 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    enableZoomProfileWidget ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                <ZoomIn className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    Per-URL Zoom Profiles
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4">
                    Individual zoom &amp; profiles per URL
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleOpenZoomProfiles}
                  title="Open Per-URL Zoom Profile manager on active tab"
                  className={rowActionBtn}
                >
                  <ZoomIn className="w-2.5 h-2.5 text-violet-600 dark:text-violet-400" />
                  <span>Zoom</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleZoomProfileWidget}
                  aria-label="Toggle Per-URL Zoom Profiles Floating Mini-Icon"
                  title={enableZoomProfileWidget ? 'Hide floating zoom icon' : 'Show tiny floating zoom icon on all URLs'}
                  className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                    enableZoomProfileWidget
                      ? 'bg-indigo-600 dark:bg-indigo-500'
                      : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition duration-150 ${
                      enableZoomProfileWidget ? 'translate-x-3' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Visual Element Blocker Row */}
            <div className="px-3 py-2 flex items-center justify-between gap-2 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    enableElementBlocker ? 'bg-rose-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                <EyeOff className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      Element Blocker
                    </span>
                    {blockedRules.length > 0 && (
                      <span className="px-1.5 py-0 rounded-full text-[10px] font-mono bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                        {matchedBlockedCount > 0 ? `${matchedBlockedCount} here` : `${blockedRules.length}`}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-4">
                    Pick &amp; hide visual page elements
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => openDashboard('element-blocker')}
                  title="Manage blocked elements"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
                >
                  <Settings className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={handleStartElementBlockerPicker}
                  title="Pick a visual element on this page to block"
                  className={rowActionBtn}
                >
                  <Crosshair className="w-2.5 h-2.5 text-rose-600 dark:text-rose-400" />
                  <span>Pick</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleElementBlocker}
                  aria-label="Toggle Visual Element Blocker"
                  title={enableElementBlocker ? 'Pause Element Blocker' : 'Enable Element Blocker'}
                  className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                    enableElementBlocker
                      ? 'bg-rose-600 dark:bg-rose-500'
                      : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition duration-150 ${
                      enableElementBlocker ? 'translate-x-3' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Collapsible Infrequent Utilities (On Demand) */}
        <section className="space-y-1.5">
          <button
            type="button"
            onClick={() => setMoreToolsOpen((prev) => !prev)}
            className="w-full px-1 py-0.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <span>More tools</span>
              {stealthActive && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Stealth mode active" />
              )}
            </span>
            {moreToolsOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {moreToolsOpen && (
            <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={handleDismissOverlays}
                className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <EyeOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Dismiss Banners</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Clean DOM</span>
              </button>

              <button
                type="button"
                onClick={handleApplyStealth}
                className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <ShieldAlert
                    className={`w-3.5 h-3.5 ${
                      stealthActive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-indigo-600 dark:text-indigo-400'
                    }`}
                  />
                  <span>Stealth Mode</span>
                </span>
                {stealthActive ? (
                  <span className="ui-badge-emerald !py-0 rounded-full">Active</span>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Enable</span>
                )}
              </button>

              <button
                type="button"
                onClick={handlePickElement}
                className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <Crosshair className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Copy CSS Selector</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Pick selector</span>
              </button>

              <button
                type="button"
                onClick={() => openDashboard('firewall')}
                className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Firewall &amp; Defense</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Inspect</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Minimal Footer Bar (38px) */}
      <footer className="h-[38px] px-3 bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-shrink-0">
        {currentHost ? (
          <button
            type="button"
            onClick={() => openDashboard('editor', currentHost)}
            className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>New Script</span>
          </button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => openDashboard('settings', undefined, 'google-cloud-sync')}
            title={
              googleUser
                ? `Signed in as ${googleUser.email} — Click to manage Google Sync`
                : 'Sign in with Google to sync scripts & settings across PCs'
            }
            className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer max-w-[140px]"
          >
            {googleUser ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
                <span className="truncate">{googleUser.email.split('@')[0]}</span>
              </>
            ) : (
              <>
                <Cloud className="w-3 h-3 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
                <span>Sign in</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => openDashboard()}
            className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <span>Dashboard</span>
            <ExternalLink className="w-3 h-3 text-slate-400 dark:text-slate-400" />
          </button>
        </div>
      </footer>
    </div>
  );
}
