import React, { useEffect, useMemo, useRef, useState } from 'react';
import { storage, isStarterTemplateScript } from '../../utils/storage';
import {
  doesScriptMatchUrl,
  isExcelBatchTargetUrl,
  isHiptTargetUrl,
} from '../../utils/matcher';
import { doesBlockRuleMatchUrl, isBlockableUrl } from '../../utils/element-blocker';
import { ElementBlockRule, UserScript } from '../../types/script';
import {
  executeTabScript,
  focusWindow,
  queryTabs,
  sendRuntimeMessage,
  sendTabMessage,
  storageLocalSet,
  updateTabActive,
} from '../../utils/webext';
import { getExtensionVersion } from '../../utils/version';
import {
  clampZoomPercent,
  loadZoomProfilesConfig,
  normalizeUrlForScope,
  removeZoomRule,
  resolveZoomForUrl,
  saveZoomProfilesConfig,
  upsertZoomRule,
  ZoomProfilesConfig,
} from '../../utils/automation-modules/page-utilities';
import {
  Settings,
  Plus,
  Sparkles,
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
  RotateCw,
  ZoomIn,
  Building2,
  Minus,
  X,
  Clock,
  Power,
} from 'lucide-react';

interface SyncUserSummary {
  email: string;
  name?: string;
}

function isExcelScript(script: UserScript): boolean {
  const lowerName = (script.name || '').toLowerCase();
  return (
    script.id === 'script-chatgpt-excel-batch' ||
    lowerName.includes('excel') ||
    lowerName.includes('knowsights') ||
    Boolean(script.code?.includes('autobrow-excel-hud'))
  );
}

