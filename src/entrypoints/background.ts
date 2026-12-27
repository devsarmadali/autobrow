import { defineBackground } from 'wxt/utils/define-background';
import { storage, isStarterTemplateScript } from '../utils/storage';
import { doesScriptMatchUrl } from '../utils/matcher';
import { EXTENSION_VERSION, getExtensionVersion } from '../utils/version';
import { ExtensionMessage, UserScript } from '../types/script';
import { parseUserScript } from '../utils/parser';
import {
  validateSender,
  validateUrl,
  sanitizeFilename,
  sanitizeStorageKey,
  sanitizeRequestHeaders,
  validateScriptConnect,
  RequestRateLimiter,
} from '../utils/security';
import { ScheduleEngine } from '../utils/automation-modules/scheduler';
import { GoogleDriveSyncEngine } from '../utils/automation-modules/google-drive-sync';
import { loadZoomProfilesConfig, resolveZoomForUrl } from '../utils/automation-modules/page-utilities';
import {
  buildChromeUserScriptRegistration,
  USERSCRIPTS_STATUS_STORAGE_KEY,
  UserScriptsSyncStatus,
} from '../utils/userscript-registration';
import { isRecordedFlowScript } from '../utils/recorded-script-runner';
import {
  getBuiltinPortalEntry,
  isBuiltinPortalScriptUnmodified,
} from '../utils/builtin-portal-scripts';
import {
  executeTabScript,
  getTab,
  getTabZoom,
  queryTabs,
  reloadTab,
  sendTabMessage,
  setActionBadgeBackgroundColor,
  setActionBadgeText,
  setActionBadgeTextColor,
  setTabZoom,
  storageLocalSet,
} from '../utils/webext';
import {
  BackgroundTabFocusGuard,
  PortalDownloadTracker,
  UIPT_PAYMENT_DETAILS_PREFIX,
  UIPT_PORTAL_ORIGIN,
} from '../utils/portal-download-tracker';
import {
  UIPT_SHARED_SHEET_REMOVED_AT_KEY,
  UIPT_SHARED_SHEET_STORAGE_KEY,
} from '../utils/uipt-sheet-storage';

let activeRecordingCached: boolean | null = null;

const ALLOWED_PORTAL_HOSTS = new Set(['116.0.52.52:82', '116.0.52.43:7925']);
const portalDownloadTracker = new PortalDownloadTracker();
const focusGuard = new BackgroundTabFocusGuard();
const autoSyncWorkerTabs = new Set<number>();

function isAllowedPortalUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      ALLOWED_PORTAL_HOSTS.has(parsed.host)
    );
  } catch {
    return false;
  }
}

function restoreTabFocus(tabId: number): void {
  try {
    chrome.tabs.update(tabId, { active: true }, () => {
      void chrome.runtime?.lastError;
    });
  } catch {
    // Tab might have closed
  }
}

const AUTO_SYNC_PROCESSING_KEYS = new Set<string>([
  'autobrow_hipt_bulk_state_v1',
  'autobrow_hipt_completed_ledger_v1',
  'autobrow_hipt_arrear_ledger_v1',
  'autobrow_hipt_config_v1',
  'autobrow_hipt_mode_v1',
  'autobrow_hipt_bulk_workflow_v1',
  'autobrow_builtin_prefs_v1',
  'autobrow_excel_tasks_v1',
  'autobrow_excel_active_task_v1',
  'autobrow_zoom_profiles_v1',
  'autobrow_schedules',
  'autobrow_logs',
  UIPT_SHARED_SHEET_STORAGE_KEY,
  UIPT_SHARED_SHEET_REMOVED_AT_KEY,
]);

