/**
 * Cross-browser WebExtension API helpers compatible with Chrome MV3,
 * Firefox MV2/MV3 (`browser.*` Promises), and Vitest `chrome.*` mocks.
 */
import {
  getBuiltinPortalEntry,
  isBuiltinPortalScriptUnmodified,
} from './builtin-portal-scripts';
import { isRecordedFlowScript } from './recorded-script-runner';

function getBrowserNamespace(): any {
  const b = (globalThis as any).browser;
  if (b && typeof b === 'object' && b.runtime) {
    return b;
  }
  return null;
}

function getChromeNamespace(): any {
  if (typeof chrome !== 'undefined' && chrome) {
    return chrome;
  }
  return null;
}

/** Prefer Firefox's Promise-native `browser.*`, falling back to `chrome.*`. */
export function getExtApi(): any {
  return getBrowserNamespace() || getChromeNamespace();
}

export async function sendRuntimeMessage<T = any>(message: any): Promise<T | undefined> {
  const api = getExtApi();
  if (!api?.runtime?.sendMessage) return undefined;
  try {
    return await Promise.resolve(api.runtime.sendMessage(message));
  } catch {
    return undefined;
  }
}

export async function sendTabMessage<T = any>(tabId: number, message: any): Promise<T | undefined> {
  const api = getExtApi();
  if (!api?.tabs?.sendMessage) return undefined;
  try {
    return await Promise.resolve(api.tabs.sendMessage(tabId, message));
  } catch {
    return undefined;
  }
}

export async function setActionBadgeBackgroundColor(color: string, tabId?: number): Promise<void> {
  const api = getExtApi();
  const actionApi = api?.action || api?.browserAction;
  if (!actionApi?.setBadgeBackgroundColor) return;
  try {
    const details = tabId !== undefined ? { color, tabId } : { color };
    await Promise.resolve(actionApi.setBadgeBackgroundColor(details));
  } catch {}
}

export async function setActionBadgeTextColor(color: string, tabId?: number): Promise<void> {
  const api = getExtApi();
  const actionApi = api?.action || api?.browserAction;
  if (!actionApi?.setBadgeTextColor) return;
  try {
    const details = tabId !== undefined ? { color, tabId } : { color };
    await Promise.resolve(actionApi.setBadgeTextColor(details));
  } catch {}
}

export async function setActionBadgeText(details: { text: string; tabId?: number }): Promise<void> {
  const api = getExtApi();
  const actionApi = api?.action || api?.browserAction;
  if (!actionApi?.setBadgeText) return;
  try {
    await Promise.resolve(actionApi.setBadgeText(details));
  } catch {}
}

export async function executeTabScript(
  tabId: number,
  options: {
    files?: string[];
    func?: (...args: any[]) => any;
    args?: any[];
    world?: 'MAIN' | 'ISOLATED';
  }
): Promise<Array<{ result?: any }> | null> {
  const api = getExtApi();
  if (!api) return null;

  if (api.scripting?.executeScript) {
    const target: any = { tabId };
    const injection: any = { target };
    if (options.files) injection.files = options.files;
    if (options.func) injection.func = options.func;
    if (options.args) injection.args = options.args;
    if (options.world) injection.world = options.world;
    return await Promise.resolve(api.scripting.executeScript(injection));
  }

  // Firefox MV2 static-file-only fallback via tabs.executeScript (no dynamic code strings)
  if (api.tabs?.executeScript) {
    if (options.files && options.files.length > 0) {
      let lastResult: any = null;
      for (const file of options.files) {
        const normalizedFile = file.startsWith('/') ? file : `/${file}`;
        lastResult = await Promise.resolve(api.tabs.executeScript(tabId, { file: normalizedFile }));
      }
      return Array.isArray(lastResult) ? lastResult.map((r) => ({ result: r })) : [{ result: lastResult }];
    }
  }

  return null;
}

/**
 * Runs a userscript safely without eval() or new Function():
 * routes built-in Excel HUD, CV Autofill, and Page Utility triggers natively,
 * and uses Chrome's chrome.userScripts.execute() when available on Chrome 135+.
 */