function getScriptBadge(script: UserScript): 'HUD' | 'CV' | 'REC' | null {
  if (isExcelScript(script)) return 'HUD';
  if (
    script.namespace === 'autobrow.recorded' ||
    (script.tags || []).includes('recorded') ||
    Boolean(script.macroWorkflowId)
  ) {
    return 'REC';
  }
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
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [stealthActive, setStealthActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedActionsCount, setRecordedActionsCount] = useState(0);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [enableStarterScripts, setEnableStarterScripts] = useState(false);
  const [scriptsEnabled, setScriptsEnabled] = useState(true);
  const [excelUrlPatterns, setExcelUrlPatterns] = useState<string[] | undefined>(undefined);
  const [enableElementBlocker, setEnableElementBlocker] = useState(true);
  const [blockedRules, setBlockedRules] = useState<ElementBlockRule[]>([]);
  const [zoomConfig, setZoomConfig] = useState<ZoomProfilesConfig>({ profiles: [], rules: [] });
  const [tabZoomPercent, setTabZoomPercent] = useState<number>(100);
  const [googleUser, setGoogleUser] = useState<SyncUserSummary | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const extensionVersion = useMemo(() => getExtensionVersion(), []);

  useEffect(() => {
    loadData();
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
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
    // Fast parallel storage read (zero GoogleDriveSyncEngine bundle import for instant paint)
    const [tabs, allScripts, settings, googleCfg, blockerRules, zCfg] = await Promise.all([
      queryTabs({ active: true, currentWindow: true }),
      storage.getScripts(),
      storage.getSettings(),
      storage.get<any>('autobrow_google_sync_config', null),
      storage.getElementBlockRules(),
      loadZoomProfilesConfig(),
    ]);

    const activeTheme = settings?.theme || 'light';
    setTheme(activeTheme);
    applyTheme(activeTheme);
    setEnableStarterScripts(Boolean(settings?.enableStarterScripts));
    setScriptsEnabled(settings?.scriptsEnabled !== false);
    setExcelUrlPatterns(settings?.excelBatchUrlPatterns);
    setEnableElementBlocker(settings?.enableElementBlocker !== false);
    setBlockedRules(blockerRules);
    setZoomConfig(zCfg);
    setGoogleUser(
      googleCfg?.signedIn && googleCfg?.user?.email
        ? { email: googleCfg.user.email, name: googleCfg.user.name }
        : null
    );
    setScripts(allScripts);

    const tab = tabs[0];
    if (tab?.id && tab.url) {
      setCurrentTabId(tab.id);
      setCurrentUrl(tab.url);
      try {
        setCurrentHost(new URL(tab.url).host || new URL(tab.url).hostname || tab.url);
      } catch {
        setCurrentHost(tab.url);
      }

      const matchedZoom = resolveZoomForUrl(tab.url, zCfg);
      if (matchedZoom) {
        setTabZoomPercent(matchedZoom.zoomPercent);
      }

      // Non-blocking background queries so first paint is never delayed by tab IPC
      if (!matchedZoom) {
        sendRuntimeMessage<{ zoomFactor?: number | null }>({
          type: 'GET_TAB_ZOOM',
          tabId: tab.id,
        }).then((zRes) => {
          if (typeof zRes?.zoomFactor === 'number') {
            setTabZoomPercent(clampZoomPercent(zRes.zoomFactor * 100));
          }
        });
      }

      sendTabMessage(tab.id, { type: 'GET_RECORDER_STATUS' }).then((recRes) => {
        if (recRes) {
          setIsRecording(!!recRes.isRecording);
          setRecordedActionsCount(recRes.actionsCount || 0);
        }
      });
    }
  }

  const matchingScripts = useMemo(() => {
    if (!currentUrl || scripts.length === 0) return [];
    const matched = scripts.filter(
      (s) =>
        s.id !== 'script-hard-refresh' &&
        s.id !== 'script-zoom-profiles' &&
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

  const isOnHiptSite = useMemo(() => isHiptTargetUrl(currentUrl), [currentUrl]);
  const isOnExcelSite = useMemo(
    () => isExcelBatchTargetUrl(currentUrl, true, excelUrlPatterns),
    [currentUrl, excelUrlPatterns]
  );
  const showExcelHudRow = isOnExcelSite && !hasExcelScript;
  const isHttpPage = useMemo(() => /^https?:\/\//i.test(currentUrl), [currentUrl]);

  const matchedZoomRule = useMemo(
    () => (currentUrl ? resolveZoomForUrl(currentUrl, zoomConfig) : null),
    [currentUrl, zoomConfig]
  );

  const matchedBlockedCount = useMemo(
    () => blockedRules.filter((r) => r.enabled && doesBlockRuleMatchUrl(r, currentUrl)).length,
    [blockedRules, currentUrl]
  );

  async function handleToggleScript(script: UserScript) {
    const updated = !script.enabled;
    await storage.toggleScript(script.id, updated);
    setScripts((prev) =>
      prev.map((s) =>
        s.id === script.id
          ? { ...s, enabled: updated, stateUpdatedAt: Date.now(), updatedAt: Date.now() }
          : s
      )
    );

    sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });

    if (updated && currentTabId) {
      sendTabMessage(currentTabId, {
        type: 'EXECUTE_SCRIPT_NOW',
        script: { ...script, enabled: true },
      });
    }
  }

  async function handleToggleGlobalScripts() {
    const next = !scriptsEnabled;
    setScriptsEnabled(next);
    await storage.saveSettings({ scriptsEnabled: next });
    sendRuntimeMessage({ type: 'BROADCAST_SCRIPTS_ENABLED', enabled: next });
    flashMessage(next ? 'Scripts engine enabled' : 'Scripts engine paused');
  }

  async function handleRunScriptNow(script: UserScript) {
    if (!currentTabId) return;
    if (!scriptsEnabled) {
      flashMessage('Scripts engine is turned off');
      return;
    }

    if (isExcelScript(script)) {
      handleLaunchExcelRunner();
      return;
    }

    const res = await sendTabMessage(currentTabId, { type: 'EXECUTE_SCRIPT_NOW', script });
    if (!res) {
      flashMessage('Cannot run on protected page');
    } else if (res.error) {
      flashMessage(res.error);
    } else {
      flashMessage(`Ran "${script.name}"`);
    }
  }

  async function handleOpenScriptInEditor(scriptId: string) {
    await storageLocalSet({ autobrow_open_script_id: scriptId });
    await openOrFocusOptionsPage();
    window.close();
  }

  async function handleLaunchExcelRunner() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, { type: 'MOUNT_EXCEL_RUNNER' });
    if (!res) {
      flashMessage('Reload tab to launch HUD');
    } else {
      window.close();
    }
  }

  async function handleLaunchHiptHud() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, { type: 'MOUNT_HIPT_HUD' });
    if (!res) {
      flashMessage('Reload tab to launch HUD');
    } else {
      window.close();
    }
  }

  async function handleTriggerAutofill() {
    if (!currentTabId) return;
    setIsProcessing(true);

    const response = await sendTabMessage(currentTabId, { type: 'EXECUTE_AUTOFILL_NOW' });
    setIsProcessing(false);
    if (!response) {
      flashMessage('Cannot autofill on this page');
    } else if (response?.report) {
      const count = response.report.filledCount;
      flashMessage(count > 0 ? `Filled ${count} fields` : 'No matching fields found');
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
      flashMessage('Cannot inspect this page');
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
      flashMessage('Cannot access this page');
    } else if (response?.dismissedCount > 0) {
      flashMessage(`Dismissed ${response.dismissedCount} banners`);
    } else {
      flashMessage('No banners detected');
    }
  }

  async function handleApplyStealth() {
    if (!currentTabId) return;

    const response = await sendTabMessage(currentTabId, { type: 'APPLY_STEALTH' });
    if (!response) {
      flashMessage('Cannot apply on this tab');
    } else if (response?.applied) {
      setStealthActive(true);
      flashMessage('Stealth active');
    } else {
      setStealthActive(true);
      flashMessage('Stealth already active');
    }
  }

  async function handleStartRecording() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, { type: 'START_RECORDING_FLOW' });
    if (!res) {
      flashMessage('Cannot record on this page');
    } else if (res?.started) {
      setIsRecording(true);
      setTimeout(() => window.close(), 300);
    }
  }

  async function handleHardRefreshNow() {
    if (!currentTabId || !isHttpPage) return;
    setIsRefreshing(true);
    const res = await sendRuntimeMessage({ type: 'HARD_REFRESH_TAB', tabId: currentTabId });
    setTimeout(() => setIsRefreshing(false), 500);
    if (!res?.success) {
      flashMessage('Cannot reload protected page');
    }
  }

  async function handleStepZoom(delta: number) {
    if (!currentUrl || !isHttpPage) return;
    const nextPct = clampZoomPercent(tabZoomPercent + delta);
    const pattern = normalizeUrlForScope(currentUrl, 'domain');
    const nextConfig = upsertZoomRule(zoomConfig, {
      scope: 'domain',
      pattern,
      zoomPercent: nextPct,
    });
    setZoomConfig(nextConfig);
    setTabZoomPercent(nextPct);
    await saveZoomProfilesConfig(nextConfig);
    if (currentTabId) {
      await sendRuntimeMessage({
        type: 'SET_TAB_ZOOM',
        tabId: currentTabId,
        zoomFactor: nextPct / 100,
      });
      sendTabMessage(currentTabId, {
        type: 'MOUNT_UTILITY_WIDGETS',
        hardRefresh: false,
        zoomProfiles: true,
      });
    }
  }

  async function handleResetSiteZoom() {
    if (!matchedZoomRule) return;
    const nextConfig = removeZoomRule(zoomConfig, matchedZoomRule.rule.id);
    setZoomConfig(nextConfig);
    setTabZoomPercent(100);
    await saveZoomProfilesConfig(nextConfig);
    if (currentTabId) {
      await sendRuntimeMessage({
        type: 'SET_TAB_ZOOM',
        tabId: currentTabId,
        zoomFactor: 1.0,
      });
      sendTabMessage(currentTabId, {
        type: 'MOUNT_UTILITY_WIDGETS',
        hardRefresh: false,
        zoomProfiles: false,
      });
    }
  }

  async function handleOpenZoomPopoverOnPage() {
    if (!currentTabId || !isHttpPage) return;
    const res = await sendTabMessage(currentTabId, {
      type: 'MOUNT_UTILITY_WIDGETS',
      hardRefresh: false,
      zoomProfiles: true,
      openZoomPopover: true,
    });
    if (!res) {
      flashMessage('Cannot open zoom manager here');
    } else {
      window.close();
    }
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
      flashMessage('Protected page cannot be modified');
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

    flashMessage(lastError || 'Cannot block elements here');
  }

  async function handleToggleElementBlocker() {
    const next = !enableElementBlocker;
    setEnableElementBlocker(next);
    await storage.saveSettings({ enableElementBlocker: next });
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
      setTimeout(() => window.close(), 300);
    } else {
      flashMessage('No actions captured');
    }
  }

  async function openOrFocusOptionsPage() {
    if (typeof chrome === 'undefined') return;
    const optionsUrl = chrome.runtime.getURL('options.html');
    try {
      const existingTabs = await queryTabs({});
      const match = existingTabs.find(
        (t) => t?.id && typeof t.url === 'string' && t.url.startsWith(optionsUrl)
      );
      if (match?.id) {
        await updateTabActive(match.id);
        if (typeof match.windowId === 'number') {
          await focusWindow(match.windowId);
        }
        return;
      }
    } catch {}

    if (chrome.tabs?.create) {
      chrome.tabs.create({ url: optionsUrl });
    } else if (chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    }
  }

  function openDashboard(view?: string, matchDomain?: string, settingsSection?: string) {
    if (typeof chrome !== 'undefined') {
      const payload: Record<string, any> = {};
      if (view) payload.autobrow_open_tab = view;
      if (matchDomain) payload.autobrow_new_script_match = `*://${matchDomain}/*`;
      if (settingsSection) payload.autobrow_settings_section = settingsSection;

      if (Object.keys(payload).length > 0) {
        storageLocalSet(payload).then(() => openOrFocusOptionsPage());
      } else {
        openOrFocusOptionsPage();
      }
    }
  }

  function flashMessage(msg: string) {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setStatusMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setStatusMessage(null);
    }, 2800);
  }

  return (
    <div className="w-[360px] flex flex-col max-h-[560px] bg-slate-50 dark:bg-slate-925 text-slate-900 dark:text-slate-50 select-none font-sans min-w-0">
      {/* Sleek Header (54px) — Larger Brand + Version Below + Schedules & Settings */}
      <header className="h-[54px] px-3.5 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-sm font-bold shadow-xs flex-shrink-0">
            ⚡
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[15px] font-bold tracking-tight leading-none text-slate-900 dark:text-white flex-shrink-0">
                Autobrow
              </span>
              <span className="text-slate-300 dark:text-slate-600 text-xs leading-none">/</span>
              <span
                className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-200 font-mono truncate leading-none"
                title={currentUrl}
              >
                <Globe className="w-3 h-3 text-slate-400 dark:text-slate-300 flex-shrink-0" />
                <span className="truncate">{currentHost || 'Tab'}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => openDashboard('settings', undefined, 'version-history')}
              title={`v${extensionVersion} — View Version History`}
              className="self-start text-[10.5px] font-mono leading-tight text-slate-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer mt-0.5"
            >
              v{extensionVersion}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => openDashboard('scheduler')}
            title="Scheduled Automations"
            aria-label="Scheduled Automations"
            className="w-8 h-8 inline-flex items-center justify-center text-slate-600 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <Clock className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleToggleTheme}
            title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
            className="w-8 h-8 inline-flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            {theme === 'light' ? (
              <Sun className="w-4 h-4 text-amber-500" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-300" />
            )}
          </button>

          <button
            type="button"
            onClick={() => openDashboard()}
            title="Open Settings & Dashboard"
            aria-label="Open Settings & Dashboard"
            className="w-8 h-8 inline-flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Transient Feedback Toast (only for actions/errors, never for script toggles) */}
      {statusMessage && (
        <div className="ui-fade-in mx-3.5 mt-2.5 px-3 py-2 bg-indigo-50 border border-indigo-200 text-indigo-800 dark:bg-indigo-500/20 dark:border-indigo-400/40 dark:text-indigo-100 text-xs rounded-xl flex items-center gap-2 font-medium flex-shrink-0 shadow-xs">
          <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-300 flex-shrink-0" />
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 min-h-0">
        {/* Scripts Matching This Page (Prominent Soft New Script Pill) */}
        <section className="space-y-1.5">
          <div className="px-0.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-200">
                On this page
              </span>
              <span
                className={`text-[11px] font-mono font-semibold tabular-nums px-1.5 py-0.5 rounded-full leading-none ${
                  scriptsEnabled && activeCount > 0
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/30'
                    : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600/80'
                }`}
              >
                {scriptsEnabled ? activeCount : 0}/{matchingScripts.length}
              </span>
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
                className={`h-[19px] inline-flex items-center gap-1 px-1.5 rounded-full text-[10px] font-semibold border transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 cursor-pointer ${
                  scriptsEnabled
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/40 dark:hover:bg-emerald-500/30'
                    : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/40 dark:hover:bg-rose-500/30'
                }`}
              >
                <Power className="w-2.5 h-2.5" />
                {!scriptsEnabled && <span>Off</span>}
              </button>
            </div>

            {currentHost && (
              <button
                type="button"
                onClick={() => openDashboard('editor', currentHost)}
                title={`Create new script for ${currentHost}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-100 dark:border-indigo-400/40 dark:hover:bg-indigo-500 dark:hover:text-white shadow-xs transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Script</span>
              </button>
            )}
          </div>

          <div
            className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden shadow-xs transition-opacity ${
              scriptsEnabled ? '' : 'opacity-60'
            }`}
          >
            {matchingScripts.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                No scripts configured for this URL
              </div>
            ) : (
              matchingScripts.map((script) => {
                const badge = getScriptBadge(script);
                const isRec = badge === 'REC';
                const IconComp =
                  badge === 'HUD'
                    ? FileSpreadsheet
                    : badge === 'CV'
                    ? Sparkles
                    : Code;
                const chipClass = script.enabled
                  ? isRec
                    ? 'bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white dark:bg-rose-500/25 dark:text-rose-300 dark:hover:bg-rose-500 dark:hover:text-white'
                    : 'bg-indigo-500/15 text-indigo-600 hover:bg-indigo-600 hover:text-white dark:bg-indigo-500/25 dark:text-indigo-200 dark:hover:bg-indigo-500 dark:hover:text-white'
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-700 hover:text-white dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-600 dark:hover:text-white';

                return (
                  <div
                    key={script.id}
                    className={`px-2.5 py-2 flex items-center justify-between gap-2.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70 ${
                      script.enabled ? 'bg-indigo-50/20 dark:bg-indigo-500/[0.06]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => handleOpenScriptInEditor(script.id)}
                        title={`Edit "${script.name}" code`}
                        aria-label={`Edit ${script.name}`}
                        className={`w-7 h-7 rounded-lg inline-flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer ${chipClass}`}
                      >
                        <IconComp className="w-4 h-4" />
                      </button>

                      <span
                        className={`text-[13px] font-medium truncate flex-1 ${
                          script.enabled
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                        title={`${script.name} (v${script.version})`}
                      >
                        {script.name}
                      </span>

                      {badge === 'REC' && (
                        <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 dark:bg-rose-500/25 dark:text-rose-200 flex-shrink-0">
                          REC
                        </span>
                      )}
                      {badge === 'HUD' && (
                        <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-200 flex-shrink-0">
                          HUD
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRunScriptNow(script)}
                        disabled={!scriptsEnabled}
                        title={
                          !scriptsEnabled
                            ? 'Scripts engine is turned off'
                            : badge === 'HUD'
                            ? 'Launch Excel HUD'
                            : `Run "${script.name}"`
                        }
                        aria-label={`Run ${script.name}`}
                        className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-slate-100 hover:bg-indigo-600 text-indigo-600 hover:text-white dark:bg-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-500 dark:hover:text-white transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleScript(script)}
                        aria-label={`Toggle ${script.name}`}
                        title={script.enabled ? 'Disable script' : 'Enable script'}
                        className={`relative inline-flex h-[18px] w-8 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                          script.enabled
                            ? 'bg-emerald-500 dark:bg-emerald-500'
                            : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-150 ${
                            script.enabled ? 'translate-x-3.5' : 'translate-x-0'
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

        {/* Quick Actions: Record | Smart Fill | Reload in ONE 3-Button Row */}
        <section className="grid grid-cols-3 gap-2">
          {isRecording ? (
            <button
              type="button"
              onClick={handleStopRecording}
              disabled={isProcessing}
              className="h-9 px-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all duration-150 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current animate-pulse flex-shrink-0" />
              <span className="truncate">{isProcessing ? 'Saving…' : `Stop (${recordedActionsCount})`}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartRecording}
              className="h-9 px-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-500/15 border border-slate-200 dark:border-slate-700/80 hover:border-rose-300 dark:hover:border-rose-400/40 text-slate-900 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all duration-150 active:scale-[0.97] cursor-pointer"
            >
              <CircleDot className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 flex-shrink-0" />
              <span className="truncate">Record</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleTriggerAutofill}
            disabled={isProcessing}
            className="h-9 px-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-400/40 text-slate-900 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all duration-150 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-300 flex-shrink-0" />
            <span className="truncate">{isProcessing ? 'Filling…' : 'Smart Fill'}</span>
          </button>

          <button
            type="button"
            onClick={handleHardRefreshNow}
            disabled={!isHttpPage}
            title="Hard Refresh active tab (bypass cache)"
            className="h-9 px-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-sky-50 dark:hover:bg-sky-500/15 border border-slate-200 dark:border-slate-700/80 hover:border-sky-300 dark:hover:border-sky-400/40 text-slate-900 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all duration-150 active:scale-[0.97] disabled:opacity-40 cursor-pointer"
          >
            <RotateCw className={`w-3.5 h-3.5 text-sky-600 dark:text-sky-300 flex-shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span className="truncate">Reload</span>
          </button>
        </section>

        {/* Domain-Scoped HUD Launchers (ONLY rendered on their target sites) */}
        {(isOnHiptSite || showExcelHudRow) && (
          <section className="space-y-1.5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden shadow-xs">
              {isOnHiptSite && (
                <div className="px-2.5 py-2 flex items-center justify-between gap-2.5 bg-emerald-50/70 dark:bg-emerald-500/15 transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex-shrink-0">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <span className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                      HIPT Property HUD
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleLaunchHiptHud}
                    title="Launch HIPT Property HUD"
                    aria-label="Launch HIPT Property HUD"
                    className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer flex-shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                  </button>
                </div>
              )}

              {showExcelHudRow && (
                <div className="px-2.5 py-2 flex items-center justify-between gap-2.5 bg-indigo-50/50 dark:bg-indigo-500/15 transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-indigo-500/20 text-indigo-700 dark:text-indigo-200 flex-shrink-0">
                      <FileSpreadsheet className="w-4 h-4" />
                    </span>
                    <span className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                      Excel Batch HUD
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => openDashboard('settings', undefined, 'excel-hud-settings')}
                      title="Configure Excel HUD URLs"
                      className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-200 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleLaunchExcelRunner}
                      title="Launch Excel Batch HUD"
                      aria-label="Launch Excel Batch HUD"
                      className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Stacked 2-Column Controls: Site Zoom | Element Blocker */}
        <section className="grid grid-cols-2 gap-2">
          {/* Site Zoom Card */}
          <div
            className={`p-2.5 rounded-xl border shadow-xs flex flex-col gap-2 transition-all duration-150 ${
              matchedZoomRule
                ? 'bg-violet-50/70 border-violet-200 hover:border-violet-300 dark:bg-violet-500/15 dark:border-violet-400/40 dark:hover:border-violet-400/60'
                : 'bg-white border-slate-200 hover:border-slate-300 dark:bg-slate-900 dark:border-slate-700/80 dark:hover:border-slate-600'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={handleOpenZoomPopoverOnPage}
                  disabled={!isHttpPage}
                  title="Open per-URL zoom profiles manager on this tab"
                  className={`w-6 h-6 rounded-md inline-flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                    matchedZoomRule
                      ? 'bg-violet-500/20 text-violet-700 hover:bg-violet-600 hover:text-white dark:bg-violet-500/30 dark:text-violet-200'
                      : 'bg-slate-100 text-slate-600 hover:bg-violet-600 hover:text-white dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  Site Zoom
                </span>
              </div>
              {matchedZoomRule && (
                <button
                  type="button"
                  onClick={handleResetSiteZoom}
                  title="Reset custom zoom rule"
                  aria-label="Reset custom zoom"
                  className="w-5 h-5 rounded inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-slate-200 dark:hover:bg-rose-500/20 transition-colors cursor-pointer flex-shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => handleStepZoom(-5)}
                disabled={!isHttpPage}
                title="Zoom out 5%"
                aria-label="Zoom out"
                className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white transition-all duration-150 active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span
                className={`text-[13px] font-bold font-mono tabular-nums tracking-tight ${
                  matchedZoomRule
                    ? 'text-violet-700 dark:text-violet-200'
                    : 'text-slate-900 dark:text-white'
                }`}
                title={matchedZoomRule ? `Custom zoom (${matchedZoomRule.rule.scope})` : 'Default browser zoom'}
              >
                {tabZoomPercent}%
              </span>
              <button
                type="button"
                onClick={() => handleStepZoom(5)}
                disabled={!isHttpPage}
                title="Zoom in 5%"
                aria-label="Zoom in"
                className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white transition-all duration-150 active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Element Blocker Card */}
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 hover:border-slate-300 dark:border-slate-700/80 dark:hover:border-slate-600 shadow-xs flex flex-col gap-2 transition-colors">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => openDashboard('element-blocker')}
                  title="Manage blocked elements"
                  className={`w-6 h-6 rounded-md inline-flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer ${
                    enableElementBlocker
                      ? 'bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white dark:bg-rose-500/25 dark:text-rose-300'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-700 hover:text-white dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  Blocker
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleElementBlocker}
                aria-label="Toggle Visual Element Blocker"
                title={enableElementBlocker ? 'Pause Element Blocker' : 'Enable Element Blocker'}
                className={`relative inline-flex h-[18px] w-8 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                  enableElementBlocker ? 'bg-rose-500' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-150 ${
                    enableElementBlocker ? 'translate-x-3.5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={handleStartElementBlockerPicker}
              title="Pick a visual element to hide"
              aria-label="Pick element to block"
              className="w-full h-7 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-rose-600 text-rose-600 hover:text-white dark:bg-slate-800 dark:text-rose-200 dark:hover:bg-rose-500 dark:hover:text-white transition-all duration-150 active:scale-[0.97] cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 flex-shrink-0" />
              <span>Pick</span>
              {blockedRules.length > 0 && (
                <span className="px-1 py-0 rounded text-[10px] font-mono bg-white/80 text-rose-700 dark:bg-rose-500/30 dark:text-rose-100">
                  {matchedBlockedCount > 0 ? matchedBlockedCount : blockedRules.length}
                </span>
              )}
            </button>
          </div>
        </section>

        {/* Collapsible Utilities */}
        <section className="space-y-1.5">
          <button
            type="button"
            onClick={() => setMoreToolsOpen((prev) => !prev)}
            aria-expanded={moreToolsOpen}
            className="w-full px-0.5 py-0.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <span>More tools</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${moreToolsOpen ? 'rotate-180' : ''}`}
            />
          </button>

          <div className="ui-accordion" data-open={moreToolsOpen ? 'true' : 'false'}>
            <div className="ui-accordion-inner">
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden shadow-xs">
                <button
                  type="button"
                  onClick={() => openDashboard('scheduler')}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Clock className="w-4 h-4 text-indigo-500 dark:text-indigo-300" />
                  <span>Scheduled Tasks</span>
                </button>

                <button
                  type="button"
                  onClick={handleDismissOverlays}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <EyeOff className="w-4 h-4 text-amber-500 dark:text-amber-300" />
                  <span>Dismiss Banners</span>
                </button>

                <button
                  type="button"
                  onClick={handleApplyStealth}
                  className="w-full px-3 py-2 flex items-center justify-between text-[13px] font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldAlert
                      className={`w-4 h-4 ${
                        stealthActive ? 'text-emerald-500 dark:text-emerald-300' : 'text-indigo-500 dark:text-indigo-300'
                      }`}
                    />
                    <span>Stealth Mode</span>
                  </span>
                  {stealthActive && (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
                      Active
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handlePickElement}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Crosshair className="w-4 h-4 text-indigo-500 dark:text-indigo-300" />
                  <span>Copy CSS Selector</span>
                </button>

                <button
                  type="button"
                  onClick={() => openDashboard('firewall')}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-[13px] font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-emerald-300" />
                  <span>Firewall &amp; Defense</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Ultra-slim Status Footer */}
      <footer className="h-[34px] px-3.5 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 flex-shrink-0">
        <span className="text-[11px] text-slate-600 dark:text-slate-200 font-medium inline-flex items-center gap-1.5 truncate">
          {!scriptsEnabled ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 flex-shrink-0" />
              <span className="text-rose-600 dark:text-rose-300 truncate">Scripts engine paused</span>
            </>
          ) : activeCount > 0 ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
              <span className="truncate">{activeCount} active on this page</span>
            </>
          ) : (
            <span>Ready</span>
          )}
        </span>

        <button
          type="button"
          onClick={() => openDashboard('settings', undefined, 'google-cloud-sync')}
          title={
            googleUser
              ? `Signed in as ${googleUser.email}`
              : 'Sign in with Google Sync'
          }
          className="px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer max-w-[175px]"
        >
          <Cloud
            className={`w-3.5 h-3.5 flex-shrink-0 ${
              googleUser ? 'text-emerald-500 dark:text-emerald-300' : 'text-indigo-500 dark:text-indigo-300'
            }`}
          />
          <span className="truncate">
            {googleUser ? googleUser.email.split('@')[0] : 'Google Sync'}
          </span>
        </button>
      </footer>
    </div>
  );
}