export default defineBackground(() => {
  console.log('[Autobrow] Background Service Worker initialized.');

  if (typeof chrome !== 'undefined' && chrome.downloads?.onCreated?.addListener) {
    chrome.downloads.onCreated.addListener((item) => {
      try {
        const match = portalDownloadTracker.matchCreatedDownload(item);
        if (!match) return;
        sendTabMessage(match.tabId, {
          type: 'PORTAL_DOWNLOAD_EVENT',
          state: match.state,
          downloadId: match.downloadId,
          filename: match.filename,
          url: match.url,
        }).catch(() => {});
      } catch {
        // Never disrupt downloads listener
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.downloads?.onChanged?.addListener) {
    chrome.downloads.onChanged.addListener((delta) => {
      try {
        const match = portalDownloadTracker.handleDownloadChanged(delta);
        if (!match) return;
        sendTabMessage(match.tabId, {
          type: 'PORTAL_DOWNLOAD_EVENT',
          state: match.state,
          downloadId: match.downloadId,
          filename: match.filename,
          url: match.url,
        }).catch(() => {});
      } catch {
        // Ignore listener errors
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.autobrow_active_recording_session) {
        activeRecordingCached = !!changes.autobrow_active_recording_session.newValue?.isRecording;
      }
      if (
        !GoogleDriveSyncEngine.isApplyingRemotePayload() &&
        Object.keys(changes).some((k) => AUTO_SYNC_PROCESSING_KEYS.has(k))
      ) {
        GoogleDriveSyncEngine.triggerDebouncedAutoSync();
      }
    });
  }

  // Rate limiter instance: 60 burst capacity, refills at 30 requests/second
  const rateLimiter = new RequestRateLimiter(60, 30);

  // Register enabled user scripts with Chrome's native userScripts engine
  syncUserScriptsWithChrome();

  if (typeof chrome !== 'undefined' && chrome.runtime?.onInstalled) {
    chrome.runtime.onInstalled.addListener(() => {
      syncUserScriptsWithChrome();
      ScheduleEngine.reconcileAlarms().catch(() => {});
      if (chrome.alarms?.create) {
        chrome.alarms.create(GoogleDriveSyncEngine.ALARM_NAME, { periodInMinutes: 15 });
      }
      GoogleDriveSyncEngine.checkAndPullIfNewer()
        .then(() => GoogleDriveSyncEngine.ensureScheduledScriptArchive())
        .catch(() => {});
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onStartup) {
    chrome.runtime.onStartup.addListener(() => {
      syncUserScriptsWithChrome();
      ScheduleEngine.reconcileAlarms().catch(() => {});
      if (chrome.alarms?.create) {
        chrome.alarms.create(GoogleDriveSyncEngine.ALARM_NAME, { periodInMinutes: 15 });
      }
      GoogleDriveSyncEngine.checkAndPullIfNewer()
        .then(() => GoogleDriveSyncEngine.ensureScheduledScriptArchive())
        .catch(() => {});
    });
  }

  // Set crisp high-contrast action badge (deep indigo background + white text)
  setActionBadgeBackgroundColor('#4f46e5');
  setActionBadgeTextColor('#ffffff');

  // Handle messages from content scripts and UI pages
  chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
    // 1. Security check: Validate sender origin
    if (!validateSender(sender)) {
      sendResponse({ error: 'Unauthorized sender' });
      return false;
    }

    handleMessage(message, sender, rateLimiter)
      .then(sendResponse)
      .catch((error) => sendResponse({ error: error?.message || 'Unknown error' }));
    return true; // Keep sendResponse channel open for async replies
  });

  // Keep-alive port connection for background automation tabs
  if (chrome.runtime.onConnect) {
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name === 'autobrow-keepalive') {
        port.onMessage.addListener(() => {});
      }
    });
  }

  // Debounced tab badge updater (skip internal browser URLs)
  let badgeUpdateTimeout: any = null;
  const debouncedUpdateBadge = (tabId: number, url: string) => {
    if (!url || !url.startsWith('http')) {
      setActionBadgeText({ text: '', tabId });
      return;
    }
    clearTimeout(badgeUpdateTimeout);
    badgeUpdateTimeout = setTimeout(() => {
      updateTabBadge(tabId, url);
    }, 100);
  };

  // Handle alarms for recurring scheduled automation tasks & multi-PC Google Cloud Sync
  if (chrome.alarms?.onAlarm) {
    chrome.alarms.onAlarm.addListener(async (alarm) => {
      if (alarm.name === GoogleDriveSyncEngine.ALARM_NAME) {
        await GoogleDriveSyncEngine.checkAndPullIfNewer();
        await GoogleDriveSyncEngine.ensureScheduledScriptArchive();
        return;
      }
      if (alarm.name.startsWith('autobrow_alarm_')) {
        const scheduleId = alarm.name.replace('autobrow_alarm_', '');
        console.log(`[Autobrow Scheduler] Triggered alarm: ${alarm.name}`);
        await ScheduleEngine.executeScheduledTask(scheduleId);
      }
    });
  }

  // Handle global keyboard shortcuts (e.g. Alt+Shift+H to toggle Excel HUD)
  if (chrome.commands?.onCommand) {
    chrome.commands.onCommand.addListener(async (command) => {
      if (command === 'toggle-excel-hud') {
        try {
          const [tab] = await queryTabs({ active: true, currentWindow: true });
          if (tab?.id) {
            const res = await sendTabMessage(tab.id, { type: 'TOGGLE_EXCEL_HUD' });
            if (!res?.success) {
              await injectExcelHud(tab.id, 'toggle');
            }
          }
        } catch {}
      }
    });
  }

  // Update badge on active tab navigation and notify SPA route changes with zero DOM observers
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url && changeInfo.url.startsWith('http')) {
      sendTabMessage(tabId, { type: 'CHATGPT_ROUTE_CHANGED', url: changeInfo.url });
      if (tab.active) debouncedUpdateBadge(tabId, changeInfo.url);
      applySavedZoomForTab(tabId, changeInfo.url);
    }
    if (changeInfo.status === 'complete' && tab.active && tab.url) {
      debouncedUpdateBadge(tabId, tab.url);
      applySavedZoomForTab(tabId, tab.url);
    }
  });

  // Keep tabs opened by running portal automation scripts in the background
  if (typeof chrome !== 'undefined' && chrome.tabs?.onCreated?.addListener) {
    chrome.tabs.onCreated.addListener((tab) => {
      try {
        const res = focusGuard.onTabCreated(tab);
        if (res?.restoreTabId !== undefined) {
          restoreTabFocus(res.restoreTabId);
        }
      } catch {
        // Ignore tab guard errors
      }
    });
  }

  // Clean up per-tab download & focus state when a tab closes
  if (typeof chrome !== 'undefined' && chrome.tabs?.onRemoved?.addListener) {
    chrome.tabs.onRemoved.addListener((tabId) => {
      autoSyncWorkerTabs.delete(tabId);
      portalDownloadTracker.clearTab(tabId);
      focusGuard.onTabRemoved(tabId);
    });
  }

  // Update badge when switching active tabs & preserve user focus from auto-opened tabs
  chrome.tabs.onActivated.addListener(async (activeInfo) => {
    try {
      const res = focusGuard.onTabActivated(activeInfo.windowId, activeInfo.tabId);
      if (res?.restoreTabId !== undefined) {
        restoreTabFocus(res.restoreTabId);
        return;
      }
      const tab = await getTab(activeInfo.tabId);
      if (tab?.url) {
        debouncedUpdateBadge(activeInfo.tabId, tab.url);
      }
    } catch {
      // Tab might have closed
    }
  });
});

