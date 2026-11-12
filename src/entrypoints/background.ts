import { defineBackground } from 'wxt/utils/define-background';
import { storage } from '../utils/storage';
import { doesScriptMatchUrl } from '../utils/matcher';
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
import { WebhookDispatcher } from '../utils/automation-modules/webhook-dispatcher';

export default defineBackground(() => {
  console.log('[Autobrow] Background Service Worker initialized.');

  // Rate limiter instance: 60 burst capacity, refills at 30 requests/second
  const rateLimiter = new RequestRateLimiter(60, 30);

  // Configure Chrome userScripts execution world CSP if available (Chrome 120+)
  if (typeof chrome !== 'undefined' && (chrome as any).userScripts?.configureWorld) {
    (chrome as any).userScripts.configureWorld({
      csp: "script-src 'self' 'unsafe-eval' 'unsafe-inline';",
    }).catch(() => {});
  }

  // Set action badge color to brand indigo
  if (chrome.action?.setBadgeBackgroundColor) {
    chrome.action.setBadgeBackgroundColor({ color: '#6366f1' });
  }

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

  // Debounced tab badge updater
  let badgeUpdateTimeout: any = null;
  const debouncedUpdateBadge = (tabId: number, url: string) => {
    clearTimeout(badgeUpdateTimeout);
    badgeUpdateTimeout = setTimeout(() => {
      updateTabBadge(tabId, url);
    }, 100);
  };

  // Handle alarms for recurring scheduled automation tasks
  if (chrome.alarms?.onAlarm) {
    chrome.alarms.onAlarm.addListener(async (alarm) => {
      if (alarm.name.startsWith('autobrow_alarm_')) {
        const scheduleId = alarm.name.replace('autobrow_alarm_', '');
        console.log(`[Autobrow Scheduler] Triggered alarm: ${alarm.name}`);
        await ScheduleEngine.executeScheduledTask(scheduleId);
      }
    });
  }

  // Update badge on tab navigation
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url) {
      debouncedUpdateBadge(tabId, tab.url);
    }
  });

  // Update badge when switching active tabs
  chrome.tabs.onActivated.addListener(async (activeInfo) => {
    try {
      const tab = await chrome.tabs.get(activeInfo.tabId);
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
    if (!settings.showBadgeCount) {
      chrome.action.setBadgeText({ text: '', tabId });
      return;
    }

    const scripts = await storage.getScripts();
    const matchedCount = scripts.filter(
      (s) => s.enabled && doesScriptMatchUrl(s, url)
    ).length;

    chrome.action.setBadgeText({
      text: matchedCount > 0 ? String(matchedCount) : '',
      tabId,
    });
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
      const allScripts = await storage.getScripts();
      const matched = allScripts.filter(
        (s) => s.enabled && doesScriptMatchUrl(s, message.url)
      );
      return { scripts: matched };
    }

    case 'EXECUTE_GM_XHR': {
      const { details } = message;

      // 1. Rate limiting check (protects against DOS / runaway script loops)
      if (!rateLimiter.tryAcquire()) {
        return { error: 'Autobrow Rate Limit: Too many requests. Please throttle your script.' };
      }

      // 2. Security check: Validate URL
      const urlValidation = validateUrl(details.url);
      if (!urlValidation.valid) {
        return { error: `Blocked by Autobrow Security: ${urlValidation.error}` };
      }

      // 3. Egress Firewall: Validate against script's @connect directives
      if (details.scriptId) {
        const script = await storage.getScript(details.scriptId);
        if (script?.connects && script.connects.length > 0) {
          const connectCheck = validateScriptConnect(details.url, script.connects, sender.url);
          if (!connectCheck.permitted) {
            return { error: connectCheck.reason };
          }
        }
      }

      // 4. Security check: Sanitize headers against CRLF injection and forbidden headers
      const { cleanHeaders } = sanitizeRequestHeaders(details.headers);

      try {
        const fetchOptions: RequestInit = {
          method: details.method || 'GET',
          headers: cleanHeaders,
        };

        if (details.data && !['GET', 'HEAD'].includes((details.method || '').toUpperCase())) {
          fetchOptions.body = typeof details.data === 'string' ? details.data : JSON.stringify(details.data);
        }

        const resp = await fetch(details.url, fetchOptions);
        const responseText = await resp.text();
        const headers: Record<string, string> = {};
        resp.headers.forEach((val, key) => {
          headers[key] = val;
        });

        return {
          status: resp.status,
          statusText: resp.statusText,
          responseText,
          headers,
          finalUrl: resp.url,
        };
      } catch (err: any) {
        return { error: err.message || 'Network request failed' };
      }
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
              chrome.tabs.sendMessage(tab.id, {
                type: 'CROSS_TAB_MESSAGE',
                channel: message.channel,
                payload: message.payload,
              }).catch(() => {});
            }
          });
        });
      }
      return { success: true };
    }

    case 'DISPATCH_WEBHOOK': {
      const result = await WebhookDispatcher.dispatch(message.config, message.payload, message.options);
      return result;
    }

    case 'GET_WEBHOOK_LOGS': {
      const logs = WebhookDispatcher.getDeliveryLogs();
      return { logs };
    }

    case 'FINISH_RECORDING_SESSION': {
      const { scriptCode } = message;
      const { metadata } = parseUserScript(scriptCode);
      const newScript: UserScript = {
        id: 'script_' + Math.random().toString(36).slice(2, 10),
        ...metadata,
        code: scriptCode,
        enabled: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        tags: ['recorded'],
      };

      await storage.saveScript(newScript);

      if (chrome.storage?.local) {
        await chrome.storage.local.set({ autobrow_open_script_id: newScript.id });
      }

      if (chrome.notifications?.create) {
        chrome.notifications.create({
          type: 'basic',
          iconUrl: chrome.runtime.getURL('/icon/128.png'),
          title: 'Flow Recorded Successfully! 🎉',
          message: `Saved "${newScript.name}" with ${message.actions?.length || 0} actions. Opening in Code Editor...`,
        });
      }

      if (chrome.runtime?.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      }

      return { success: true, scriptId: newScript.id };
    }

    case 'PING': {
      return {
        pong: true,
        timestamp: Date.now(),
        version: chrome.runtime.getManifest?.()?.version || '1.0.0',
        rateLimiterCapacity: rateLimiter.availableTokens,
      };
    }

    default:
      return { error: 'Unknown message type' };
  }
}