export async function runSafeScriptInTab(
  tabId: number,
  script: {
    id?: string;
    name?: string;
    code?: string;
    namespace?: string;
    tags?: string[];
    recordedSteps?: any[];
    macroWorkflowId?: string;
  },
  options?: { wrappedCode?: string; world?: 'MAIN' | 'USER_SCRIPT' }
): Promise<{
  success: boolean;
  mode:
    | 'excel_hud'
    | 'autofill'
    | 'hard_refresh'
    | 'zoom_profiles'
    | 'builtin_portal'
    | 'recorded_flow'
    | 'chrome_userScripts'
    | 'unsupported';
  error?: string;
}> {
  const lowerName = (script.name || '').toLowerCase();
  if (script.id === 'script-hard-refresh' || lowerName.includes('hard refresh')) {
    await sendTabMessage(tabId, { type: 'MOUNT_UTILITY_WIDGETS', hardRefresh: true });
    return { success: true, mode: 'hard_refresh' };
  }

  if (script.id === 'script-zoom-profiles' || lowerName.includes('zoom profile')) {
    await sendTabMessage(tabId, { type: 'MOUNT_UTILITY_WIDGETS', zoomProfiles: true, openZoomPopover: true });
    return { success: true, mode: 'zoom_profiles' };
  }

  const isExcel =
    script.id === 'script-chatgpt-excel-batch' ||
    lowerName.includes('excel') ||
    (script.code || '').includes('autobrow-excel-hud');
  if (isExcel) {
    await sendTabMessage(tabId, { type: 'MOUNT_EXCEL_RUNNER' });
    return { success: true, mode: 'excel_hud' };
  }

  const isAutofill =
    script.id === 'script-cv-autofill' ||
    lowerName.includes('cv') ||
    lowerName.includes('autofill');
  if (isAutofill) {
    await sendTabMessage(tabId, { type: 'EXECUTE_AUTOFILL_NOW' });
    return { success: true, mode: 'autofill' };
  }

  if (
    script.id &&
    isBuiltinPortalScriptUnmodified({ id: script.id, code: script.code || '' })
  ) {
    const entry = getBuiltinPortalEntry(script.id);
    if (entry) {
      const api = getExtApi();
      if (import.meta.env.BROWSER !== 'firefox' && api?.scripting?.executeScript) {
        try {
          await Promise.resolve(
            api.scripting.executeScript({
              target: { tabId },
              files: [entry.file],
              world: 'MAIN',
            })
          );
          return { success: true, mode: 'builtin_portal' };
        } catch (err: any) {
          return {
            success: false,
            mode: 'builtin_portal',
            error: err?.message || String(err),
          };
        }
      }
      await sendTabMessage(tabId, { type: 'EXECUTE_SCRIPT_NOW', script });
      return { success: true, mode: 'builtin_portal' };
    }
  }

  if (isRecordedFlowScript(script)) {
    await sendTabMessage(tabId, { type: 'EXECUTE_SCRIPT_NOW', script });
    return { success: true, mode: 'recorded_flow' };
  }

  if (import.meta.env.BROWSER !== 'firefox') {
    if (typeof chrome !== 'undefined' && typeof (chrome as any).userScripts?.execute === 'function') {
      try {
        const execParams: any = {
          target: { tabId },
          js: [{ code: options?.wrappedCode || script.code || '' }],
        };
        if (options?.world) {
          execParams.world = options.world;
        }
        await (chrome as any).userScripts.execute(execParams);
        return { success: true, mode: 'chrome_userScripts' };
      } catch (err: any) {
        return { success: false, mode: 'chrome_userScripts', error: err?.message || String(err) };
      }
    }
  }

  return {
    success: false,
    mode: 'unsupported',
    error:
      'Ad-hoc eval/new Function execution is disabled for store security compliance. Save and enable this script (with Chrome Developer Mode enabled for chrome.userScripts) or run it as a Macro Studio workflow.',
  };
}

export async function createTab(createProperties: { url: string; active?: boolean }): Promise<any> {
  const b = getBrowserNamespace();
  if (b?.tabs?.create) {
    return await b.tabs.create(createProperties);
  }
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    return await Promise.resolve(chrome.tabs.create(createProperties));
  }
  return null;
}

export async function removeTab(tabId: number): Promise<void> {
  const b = getBrowserNamespace();
  if (b?.tabs?.remove) {
    await b.tabs.remove(tabId);
    return;
  }
  if (typeof chrome !== 'undefined' && chrome.tabs?.remove) {
    await Promise.resolve(chrome.tabs.remove(tabId));
  }
}

export async function updateTabActive(tabId: number): Promise<void> {
  const api = getExtApi();
  if (!api?.tabs?.update) return;
  try {
    await Promise.resolve(api.tabs.update(tabId, { active: true }));
  } catch {}
}

export async function focusWindow(windowId: number): Promise<void> {
  const api = getExtApi();
  if (!api?.windows?.update) return;
  try {
    await Promise.resolve(api.windows.update(windowId, { focused: true }));
  } catch {}
}

export async function queryTabs(queryInfo: any): Promise<any[]> {
  const api = getExtApi();
  if (!api?.tabs?.query) return [];
  try {
    return (await Promise.resolve(api.tabs.query(queryInfo))) || [];
  } catch {
    return [];
  }
}

export async function getTab(tabId: number): Promise<any | null> {
  const api = getExtApi();
  if (!api?.tabs?.get) return null;
  try {
    return (await Promise.resolve(api.tabs.get(tabId))) || null;
  } catch {
    return null;
  }
}

export async function reloadTab(tabId: number, bypassCache = true): Promise<boolean> {
  const api = getExtApi();
  if (!api?.tabs?.reload) return false;
  try {
    await Promise.resolve(api.tabs.reload(tabId, { bypassCache }));
    return true;
  } catch {
    return false;
  }
}

export async function setTabZoom(tabId: number, zoomFactor: number): Promise<boolean> {
  const api = getExtApi();
  if (!api?.tabs?.setZoom) return false;
  const clamped = Math.min(3, Math.max(0.3, Math.round(Number(zoomFactor || 1) * 100) / 100));
  try {
    await Promise.resolve(api.tabs.setZoom(tabId, clamped));
    return true;
  } catch {
    return false;
  }
}

export async function getTabZoom(tabId: number): Promise<number | null> {
  const api = getExtApi();
  if (!api?.tabs?.getZoom) return null;
  try {
    const z = await Promise.resolve(api.tabs.getZoom(tabId));
    return typeof z === 'number' && Number.isFinite(z) ? z : null;
  } catch {
    return null;
  }
}

export async function storageLocalGet<T = Record<string, any>>(keys: string[] | string): Promise<T> {
  const api = getExtApi();
  if (!api?.storage?.local?.get) return {} as T;
  try {
    return (await Promise.resolve(api.storage.local.get(keys))) || ({} as T);
  } catch {
    return {} as T;
  }
}

export async function storageLocalSet(items: Record<string, any>): Promise<void> {
  const api = getExtApi();
  if (!api?.storage?.local?.set) return;
  try {
    await Promise.resolve(api.storage.local.set(items));
  } catch {}
}

export async function storageLocalRemove(keys: string[] | string): Promise<void> {
  const api = getExtApi();
  if (!api?.storage?.local?.remove) return;
  try {
    await Promise.resolve(api.storage.local.remove(keys));
  } catch {}
}