async function updateTabBadge(tabId: number, url: string) {
  try {
    const settings = await storage.getSettings();
    if (settings.scriptsEnabled === false) {
      await setActionBadgeText({ text: 'OFF', tabId });
      await setActionBadgeBackgroundColor('#64748b', tabId);
      await setActionBadgeTextColor('#ffffff', tabId);
      return;
    }
    if (!settings.showBadgeCount) {
      await setActionBadgeText({ text: '', tabId });
      return;
    }

    const scripts = await storage.getScripts();
    const matchedCount = scripts.filter(
      (s) =>
        s.enabled &&
        (settings.enableStarterScripts || !isStarterTemplateScript(s)) &&
        doesScriptMatchUrl(s, url)
    ).length;

    const badgeText = matchedCount > 99 ? '99+' : matchedCount > 0 ? String(matchedCount) : '';
    await setActionBadgeText({
      text: badgeText,
      tabId,
    });
    if (matchedCount > 0) {
      await setActionBadgeBackgroundColor('#4f46e5', tabId);
      await setActionBadgeTextColor('#ffffff', tabId);
    }
  } catch (err) {
    console.error('[Autobrow] Failed to update badge:', err);
  }
}

async function handleMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
  rateLimiter: RequestRateLimiter
): Promise<any> {
  switch (message.type) {
    case 'GET_SCRIPTS_FOR_URL': {
      const [allScripts, settings, zoomCfg] = await Promise.all([
        storage.getScripts(),
        storage.getSettings(),
        loadZoomProfilesConfig(),
      ]);
      const scriptsEnabled = settings.scriptsEnabled !== false;
      const matched = scriptsEnabled
        ? allScripts.filter(
            (s) =>
              s.enabled &&
              (settings.enableStarterScripts || !isStarterTemplateScript(s)) &&
              doesScriptMatchUrl(s, message.url)
          )
        : [];
      if (activeRecordingCached === null) {
        const sess = await storage.get<any>('autobrow_active_recording_session', null);
        activeRecordingCached = !!sess?.isRecording;
      }
      const matchedZoom = resolveZoomForUrl(message.url, zoomCfg);
      return {
        scripts: matched,
        scriptsEnabled,
        hasActiveRecording: activeRecordingCached,
        excelAutoMount: Boolean(settings.excelBatchAutoMount),
        hiptAutoMount: Boolean(settings.hiptHudAutoMount),
        excelUrlPatterns: settings.excelBatchUrlPatterns,
        enableHardRefreshWidget: false,
        enableZoomProfileWidget: Boolean(matchedZoom),
        hasMatchedZoomRule: Boolean(matchedZoom),
        matchedZoomPercent: matchedZoom?.zoomPercent ?? null,
      };
    }

    case 'EXECUTE_GM_XHR': {
      return { error: 'GM_xmlhttpRequest is disabled in Autobrow Store-Safe Local Mode.' };
    }

    case 'DOWNLOAD_FILE': {
      // Security check: Validate URL and sanitize filename
      const urlValidation = validateUrl(message.url);
      if (!urlValidation.valid) {
        return { error: `Blocked download: ${urlValidation.error}` };
      }

      const safeFilename = sanitizeFilename(message.filename);

      return new Promise((resolve, reject) => {
        if (!chrome.downloads?.download) {
          return reject(new Error('Downloads API not available in this browser environment'));
        }
        chrome.downloads.download(
          {
            url: message.url,
            filename: safeFilename || undefined,
            saveAs: false,
          },
          (downloadId) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else {
              resolve({ success: true, downloadId, filename: safeFilename });
            }
          }
        );
      });
    }

    case 'GET_STORAGE_VALUE': {
      const safeKey = sanitizeStorageKey(message.key);
      const value = await storage.getScriptGMValue(message.scriptId, safeKey);
      return { value };
    }

    case 'SET_STORAGE_VALUE': {
      const safeKey = sanitizeStorageKey(message.key);
      await storage.setScriptGMValue(message.scriptId, safeKey, message.value);
      return { success: true };
    }

    case 'DELETE_STORAGE_VALUE': {
      const safeKey = sanitizeStorageKey(message.key);
      await storage.deleteScriptGMValue(message.scriptId, safeKey);
      return { success: true };
    }

    case 'LIST_STORAGE_VALUES': {
      const keys = await storage.listScriptGMValues(message.scriptId);
      return { keys };
    }

    case 'GET_CV_PROFILES': {
      const profiles = await storage.getCVProfiles();
      return { profiles };
    }

    case 'GET_CV_PROFILE': {
      const profiles = await storage.getCVProfiles();
      if (!message.idOrName) {
        const defaultProfile = profiles.find((p) => p.isDefault) || profiles[0] || null;
        return { profile: defaultProfile };
      }
      const query = message.idOrName.toLowerCase();
      const matched = profiles.find(
        (p) => p.id.toLowerCase() === query || p.name.toLowerCase() === query
      ) || profiles[0] || null;
      return { profile: matched };
    }

    case 'LOG_MESSAGE': {
      await storage.addLog(message.log);
      return { success: true };
    }

    case 'OPEN_TAB': {
      const urlValidation = validateUrl(message.url);
      if (!urlValidation.valid) {
        return { error: `Blocked invalid URL: ${urlValidation.error}` };
      }
      chrome.tabs.create({ url: message.url, active: message.active !== false });
      return { success: true };
    }

    case 'SHOW_NOTIFICATION': {
      if (chrome.notifications?.create) {
        chrome.notifications.create({
          type: 'basic',
          iconUrl: message.icon || chrome.runtime.getURL('/icon/128.png'),
          title: message.title || 'Autobrow',
          message: message.text,
        });
      }
      return { success: true };
    }

    case 'SAVE_DATASET': {
      const saved = await storage.saveDataset(message.dataset);
      return { success: true, dataset: saved };
    }

    case 'GET_DATASETS': {
      const datasets = await storage.getDatasets();
      return { datasets };
    }

    case 'GET_DATASET': {
      const dataset = await storage.getDataset(message.id);
      return { dataset };
    }

    case 'DELETE_DATASET': {
      await storage.deleteDataset(message.id);
      return { success: true };
    }

    case 'CLEAR_DATASETS': {
      await storage.clearDatasets();
      return { success: true };
    }

    case 'TAB_ORCHESTRATE_OPEN': {
      const urlValidation = validateUrl(message.url);
      if (!urlValidation.valid) {
        return { success: false, error: `Blocked invalid URL: ${urlValidation.error}` };
      }
      return new Promise((resolve) => {
        chrome.tabs.create(
          { url: message.url, active: message.active === true },
          (tab) => {
            if (chrome.runtime.lastError) {
              resolve({ success: false, error: chrome.runtime.lastError.message });
            } else {
              resolve({ success: true, tabId: tab.id });
            }
          }
        );
      });
    }

    case 'TAB_ORCHESTRATE_CLOSE': {
      return new Promise((resolve) => {
        chrome.tabs.remove(message.tabId, () => {
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
          } else {
            resolve({ success: true });
          }
        });
      });
    }

    case 'TAB_ORCHESTRATE_BROADCAST': {
      if (chrome.tabs?.query) {
        chrome.tabs.query({}, (tabs) => {
          tabs.forEach((tab) => {
            if (tab.id) {
              sendTabMessage(tab.id, {
                type: 'CROSS_TAB_MESSAGE',
                channel: message.channel,
                payload: message.payload,
              });
            }
          });
        });
      }
      return { success: true };
    }

    case 'CLOUD_TRIGGER_AUTO_SYNC': {
      GoogleDriveSyncEngine.triggerDebouncedAutoSync();
      return { success: true };
    }

    case 'GOOGLE_SYNC_SIGN_IN': {
      const res = await GoogleDriveSyncEngine.signInAndSync({ clientId: message.clientId });
      if (res.success) {
        await syncUserScriptsWithChrome();
      }
      return res;
    }

    case 'GOOGLE_SYNC_PUSH': {
      return await GoogleDriveSyncEngine.pushToDrive();
    }

    case 'GOOGLE_SYNC_PULL': {
      const res = await GoogleDriveSyncEngine.pullFromDrive({ mergeMode: 'smart_merge' });
      if (res.success) {
        await syncUserScriptsWithChrome();
        await ScheduleEngine.reconcileAlarms().catch(() => {});
      }
      return res;
    }

    case 'GOOGLE_SYNC_SIGN_OUT': {
      await GoogleDriveSyncEngine.signOut();
      return { success: true };
    }

    case 'FINISH_RECORDING_SESSION': {
      const { scriptCode } = message;
      let { macroWorkflow } = message;
      if (!macroWorkflow && Array.isArray(message.actions) && message.actions.length > 0) {
        macroWorkflow = {
          id: 'macro_' + Date.now(),
          name: 'Recorded Flow Macro',
          description: `Converted ${message.actions.length} recorded actions`,
          steps: message.actions.map((a: any, idx: number) => ({
            id: `step_${idx + 1}`,
            action: a.type,
            selector: a.selector,
            value: a.value,
            delayAfterMs: a.delayFromPreviousMs || 300,
          })),
          createdAt: Date.now(),
        };
      }

      const { metadata } = parseUserScript(scriptCode);
      const newScript: UserScript = {
        id: 'script_' + Math.random().toString(36).slice(2, 10),
        ...metadata,
        namespace: metadata.namespace || 'autobrow.recorded',
        code: scriptCode,
        enabled: true,
        stateUpdatedAt: Date.now(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        tags: Array.from(new Set([...(metadata.tags || []), 'recorded'])),
        ...(macroWorkflow?.id ? { macroWorkflowId: macroWorkflow.id } : {}),
        ...(Array.isArray(macroWorkflow?.steps) && macroWorkflow.steps.length > 0
          ? { recordedSteps: macroWorkflow.steps }
          : {}),
      };

      await storage.saveScript(newScript);
      await syncUserScriptsWithChrome();

      if (macroWorkflow) {
        const STORAGE_MACRO_KEY = 'autobrow_workflows';
        const existingWfs = await storage.get<any[]>(STORAGE_MACRO_KEY, []);
        const updatedWfs = [macroWorkflow, ...existingWfs.filter((w) => w.id !== macroWorkflow.id)];
        await storage.set(STORAGE_MACRO_KEY, updatedWfs);
      }

      await storageLocalSet({
        autobrow_open_script_id: newScript.id,
        autobrow_open_workflow_id: macroWorkflow?.id,
      });

      if (chrome.notifications?.create) {
        chrome.notifications.create({
          type: 'basic',
          iconUrl: chrome.runtime.getURL('/icon/128.png'),
          title: 'Flow Recorded Successfully! 🎉',
          message: `Saved "${newScript.name}" & Macro Workflow (${message.actions?.length || 0} actions). Opening Dashboard...`,
        });
      }

      if (chrome.runtime?.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      }

      return { success: true, scriptId: newScript.id, workflowId: macroWorkflow?.id };
    }

    case 'SYNC_USER_SCRIPTS': {
      const status = await syncUserScriptsWithChrome();
      return {
        success: status ? status.available && status.failedScripts.length === 0 : true,
        status,
      };
    }

    case 'BROADCAST_SCRIPTS_ENABLED': {
      const enabled = Boolean(message.enabled);
      await syncUserScriptsWithChrome();
      const allTabs = await queryTabs({});
      for (const tab of allTabs) {
        if (!tab.id || !tab.url || !tab.url.startsWith('http')) continue;
        if (tab.active) {
          await updateTabBadge(tab.id, tab.url);
        }
        sendTabMessage(tab.id, { type: 'SCRIPTS_ENGINE_TOGGLED', enabled });
      }
      return { success: true, enabled };
    }

    case 'GET_USERSCRIPTS_STATUS': {
      const stored = await storage.get<UserScriptsSyncStatus | null>(
        USERSCRIPTS_STATUS_STORAGE_KEY,
        null
      );
      if (stored) return { status: stored };
      const fresh = await syncUserScriptsWithChrome();
      return { status: fresh };
    }

    case 'INJECT_EXCEL_HUD': {
      if (!sender.tab?.id) return { success: false };
      const ok = await injectExcelHud(sender.tab.id, message.action || 'mount');
      return { success: ok };
    }

    case 'INJECT_HIPT_HUD': {
      if (!sender.tab?.id) return { success: false };
      const ok = await injectHiptHud(sender.tab.id);
      return { success: ok };
    }

    case 'INJECT_UTILITY_WIDGETS': {
      if (!sender.tab?.id) return { success: false };
      const res = await executeTabScript(sender.tab.id, { files: ['utility-widgets.js'] });
      return { success: res !== null };
    }

    case 'INJECT_ELEMENT_BLOCKER_PICKER': {
      const targetTabId = message.tabId ?? sender.tab?.id;
      if (!targetTabId) return { success: false, error: 'No target tab found.' };
      try {
        const res = await executeTabScript(targetTabId, { files: ['element-blocker-picker.js'] });
        const first = Array.isArray(res) ? (res[0] as any)?.result : undefined;
        if (first && first.mounted === false) {
          return {
            success: false,
            error: first.error || 'Picker failed to mount on this page.',
          };
        }
        return res !== null
          ? { success: true }
          : { success: false, error: 'Cannot inject picker on this page.' };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Injection blocked on this page.' };
      }
    }

    case 'ADD_ELEMENT_BLOCK_RULE': {
      const saved = await storage.saveElementBlockRule(message.rule);
      const [rules, settings] = await Promise.all([
        storage.getElementBlockRules(),
        storage.getSettings(),
      ]);
      return {
        success: true,
        rule: saved,
        rules,
        enabled: settings.enableElementBlocker !== false,
      };
    }

    case 'GET_ELEMENT_BLOCK_RULES': {
      const [rules, settings] = await Promise.all([
        storage.getElementBlockRules(),
        storage.getSettings(),
      ]);
      return {
        rules,
        enabled: settings.enableElementBlocker !== false,
      };
    }

    case 'DELETE_ELEMENT_BLOCK_RULE': {
      await storage.deleteElementBlockRule(message.id);
      return { success: true };
    }

    case 'TOGGLE_ELEMENT_BLOCK_RULE': {
      await storage.toggleElementBlockRule(message.id, message.enabled);
      return { success: true };
    }

    case 'HARD_REFRESH_TAB': {
      const targetTabId = message.tabId ?? sender.tab?.id;
      if (!targetTabId) return { success: false };
      const reloaded = await reloadTab(targetTabId, true);
      return { success: reloaded };
    }

    case 'SET_TAB_ZOOM': {
      const targetTabId = message.tabId ?? sender.tab?.id;
      if (!targetTabId) return { success: false };
      const updated = await setTabZoom(targetTabId, message.zoomFactor);
      return { success: updated };
    }

    case 'GET_TAB_ZOOM': {
      const targetTabId = message.tabId ?? sender.tab?.id;
      if (!targetTabId) return { zoomFactor: null };
      const zoomFactor = await getTabZoom(targetTabId);
      return { zoomFactor };
    }

    case 'INJECT_RECORDER_RUNTIME': {
      if (!sender.tab?.id) return { success: false };
      const res = await executeTabScript(sender.tab.id, { files: ['recorder-runtime.js'] });
      return { success: res !== null };
    }

    case 'INJECT_AUTOMATION_RUNTIME': {
      if (!sender.tab?.id) return { success: false };
      const res = await executeTabScript(sender.tab.id, { files: ['automation-runtime.js'] });
      return { success: res !== null };
    }

    case 'INJECT_BUILTIN_PORTAL_SCRIPT': {
      const entry = getBuiltinPortalEntry(message.scriptId);
      if (!sender.tab?.id || !entry) return { success: false };
      const res = await executeTabScript(sender.tab.id, {
        files: [entry.file],
        world: 'MAIN',
      });
      return { success: res !== null };
    }

    case 'INJECT_UIPT_SHEET_WORKER': {
      const tabId = sender.tab?.id;
      const tabUrl = sender.tab?.url || '';
      if (!tabId || !tabUrl.startsWith(`${UIPT_PORTAL_ORIGIN}/`)) {
        return { success: false, error: 'Unauthorized portal tab' };
      }
      const res = await executeTabScript(tabId, {
        files: ['uipt-sheet-worker.js'],
      });
      return { success: res !== null };
    }

    case 'BACKGROUND_KEEP_ALIVE': {
      if (sender.tab?.id) {
        executeTabScript(sender.tab.id, {
          world: 'MAIN',
          files: ['keepalive-main.js'],
        }).catch(() => {});
      }
      return { success: true, timestamp: Date.now() };
    }

    case 'PORTAL_ISSUE_STATE': {
      const tabId = sender.tab?.id;
      const tabUrl = sender.tab?.url || '';
      if (!tabId || !tabUrl.startsWith(UIPT_PAYMENT_DETAILS_PREFIX)) {
        return { success: false, error: 'Unauthorized portal tab' };
      }
      if (message.action === 'arm') {
        portalDownloadTracker.armTab({
          tabId,
          tabUrl: message.url || tabUrl,
          pin: message.pin,
        });
      } else if (message.action === 'pdf_ready') {
        portalDownloadTracker.markPdfReady(tabId);
      } else if (message.action === 'clear') {
        portalDownloadTracker.clearTab(tabId);
      }
      return { success: true };
    }

    case 'PORTAL_AUTOMATION_STATE': {
      const tabId = sender.tab?.id;
      if (!tabId) return { success: false };
      const running = Boolean(message.running);
      focusGuard.setAutomationRunning(tabId, running);
      if (running) {
        try {
          const activeTabs = await queryTabs({ active: true });
          for (const t of activeTabs) {
            if (t.id !== undefined && t.windowId !== undefined) {
              focusGuard.recordUserActiveTab(t.windowId, t.id);
            }
          }
        } catch {
          // Ignore tab query failure
        }
      }
      return { success: true };
    }

    case 'OPEN_BACKGROUND_TAB': {
      if (!isAllowedPortalUrl(sender.tab?.url)) {
        return { success: false, error: 'Unauthorized sender origin' };
      }
      const urlValidation = validateUrl(message.url);
      if (!urlValidation.valid) {
        return { success: false, error: `Blocked invalid URL: ${urlValidation.error}` };
      }
      const trackAsAutoSync = Boolean(message.trackAsAutoSync);
      if (trackAsAutoSync) {
        if (
          !sender.tab?.url?.startsWith(`${UIPT_PORTAL_ORIGIN}/`) ||
          !message.url.startsWith(`${UIPT_PORTAL_ORIGIN}/`)
        ) {
          return { success: false, error: 'Unauthorized auto-sync origin' };
        }
      }
      try {
        chrome.tabs.create(
          {
            url: message.url,
            active: false,
            windowId: sender.tab?.windowId,
            openerTabId: sender.tab?.id,
            index: typeof sender.tab?.index === 'number' ? sender.tab.index + 1 : undefined,
          },
          (createdTab) => {
            void chrome.runtime?.lastError;
            if (trackAsAutoSync && createdTab?.id !== undefined) {
              autoSyncWorkerTabs.add(createdTab.id);
            }
          }
        );
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to open background tab' };
      }
      return { success: true };
    }

    case 'CLOSE_SENDER_TAB': {
      const tabId = sender.tab?.id;
      const tabUrl = sender.tab?.url || '';
      const isPaymentTab = tabUrl.startsWith(UIPT_PAYMENT_DETAILS_PREFIX);
      const isAutoSyncTab =
        Boolean(tabId) &&
        autoSyncWorkerTabs.has(tabId!) &&
        tabUrl.startsWith(`${UIPT_PORTAL_ORIGIN}/`);
      if (!tabId || (!isPaymentTab && !isAutoSyncTab)) {
        return { success: false, error: 'Unauthorized sender tab' };
      }
      autoSyncWorkerTabs.delete(tabId);
      portalDownloadTracker.clearTab(tabId);
      focusGuard.onTabRemoved(tabId);
      try {
        chrome.tabs.remove(tabId, () => {
          void chrome.runtime?.lastError;
        });
      } catch {
        // Tab may already be closed
      }
      return { success: true };
    }

    case 'PING': {
      return {
        pong: true,
        timestamp: Date.now(),
        version: getExtensionVersion() || EXTENSION_VERSION,
        rateLimiterCapacity: rateLimiter.availableTokens,
      };
    }

    default:
      return { error: 'Unknown message type' };
  }
}

