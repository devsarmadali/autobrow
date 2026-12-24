import React, { useEffect, useMemo, useState } from 'react';
import { storage, isStarterTemplateScript } from '../../utils/storage';
import { doesScriptMatchUrl, isHiptTargetUrl } from '../../utils/matcher';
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
import { GoogleDriveSyncEngine, GoogleUserProfile } from '../../utils/automation-modules/google-drive-sync';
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
  RotateCw,
  ZoomIn,
  Building2,
  Minus,
  X,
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
  const [enableElementBlocker, setEnableElementBlocker] = useState(true);
  const [blockedRules, setBlockedRules] = useState<ElementBlockRule[]>([]);
  const [zoomConfig, setZoomConfig] = useState<ZoomProfilesConfig>({ profiles: [], rules: [] });
  const [tabZoomPercent, setTabZoomPercent] = useState<number>(100);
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
    const [tabs, allScripts, settings, googleCfg, blockerRules, zCfg] = await Promise.all([
      queryTabs({ active: true, currentWindow: true }),
      storage.getScripts(),
      storage.getSettings(),
      GoogleDriveSyncEngine.getConfig(),
      storage.getElementBlockRules(),
      loadZoomProfilesConfig(),
    ]);

    const activeTheme = settings?.theme || 'light';
    setTheme(activeTheme);
    applyTheme(activeTheme);
    setEnableStarterScripts(Boolean(settings?.enableStarterScripts));
    setEnableElementBlocker(settings?.enableElementBlocker !== false);
    setBlockedRules(blockerRules);
    setZoomConfig(zCfg);
    setGoogleUser(googleCfg?.signedIn && googleCfg.user ? googleCfg.user : null);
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
      } else {
        const zRes = await sendRuntimeMessage<{ zoomFactor?: number | null }>({
          type: 'GET_TAB_ZOOM',
          tabId: tab.id,
        });
        if (typeof zRes?.zoomFactor === 'number') {
          setTabZoomPercent(clampZoomPercent(zRes.zoomFactor * 100));
        } else {
          setTabZoomPercent(100);
        }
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
    // Silent update: no banner log message on script enable/disable.
  }

  async function handleRunScriptNow(script: UserScript) {
    if (!currentTabId) return;

    if (isExcelScript(script)) {
      handleLaunchExcelRunner();
      return;
    }

    const res = await sendTabMessage(currentTabId, { type: 'EXECUTE_SCRIPT_NOW', script });
    if (!res) {
      flashMessage('Cannot run on protected page');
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
      flashMessage('Excel Batch HUD launched');
    }
  }

  async function handleLaunchHiptHud() {
    if (!currentTabId) return;
    const res = await sendTabMessage(currentTabId, { type: 'MOUNT_HIPT_HUD' });
    if (!res) {
      flashMessage('Reload tab to launch HUD');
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
      setTimeout(() => window.close(), 350);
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
      setTimeout(() => window.close(), 350);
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
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 2800);
  }

  return (
    <div className="w-[348px] flex flex-col max-h-[540px] bg-slate-50 dark:bg-slate-925 text-slate-900 dark:text-slate-100 select-none font-sans min-w-0">
      {/* Sleek Minimal Header (44px) with Prominent Hard Refresh Icon */}
      <header className="h-[44px] px-3 bg-white dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-[11px] font-bold shadow-xs flex-shrink-0">
            ⚡
          </div>
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[13px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 flex-shrink-0">
              Autobrow
            </span>
            <button
              type="button"
              onClick={() => openDashboard('settings', undefined, 'version-history')}
              title={`v${extensionVersion} — Version History`}
              className="text-[10px] font-mono text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer flex-shrink-0"
            >
              v{extensionVersion}
            </button>
            <span className="text-slate-300 dark:text-slate-700 text-xs">/</span>
            <span
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate"
              title={currentUrl}
            >
              <Globe className="w-3 h-3 text-slate-400 flex-shrink-0" />
              <span className="truncate">{currentHost || 'Tab'}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {/* Always-enabled prominent Hard Refresh button */}
          <button
            type="button"
            onClick={handleHardRefreshNow}
            disabled={!isHttpPage}
            title="Hard Refresh active tab (bypass cache)"
            aria-label="Hard Refresh active tab"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center bg-sky-50 text-sky-600 hover:bg-sky-100 hover:text-sky-700 border border-sky-200/70 dark:bg-sky-500/15 dark:text-sky-400 dark:border-sky-500/30 dark:hover:bg-sky-500/25 transition-colors disabled:opacity-40 cursor-pointer"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleToggleTheme}
            title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
            className="w-7 h-7 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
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
            className="w-7 h-7 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Transient Feedback Toast (only for actions/errors, never for script toggles) */}
      {statusMessage && (
        <div className="mx-3 mt-2 px-2.5 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-800 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-200 text-[11px] rounded-lg flex items-center gap-1.5 font-medium flex-shrink-0">
          <Check className="w-3 h-3 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2.5 min-h-0">
        {/* Scripts Matching This Page (Single-line, No Subtitles, No Leading Dots) */}
        <section className="space-y-1">
          <div className="px-0.5 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              On this page
            </span>
            <span
              className={`text-[10px] font-mono tabular-nums px-1.5 py-0 rounded-full ${
                activeCount > 0
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {activeCount}/{matchingScripts.length}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden shadow-xs">
            {matchingScripts.length === 0 ? (
              <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 dark:text-slate-500 truncate">
                  No scripts on this URL
                </span>
                {currentHost && (
                  <button
                    type="button"
                    onClick={() => openDashboard('editor', currentHost)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex-shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>New</span>
                  </button>
                )}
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
                    ? 'bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white dark:bg-rose-500/20 dark:text-rose-400 dark:hover:bg-rose-500 dark:hover:text-white'
                    : 'bg-indigo-500/15 text-indigo-600 hover:bg-indigo-600 hover:text-white dark:bg-indigo-500/20 dark:text-indigo-400 dark:hover:bg-indigo-500 dark:hover:text-white'
                  : 'bg-slate-100 text-slate-400 hover:bg-slate-700 hover:text-white dark:bg-slate-800 dark:text-slate-500 dark:hover:bg-slate-600 dark:hover:text-white';

                return (
                  <div
                    key={script.id}
                    className={`px-2 py-1.5 flex items-center justify-between gap-2 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-850/70 ${
                      script.enabled ? 'bg-indigo-50/20 dark:bg-indigo-500/[0.03]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {/* Clickable code icon navigates directly to this script's editor */}
                      <button
                        type="button"
                        onClick={() => handleOpenScriptInEditor(script.id)}
                        title={`Edit "${script.name}" code`}
                        aria-label={`Edit ${script.name}`}
                        className={`w-6 h-6 rounded-lg inline-flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer ${chipClass}`}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                      </button>

                      <span
                        className={`text-xs font-medium truncate flex-1 ${
                          script.enabled
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                        title={`${script.name} (v${script.version})`}
                      >
                        {script.name}
                      </span>

                      {badge === 'REC' && (
                        <span className="text-[9px] font-mono font-semibold px-1 py-0 rounded bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300 flex-shrink-0">
                          REC
                        </span>
                      )}
                      {badge === 'HUD' && (
                        <span className="text-[9px] font-mono font-semibold px-1 py-0 rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300 flex-shrink-0">
                          HUD
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {/* Icon-only Run button */}
                      <button
                        type="button"
                        onClick={() => handleRunScriptNow(script)}
                        title={badge === 'HUD' ? 'Launch Excel HUD' : `Run "${script.name}"`}
                        aria-label={`Run ${script.name}`}
                        className="w-6 h-6 rounded-lg inline-flex items-center justify-center bg-slate-100 hover:bg-indigo-600 text-indigo-600 hover:text-white dark:bg-slate-800 dark:text-indigo-400 dark:hover:bg-indigo-500 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleScript(script)}
                        aria-label={`Toggle ${script.name}`}
                        title={script.enabled ? 'Disable script' : 'Enable script'}
                        className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                          script.enabled
                            ? 'bg-emerald-500 dark:bg-emerald-500'
                            : 'bg-slate-200 dark:bg-slate-700'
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

        {/* Quick Actions: Record Flow + Smart Fill stacked in ONE row */}
        <section className="grid grid-cols-2 gap-1.5">
          {isRecording ? (
            <button
              type="button"
              onClick={handleStopRecording}
              disabled={isProcessing}
              className="h-8 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current animate-pulse" />
              <span>{isProcessing ? 'Saving…' : `Stop (${recordedActionsCount})`}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartRecording}
              className="h-8 px-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-slate-200/80 dark:border-slate-800 hover:border-rose-200 dark:hover:border-rose-500/30 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <CircleDot className="w-3.5 h-3.5 text-rose-500 flex-shrink-0" />
              <span>Record Flow</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleTriggerAutofill}
            disabled={isProcessing}
            className="h-8 px-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-500/30 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
            <span>{isProcessing ? 'Filling…' : 'Smart Fill'}</span>
          </button>
        </section>

        {/* Compact Single-Line Modules (Zero Subtitles, Zero Leading Dots) */}
        <section className="space-y-1">
          <div className="px-0.5 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Modules
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden shadow-xs">
            {/* HIPT Property HUD */}
            <div
              className={`px-2 py-1.5 flex items-center justify-between gap-2 transition-colors ${
                isOnHiptSite
                  ? 'bg-emerald-50/60 dark:bg-emerald-500/10'
                  : 'hover:bg-slate-50/80 dark:hover:bg-slate-850/70'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className={`w-6 h-6 rounded-lg inline-flex items-center justify-center flex-shrink-0 ${
                    isOnHiptSite
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                </span>
                <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  HIPT Property HUD
                </span>
              </div>
              <button
                type="button"
                onClick={handleLaunchHiptHud}
                title="Launch HIPT Property HUD"
                className="w-6 h-6 rounded-lg inline-flex items-center justify-center bg-slate-100 hover:bg-emerald-600 text-emerald-600 hover:text-white dark:bg-slate-800 dark:text-emerald-400 dark:hover:bg-emerald-500 dark:hover:text-white transition-colors cursor-pointer flex-shrink-0"
              >
                <Play className="w-3 h-3 fill-current" />
              </button>
            </div>

            {/* Excel Batch HUD */}
            {!hasExcelScript && (
              <div className="px-2 py-1.5 flex items-center justify-between gap-2 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-850/70">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="w-6 h-6 rounded-lg inline-flex items-center justify-center bg-indigo-500/15 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400 flex-shrink-0">
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                  </span>
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    Excel Batch HUD
                  </span>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => openDashboard('settings', undefined, 'excel-hud-settings')}
                    title="Configure Excel HUD URLs"
                    className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Settings className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleLaunchExcelRunner}
                    title="Launch Excel Batch HUD"
                    className="w-6 h-6 rounded-lg inline-flex items-center justify-center bg-slate-100 hover:bg-indigo-600 text-indigo-600 hover:text-white dark:bg-slate-800 dark:text-indigo-400 dark:hover:bg-indigo-500 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" />
                  </button>
                </div>
              </div>
            )}

            {/* Sleek Inline Site Zoom Control (Activates ONLY for URLs with custom zoom) */}
            <div
              className={`px-2 py-1.5 flex items-center justify-between gap-2 transition-colors ${
                matchedZoomRule
                  ? 'bg-violet-50/50 dark:bg-violet-500/10'
                  : 'hover:bg-slate-50/80 dark:hover:bg-slate-850/70'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={handleOpenZoomPopoverOnPage}
                  disabled={!isHttpPage}
                  title="Open per-URL zoom profiles manager on this tab"
                  className={`w-6 h-6 rounded-lg inline-flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                    matchedZoomRule
                      ? 'bg-violet-500/15 text-violet-600 hover:bg-violet-600 hover:text-white dark:bg-violet-500/20 dark:text-violet-400'
                      : 'bg-slate-100 text-slate-500 hover:bg-violet-600 hover:text-white dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  Site Zoom
                </span>
              </div>

              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => handleStepZoom(-5)}
                  disabled={!isHttpPage}
                  title="Zoom out 5% (saves custom rule for this domain)"
                  aria-label="Zoom out"
                  className="w-6 h-6 rounded-md inline-flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-40 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span
                  className={`min-w-[40px] text-center font-mono text-[11px] font-semibold tabular-nums ${
                    matchedZoomRule
                      ? 'text-violet-700 dark:text-violet-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                  title={matchedZoomRule ? `Custom zoom rule (${matchedZoomRule.rule.scope})` : 'Default browser zoom (no custom rule)'}
                >
                  {tabZoomPercent}%
                </span>
                <button
                  type="button"
                  onClick={() => handleStepZoom(5)}
                  disabled={!isHttpPage}
                  title="Zoom in 5% (saves custom rule for this domain)"
                  aria-label="Zoom in"
                  className="w-6 h-6 rounded-md inline-flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
                {matchedZoomRule && (
                  <button
                    type="button"
                    onClick={handleResetSiteZoom}
                    title="Remove custom zoom rule for this site"
                    aria-label="Reset custom zoom"
                    className="w-6 h-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Visual Element Blocker */}
            <div className="px-2 py-1.5 flex items-center justify-between gap-2 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-850/70">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => openDashboard('element-blocker')}
                  title="Manage blocked elements"
                  className={`w-6 h-6 rounded-lg inline-flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer ${
                    enableElementBlocker
                      ? 'bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white dark:bg-rose-500/20 dark:text-rose-400'
                      : 'bg-slate-100 text-slate-400 hover:bg-slate-700 hover:text-white dark:bg-slate-800 dark:text-slate-500'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  Element Blocker
                </span>
                {blockedRules.length > 0 && (
                  <span className="px-1.5 py-0 rounded-full text-[9px] font-mono bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 flex-shrink-0">
                    {matchedBlockedCount > 0 ? `${matchedBlockedCount} here` : blockedRules.length}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleStartElementBlockerPicker}
                  title="Pick a visual element to hide"
                  aria-label="Pick element to block"
                  className="h-6 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 bg-slate-100 hover:bg-rose-600 text-rose-600 hover:text-white dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-500 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Pick</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleElementBlocker}
                  aria-label="Toggle Visual Element Blocker"
                  title={enableElementBlocker ? 'Pause Element Blocker' : 'Enable Element Blocker'}
                  className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none ${
                    enableElementBlocker
                      ? 'bg-rose-500'
                      : 'bg-slate-200 dark:bg-slate-700'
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

        {/* Collapsible Utilities */}
        <section className="space-y-1">
          <button
            type="button"
            onClick={() => setMoreToolsOpen((prev) => !prev)}
            className="w-full px-0.5 py-0.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors cursor-pointer"
          >
            <span>More tools</span>
            {moreToolsOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {moreToolsOpen && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={handleDismissOverlays}
                className="w-full px-2.5 py-1.5 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5 text-amber-500" />
                <span>Dismiss Banners</span>
              </button>

              <button
                type="button"
                onClick={handleApplyStealth}
                className="w-full px-2.5 py-1.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <ShieldAlert
                    className={`w-3.5 h-3.5 ${
                      stealthActive ? 'text-emerald-500' : 'text-indigo-500'
                    }`}
                  />
                  <span>Stealth Mode</span>
                </span>
                {stealthActive && (
                  <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    Active
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handlePickElement}
                className="w-full px-2.5 py-1.5 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5 text-indigo-500" />
                <span>Copy CSS Selector</span>
              </button>

              <button
                type="button"
                onClick={() => openDashboard('firewall')}
                className="w-full px-2.5 py-1.5 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>Firewall &amp; Defense</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Minimal Footer */}
      <footer className="h-[36px] px-2.5 bg-white dark:bg-slate-950 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 flex-shrink-0">
        {currentHost ? (
          <button
            type="button"
            onClick={() => openDashboard('editor', currentHost)}
            className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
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
                ? `Signed in as ${googleUser.email}`
                : 'Sign in with Google Sync'
            }
            className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer max-w-[130px]"
          >
            <Cloud
              className={`w-3 h-3 flex-shrink-0 ${
                googleUser ? 'text-emerald-500' : 'text-indigo-500'
              }`}
            />
            <span className="truncate">
              {googleUser ? googleUser.email.split('@')[0] : 'Sync'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openDashboard()}
            className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <span>Dashboard</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </button>
        </div>
      </footer>
    </div>
  );
}