async function applySavedZoomForTab(tabId: number, url: string): Promise<void> {
  if (!url || !url.startsWith('http')) return;
  try {
    const cfg = await loadZoomProfilesConfig();
    const matched = resolveZoomForUrl(url, cfg);
    if (matched) {
      await setTabZoom(tabId, matched.zoomPercent / 100);
    }
  } catch {}
}

async function injectExcelHud(
  tabId: number,
  _action: 'mount' | 'mount_manual' | 'toggle' = 'mount'
): Promise<boolean> {
  try {
    const res = await executeTabScript(tabId, {
      files: ['excel-hud.js'],
    });
    return res !== null;
  } catch (err) {
    console.debug('[Autobrow] Failed to inject excel-hud:', err);
    return false;
  }
}

async function injectHiptHud(tabId: number): Promise<boolean> {
  try {
    const res = await executeTabScript(tabId, {
      files: ['hipt-hud.js'],
    });
    return res !== null;
  } catch (err) {
    console.debug('[Autobrow] Failed to inject hipt-hud:', err);
    return false;
  }
}

const NATIVE_MODULE_SCRIPT_IDS = new Set([
  'script-chatgpt-excel-batch',
  'script-hard-refresh',
  'script-zoom-profiles',
]);

async function syncUserScriptsWithChrome(): Promise<UserScriptsSyncStatus | null> {
  if (import.meta.env.BROWSER === 'firefox') {
    return null;
  }

  const persistStatus = async (status: UserScriptsSyncStatus) => {
    await storageLocalSet({ [USERSCRIPTS_STATUS_STORAGE_KEY]: status });
    return status;
  };

  if (typeof chrome === 'undefined' || !(chrome as any).userScripts?.register) {
    return await persistStatus({
      available: false,
      registeredCount: 0,
      totalEnabled: 0,
      failedScripts: [],
      error:
        'Chrome User Scripts API is currently disabled. Open chrome://extensions -> Autobrow -> Details and enable "Allow User Scripts" (or Developer Mode).',
      updatedAt: Date.now(),
    });
  }

  const userScriptsApi = (chrome as any).userScripts;
  const isGlobalPermissionError = (errMsg: string): boolean =>
    /allow user scripts|developer mode|not available|permission|userScripts/i.test(errMsg);

  try {
    const [scripts, settings] = await Promise.all([
      storage.getScripts(),
      storage.getSettings(),
    ]);

    if (settings.scriptsEnabled === false) {
      if (typeof userScriptsApi.unregister === 'function') {
        await userScriptsApi.unregister().catch(() => {});
      }
      return await persistStatus({
        available: true,
        registeredCount: 0,
        totalEnabled: 0,
        failedScripts: [],
        updatedAt: Date.now(),
      });
    }

    const enabledScripts = scripts.filter(
      (s) =>
        s.enabled &&
        !NATIVE_MODULE_SCRIPT_IDS.has(s.id) &&
        !isBuiltinPortalScriptUnmodified(s) &&
        !isRecordedFlowScript(s) &&
        (settings.enableStarterScripts || !isStarterTemplateScript(s))
    );

    // Probe API availability upfront even when 0 scripts are enabled
    if (typeof userScriptsApi.getScripts === 'function') {
      await userScriptsApi.getScripts();
    }

    if (typeof userScriptsApi.configureWorld === 'function') {
      await userScriptsApi
        .configureWorld({
          messaging: true,
          csp: "script-src 'self' 'unsafe-eval' 'unsafe-inline';",
        })
        .catch(() => {});
    }

    if (typeof userScriptsApi.unregister === 'function') {
      await userScriptsApi.unregister().catch(() => {});
    }

    if (enabledScripts.length === 0) {
      return await persistStatus({
        available: true,
        registeredCount: 0,
        totalEnabled: 0,
        failedScripts: [],
        updatedAt: Date.now(),
      });
    }

    const userScriptDefs = enabledScripts.map((script) =>
      buildChromeUserScriptRegistration(script)
    );

    const failedScripts: Array<{ id: string; name: string; error: string }> = [];
    let registeredCount = 0;

    try {
      await userScriptsApi.register(userScriptDefs);
      registeredCount = userScriptDefs.length;
    } catch (batchErr: any) {
      const batchMsg = batchErr?.message || String(batchErr);
      if (isGlobalPermissionError(batchMsg)) {
        return await persistStatus({
          available: false,
          registeredCount: 0,
          totalEnabled: enabledScripts.length,
          failedScripts: [],
          error: batchMsg,
          updatedAt: Date.now(),
        });
      }

      // Register scripts one by one so one invalid definition never blocks others
      for (let idx = 0; idx < userScriptDefs.length; idx++) {
        const def = userScriptDefs[idx];
        const srcScript = enabledScripts[idx];
        try {
          await userScriptsApi.register([def]);
          registeredCount += 1;
        } catch (singleErr: any) {
          failedScripts.push({
            id: srcScript.id,
            name: srcScript.name,
            error: singleErr?.message || String(singleErr),
          });
        }
      }
    }

    console.log(
      `[Autobrow] Registered ${registeredCount}/${enabledScripts.length} user script(s) via chrome.userScripts.`
    );

    return await persistStatus({
      available: true,
      registeredCount,
      totalEnabled: enabledScripts.length,
      failedScripts,
      updatedAt: Date.now(),
    });
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    console.debug('[Autobrow] chrome.userScripts sync skipped:', errMsg);
    return await persistStatus({
      available: false,
      registeredCount: 0,
      totalEnabled: 0,
      failedScripts: [],
      error: errMsg,
      updatedAt: Date.now(),
    });
  }
}
