import { defineContentScript } from 'wxt/utils/define-content-script';
import type { UserScript } from '../types/script';
import { isExcelBatchTargetUrl, isHiptTargetUrl } from '../utils/matcher';
import { getExtApi, sendRuntimeMessage } from '../utils/webext';
import {
  BUILTIN_PORTAL_SCRIPT_IDS,
  getBuiltinPortalEntry,
  isBuiltinPortalScript,
  isBuiltinPortalScriptUnmodified,
} from '../utils/builtin-portal-scripts';
import { subscribeExtensionTheme } from '../utils/ui-theme';
import {
  applyElementBlockerStyle,
  buildElementBlockerCss,
  ELEMENT_BLOCKER_STORAGE_KEY,
  isBlockableUrl,
  removeElementBlockerStyle,
} from '../utils/element-blocker';
import {
  resolveZoomForUrl,
  ZOOM_PROFILES_STORAGE_KEY,
} from '../utils/automation-modules/page-utilities';
import {
  applyUiptSheetRowStatus,
  buildCsvFromUiptSheet,
  buildTableFromPortalIssuedRecords,
  buildTableFromPortalPropertyRecords,
  buildUiptSharedSheetFromTable,
  isIssuedPt10Table,
  parseCsvToTable,
  parseUiptIssuedTable,
  preserveUiptSheetProgressByPin,
  reconcileUiptSheetWithIssuedPins,
  toUiptSharedSheetClientView,
  UIPT_AUTOSYNC_JOB_STORAGE_KEY,
  UIPT_SHARED_SHEET_REMOVED_AT_KEY,
  UIPT_SHARED_SHEET_STORAGE_KEY,
  type UiptAutoSyncJob,
  type UiptIssuedSheetParsed,
  type UiptSharedSheetState,
} from '../utils/uipt-sheet-storage';

let excelHudInjectionInFlight = false;
let hiptHudInjectionInFlight = false;
let excelAutoMountTimer: number | null = null;
let lastExcelToggleAt = 0;
let hasMatchedExcelScriptOnPage = false;
let allowExcelAutoMountOnPage = false;
let allowHiptAutoMountOnPage = false;
let configuredExcelUrlPatterns: string[] | undefined = undefined;
let excelShortcutAttached = false;
let recorderRuntimePromise: Promise<any> | null = null;
let automationRuntimePromise: Promise<any> | null = null;
let utilityWidgetInjectionInFlight = false;
let elementBlockerPickerInFlight = false;
let elementBlockerStorageHooked = false;
let builtinBridgeAttached = false;
let scriptsEngineEnabled = true;
const injectedBuiltinPortalIds = new Set<string>();
const BUILTIN_PREFS_STORAGE_KEY = 'autobrow_builtin_prefs_v1';
const MAX_BUILTIN_PREFS_BYTES = 32 * 1024;
const builtinLogCounters = new Map<string, { windowStart: number; count: number }>();

function dispatchToPage(eventName: string, detail?: unknown) {
  try {
    let safeDetail = detail;
    if (detail !== undefined && detail !== null && typeof detail === 'object') {
      const cloneFn = (globalThis as any).cloneInto;
      if (typeof cloneFn === 'function') {
        safeDetail = cloneFn(detail, window);
      }
    }
    window.dispatchEvent(new CustomEvent(eventName, { detail: safeDetail }));
  } catch {}
}

function readPageEventDetail(ev: Event): any {
  const raw = (ev as CustomEvent)?.detail;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === 'object') {
    try {
      return JSON.parse(JSON.stringify(raw));
    } catch {
      return raw;
    }
  }
  return raw;
}

function toPlainArray<T = any>(raw: unknown): T[] | null {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object' && typeof (raw as any).length === 'number') {
    try {
      return Array.from(raw as ArrayLike<T>);
    } catch {
      return null;
    }
  }
  return null;
}

function attachBuiltinPortalBridge() {
  if (builtinBridgeAttached || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  builtinBridgeAttached = true;

  // 1. Live theme broadcast (Light / Dark / System) to all built-in Shadow DOM panels
  subscribeExtensionTheme((theme) => {
    try {
      document.documentElement.dataset.autobrowTheme = theme;
      dispatchToPage('autobrow:theme-change', { theme });
    } catch {}
  });

  // 2. Passive telemetry log bridge (allowlisted to built-in script IDs, rate-limited)
  window.addEventListener('autobrow:builtin-log', ((ev: Event) => {
    const detail = (ev as CustomEvent)?.detail;
    if (!detail || typeof detail.scriptId !== 'string') return;
    if (!BUILTIN_PORTAL_SCRIPT_IDS.has(detail.scriptId)) return;
    const entry = getBuiltinPortalEntry(detail.scriptId);
    if (!entry) return;

    const now = Date.now();
    const bucket = builtinLogCounters.get(detail.scriptId);
    if (!bucket || now - bucket.windowStart > 60_000) {
      builtinLogCounters.set(detail.scriptId, { windowStart: now, count: 1 });
    } else if (bucket.count >= 25) {
      return;
    } else {
      bucket.count++;
    }

    const levelRaw = String(detail.level || 'info').toLowerCase();
    const level: 'info' | 'warn' | 'error' =
      levelRaw === 'error'
        ? 'error'
        : levelRaw === 'warn' || levelRaw === 'warning'
        ? 'warn'
        : 'info';
    const message = String(detail.message || '').slice(0, 500).trim();
    if (!message) return;

    sendRuntimeMessage({
      type: 'LOG_MESSAGE',
      log: {
        scriptId: entry.id,
        scriptName: entry.script.name,
        level,
        message,
        timestamp: now,
        url: window.location.href,
      },
    });
  }) as EventListener);

  // 3. Built-in script preferences & panel positions mirror for Google Drive sync
  const hydratePrefsForScript = (scriptId: string) => {
    if (!BUILTIN_PORTAL_SCRIPT_IDS.has(scriptId)) return;
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) return;
    try {
      chrome.storage.local.get([BUILTIN_PREFS_STORAGE_KEY], (res) => {
        if (chrome.runtime?.lastError) return;
        const allPrefs = res?.[BUILTIN_PREFS_STORAGE_KEY];
        const scriptPrefs =
          allPrefs && typeof allPrefs === 'object' ? allPrefs[scriptId] : undefined;
        if (scriptPrefs && typeof scriptPrefs === 'object') {
          dispatchToPage('autobrow:builtin-prefs-hydrate', {
            scriptId,
            prefs: scriptPrefs,
          });
        }
      });
    } catch {}
  };

  window.addEventListener('autobrow:builtin-prefs-request', ((ev: Event) => {
    const detail = readPageEventDetail(ev);
    const scriptId = detail?.scriptId;
    if (typeof scriptId === 'string') {
      hydratePrefsForScript(scriptId);
    }
  }) as EventListener);

  window.addEventListener('autobrow:builtin-prefs-save', ((ev: Event) => {
    const detail = readPageEventDetail(ev);
    if (!detail || typeof detail.scriptId !== 'string') return;
    if (!BUILTIN_PORTAL_SCRIPT_IDS.has(detail.scriptId)) return;
    if (!detail.prefs || typeof detail.prefs !== 'object') return;
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) return;

    let serialized = '';
    try {
      serialized = JSON.stringify(detail.prefs);
    } catch {
      return;
    }
    if (serialized.length > MAX_BUILTIN_PREFS_BYTES) return;
    const sanitizedPrefs = JSON.parse(serialized);
    const incomingTs =
      typeof sanitizedPrefs.__updatedAt === 'number' && Number.isFinite(sanitizedPrefs.__updatedAt)
        ? sanitizedPrefs.__updatedAt
        : 0;
    const nowTs = Date.now();
    const stampedAt = incomingTs > nowTs ? incomingTs : nowTs;

    try {
      chrome.storage.local.get([BUILTIN_PREFS_STORAGE_KEY], (res) => {
        if (chrome.runtime?.lastError) return;
        const existing =
          res?.[BUILTIN_PREFS_STORAGE_KEY] && typeof res[BUILTIN_PREFS_STORAGE_KEY] === 'object'
            ? { ...res[BUILTIN_PREFS_STORAGE_KEY] }
            : {};
        existing[detail.scriptId] = {
          ...sanitizedPrefs,
          __updatedAt: stampedAt,
        };
        chrome.storage.local.set({ [BUILTIN_PREFS_STORAGE_KEY]: existing });
      });
    } catch {}
  }) as EventListener);

  // 4. Active built-in script keep-alive, background tab opening, and strict download tracking
  const runningBuiltinScripts = new Set<string>();
  let keepAlivePort: chrome.runtime.Port | null = null;
  let keepAlivePingTimer: number | null = null;

  const isPaymentDetailsPage = () =>
    window.location.href.startsWith('http://116.0.52.52:82/TaxReports/PaymentDetails');

  const isAllowedPortalOriginPage = () =>
    window.location.host === '116.0.52.52:82' || window.location.host === '116.0.52.43:7925';

  const disconnectKeepAlivePort = () => {
    if (keepAlivePingTimer !== null) {
      window.clearInterval(keepAlivePingTimer);
      keepAlivePingTimer = null;
    }
    if (keepAlivePort) {
      try {
        keepAlivePort.disconnect();
      } catch {}
      keepAlivePort = null;
    }
  };

  const ensureKeepAlivePort = () => {
    if (keepAlivePort || typeof chrome === 'undefined' || !chrome.runtime?.connect) return;
    try {
      const port = chrome.runtime.connect({ name: 'autobrow-keepalive' });
      keepAlivePort = port;
      port.onDisconnect.addListener(() => {
        if (keepAlivePort === port) {
          keepAlivePort = null;
        }
        if (runningBuiltinScripts.size > 0) {
          window.setTimeout(() => {
            if (runningBuiltinScripts.size > 0) ensureKeepAlivePort();
          }, 1000);
        }
      });
      if (keepAlivePingTimer === null) {
        keepAlivePingTimer = window.setInterval(() => {
          if (runningBuiltinScripts.size === 0) {
            disconnectKeepAlivePort();
            return;
          }
          if (keepAlivePort) {
            try {
              keepAlivePort.postMessage({ type: 'PING', timestamp: Date.now() });
            } catch {
              disconnectKeepAlivePort();
              ensureKeepAlivePort();
            }
          }
        }, 20_000);
      }
    } catch {}
  };

  const syncKeepAliveForRunningScripts = () => {
    if (runningBuiltinScripts.size > 0) {
      sendRuntimeMessage({ type: 'PORTAL_AUTOMATION_STATE', running: true });
      sendRuntimeMessage({ type: 'BACKGROUND_KEEP_ALIVE' });
      ensureKeepAlivePort();
    } else {
      sendRuntimeMessage({ type: 'PORTAL_AUTOMATION_STATE', running: false });
      disconnectKeepAlivePort();
    }
  };

  window.addEventListener('autobrow:builtin-run-state', ((ev: Event) => {
    const detail = (ev as CustomEvent)?.detail;
    if (!detail || typeof detail.scriptId !== 'string') return;
    if (!BUILTIN_PORTAL_SCRIPT_IDS.has(detail.scriptId)) return;
    const prevSize = runningBuiltinScripts.size;
    if (detail.running) {
      runningBuiltinScripts.add(detail.scriptId);
    } else {
      runningBuiltinScripts.delete(detail.scriptId);
    }
    if ((prevSize === 0 && runningBuiltinScripts.size > 0) || (prevSize > 0 && runningBuiltinScripts.size === 0)) {
      syncKeepAliveForRunningScripts();
    }
  }) as EventListener);

  window.addEventListener('autobrow:portal-issue-state', ((ev: Event) => {
    if (!isPaymentDetailsPage()) return;
    const detail = (ev as CustomEvent)?.detail;
    if (!detail || (detail.action !== 'arm' && detail.action !== 'pdf_ready' && detail.action !== 'clear')) {
      return;
    }
    sendRuntimeMessage({
      type: 'PORTAL_ISSUE_STATE',
      action: detail.action,
      pin: typeof detail.pin === 'string' ? detail.pin : undefined,
      url: window.location.href,
    });
  }) as EventListener);

  window.addEventListener('autobrow:open-background-tab', ((ev: Event) => {
    if (!isAllowedPortalOriginPage()) return;
    const rawUrl = (ev as CustomEvent)?.detail?.url;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return;
    try {
      const parsed = new URL(rawUrl, window.location.href);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      sendRuntimeMessage({ type: 'OPEN_BACKGROUND_TAB', url: parsed.href });
    } catch {}
  }) as EventListener);

  window.addEventListener('autobrow:close-current-tab', (() => {
    if (!isPaymentDetailsPage()) return;
    sendRuntimeMessage({ type: 'CLOSE_SENDER_TAB' });
  }) as EventListener);

  // 5. Cross-tab UIPT Shared Property Sheet bridge (scoped strictly to 116.0.52.52:82)
  const isUiptPortalPage = () => window.location.host === '116.0.52.52:82';
  let uiptSheetWorkerInFlight: Promise<any> | null = null;
  let uiptSheetStorageHooked = false;

  const ensureUiptSheetWorker = async (): Promise<any> => {
    const w = window as any;
    if (w.__autobrowUiptSheetWorker) return w.__autobrowUiptSheetWorker;
    if (uiptSheetWorkerInFlight) return uiptSheetWorkerInFlight;
    uiptSheetWorkerInFlight = (async () => {
      try {
        await sendRuntimeMessage({ type: 'INJECT_UIPT_SHEET_WORKER' });
        return w.__autobrowUiptSheetWorker || null;
      } finally {
        uiptSheetWorkerInFlight = null;
      }
    })();
    return uiptSheetWorkerInFlight;
  };

  const broadcastUiptSheetState = (sheet: UiptSharedSheetState | null | undefined) => {
    dispatchToPage('autobrow:uipt-sheet-state', {
      sheet: toUiptSharedSheetClientView(sheet),
    });
  };

  const emitUiptSheetOpResult = (detail: Record<string, any>) => {
    dispatchToPage('autobrow:uipt-sheet-op-result', detail);
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {}
    }, 3000);
  };

  const decodeBase64ToUtf8 = (base64: string): string => {
    const clean = String(base64 || '').replace(/^data:[^;]+;base64,/i, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  };

  const makeExportFileName = (origName: string, ext: 'xlsx' | 'csv'): string => {
    const base = String(origName || 'SearchPropertyRecords')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 80);
    return `${base || 'SearchPropertyRecords'}_updated.${ext}`;
  };

  const broadcastUiptAutoSyncState = (job: UiptAutoSyncJob | null | undefined) => {
    const valid =
      job && typeof job === 'object' && (!job.expiresAt || Date.now() <= job.expiresAt) ? job : null;
    dispatchToPage('autobrow:uipt-autosync-state', { job: valid });
  };

  if (
    isUiptPortalPage() &&
    !uiptSheetStorageHooked &&
    typeof chrome !== 'undefined' &&
    chrome.storage?.onChanged?.addListener
  ) {
    uiptSheetStorageHooked = true;
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[UIPT_SHARED_SHEET_STORAGE_KEY]) {
        broadcastUiptSheetState(
          (changes[UIPT_SHARED_SHEET_STORAGE_KEY].newValue as UiptSharedSheetState | undefined) ||
            null
        );
      }
      if (changes[UIPT_AUTOSYNC_JOB_STORAGE_KEY]) {
        broadcastUiptAutoSyncState(
          (changes[UIPT_AUTOSYNC_JOB_STORAGE_KEY].newValue as UiptAutoSyncJob | undefined) || null
        );
      }
    });
  }

  window.addEventListener('autobrow:uipt-sheet-request', (() => {
    if (!isUiptPortalPage()) return;
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) return;
    try {
      chrome.storage.local.get([UIPT_SHARED_SHEET_STORAGE_KEY], (res) => {
        if (chrome.runtime?.lastError) return;
        broadcastUiptSheetState(
          (res?.[UIPT_SHARED_SHEET_STORAGE_KEY] as UiptSharedSheetState | undefined) || null
        );
      });
    } catch {}
  }) as EventListener);

  const readStoredUiptSheet = (): Promise<UiptSharedSheetState | null> =>
    new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) {
        return resolve(null);
      }
      try {
        chrome.storage.local.get([UIPT_SHARED_SHEET_STORAGE_KEY], (res) => {
          if (chrome.runtime?.lastError) return resolve(null);
          resolve(
            (res?.[UIPT_SHARED_SHEET_STORAGE_KEY] as UiptSharedSheetState | undefined) || null
          );
        });
      } catch {
        resolve(null);
      }
    });

  const saveStoredUiptSheet = (nextSheet: UiptSharedSheetState): Promise<void> =>
    new Promise((resolve, reject) => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local?.set) {
        return resolve();
      }
      chrome.storage.local.set(
        {
          [UIPT_SHARED_SHEET_STORAGE_KEY]: nextSheet,
          [UIPT_SHARED_SHEET_REMOVED_AT_KEY]: 0,
        },
        () => {
          if (chrome.runtime?.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        }
      );
    });

  const handleIssuedSync = async (params: {
    requestId?: string;
    fileName: string;
    base64: string;
    isCsv?: boolean;
    targetMonth?: string;
    autoReconciledIssued?: boolean;
  }) => {
    const existingSheet = await readStoredUiptSheet();
    if (!existingSheet) {
      throw new Error(
        'Upload SearchPropertyRecords.xlsx first before syncing an Issued PT5 export.'
      );
    }
    let parsedIssued: UiptIssuedSheetParsed;
    if (params.isCsv || /\.csv$/i.test(params.fileName)) {
      const csvText = decodeBase64ToUtf8(params.base64);
      const table = parseCsvToTable(csvText);
      parsedIssued = parseUiptIssuedTable({
        fileName: params.fileName,
        sheetName: 'PT10_Issued_List',
        table,
        targetMonth: params.targetMonth,
      });
    } else {
      const worker = await ensureUiptSheetWorker();
      if (!worker || typeof worker.parseIssuedXlsxBase64 !== 'function') {
        throw new Error('Excel parser worker unavailable. Reload the page and try again.');
      }
      parsedIssued = worker.parseIssuedXlsxBase64(
        params.base64,
        params.fileName,
        params.targetMonth
      );
    }

    const { sheet: reconciled, stats } = reconcileUiptSheetWithIssuedPins(
      existingSheet,
      parsedIssued
    );
    await saveStoredUiptSheet(reconciled);
    broadcastUiptSheetState(reconciled);
    emitUiptSheetOpResult({
      requestId: params.requestId,
      ok: true,
      sheet: toUiptSharedSheetClientView(reconciled),
      stats,
      ...(params.autoReconciledIssued ? { autoReconciledIssued: true } : {}),
    });
  };

  window.addEventListener('autobrow:uipt-sheet-sync-issued', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    const requestId = detail?.requestId;
    if (!detail || typeof detail.base64 !== 'string' || typeof detail.fileName !== 'string') {
      emitUiptSheetOpResult({ requestId, ok: false, error: 'Invalid Issued PT5 payload.' });
      return;
    }
    try {
      await handleIssuedSync({
        requestId,
        fileName: detail.fileName,
        base64: detail.base64,
        isCsv: Boolean(detail.isCsv),
        targetMonth: typeof detail.targetMonth === 'string' ? detail.targetMonth : undefined,
      });
    } catch (err: any) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: err?.message || 'Failed to sync Issued PT5 sheet.',
      });
    }
  }) as EventListener);

  window.addEventListener('autobrow:uipt-sheet-upload', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    const requestId = detail?.requestId;
    if (!detail || typeof detail.base64 !== 'string' || typeof detail.fileName !== 'string') {
      emitUiptSheetOpResult({ requestId, ok: false, error: 'Invalid upload payload.' });
      return;
    }
    try {
      const existingSheet = await readStoredUiptSheet();
      const isCsv = Boolean(detail.isCsv) || /\.csv$/i.test(detail.fileName);
      let nextSheet: UiptSharedSheetState;
      if (isCsv) {
        const csvText = decodeBase64ToUtf8(detail.base64);
        const table = parseCsvToTable(csvText);
        if (existingSheet && isIssuedPt10Table(table)) {
          await handleIssuedSync({
            requestId,
            fileName: detail.fileName,
            base64: detail.base64,
            isCsv: true,
            autoReconciledIssued: true,
          });
          return;
        }
        nextSheet = buildUiptSharedSheetFromTable({
          fileName: detail.fileName,
          sheetName: 'Properties',
          table,
        });
      } else {
        const worker = await ensureUiptSheetWorker();
        if (!worker || typeof worker.parseXlsxBase64 !== 'function') {
          throw new Error('Excel parser worker unavailable. Reload the page and try again.');
        }
        if (
          existingSheet &&
          typeof worker.inspectXlsxBase64 === 'function' &&
          worker.inspectXlsxBase64(detail.base64)?.isIssuedPt10
        ) {
          await handleIssuedSync({
            requestId,
            fileName: detail.fileName,
            base64: detail.base64,
            isCsv: false,
            autoReconciledIssued: true,
          });
          return;
        }
        nextSheet = worker.parseXlsxBase64(detail.base64, detail.fileName);
      }

      await saveStoredUiptSheet(nextSheet);
      broadcastUiptSheetState(nextSheet);
      emitUiptSheetOpResult({
        requestId,
        ok: true,
        sheet: toUiptSharedSheetClientView(nextSheet),
      });
    } catch (err: any) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: err?.message || 'Failed to parse uploaded sheet.',
      });
    }
  }) as EventListener);

  window.addEventListener('autobrow:uipt-sheet-update-row', ((ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    if (!detail || typeof detail.pin !== 'string' || typeof detail.field !== 'string') return;
    if (
      detail.field !== 'challanIssuedStatus' &&
      detail.field !== 'calculateTaxStatus' &&
      detail.field !== 'challanPrintedStatus'
    ) {
      return;
    }
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) return;
    try {
      chrome.storage.local.get([UIPT_SHARED_SHEET_STORAGE_KEY], (res) => {
        if (chrome.runtime?.lastError) return;
        const current = res?.[UIPT_SHARED_SHEET_STORAGE_KEY] as UiptSharedSheetState | undefined;
        if (!current) return;
        const updated = applyUiptSheetRowStatus(current, {
          sheetId: typeof detail.sheetId === 'string' ? detail.sheetId : undefined,
          rowIndex: typeof detail.rowIndex === 'number' ? detail.rowIndex : undefined,
          pin: detail.pin,
          field: detail.field,
          status: String(detail.status || ''),
          note: typeof detail.note === 'string' ? detail.note : undefined,
        });
        if (updated === current) return;
        chrome.storage.local.set({ [UIPT_SHARED_SHEET_STORAGE_KEY]: updated });
      });
    } catch {}
  }) as EventListener);

  window.addEventListener('autobrow:uipt-sheet-remove', ((ev: Event) => {
    if (!isUiptPortalPage()) return;
    const requestId = readPageEventDetail(ev)?.requestId;
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.remove) {
      emitUiptSheetOpResult({ requestId, ok: false, error: 'Storage unavailable.' });
      return;
    }
    try {
      chrome.storage.local.remove([UIPT_SHARED_SHEET_STORAGE_KEY], () => {
        if (chrome.runtime?.lastError) {
          emitUiptSheetOpResult({
            requestId,
            ok: false,
            error: chrome.runtime.lastError.message,
          });
          return;
        }
        chrome.storage.local.set({ [UIPT_SHARED_SHEET_REMOVED_AT_KEY]: Date.now() }, () => {
          broadcastUiptSheetState(null);
          emitUiptSheetOpResult({ requestId, ok: true, sheet: null });
        });
      });
    } catch (err: any) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: err?.message || 'Failed to remove sheet.',
      });
    }
  }) as EventListener);

  window.addEventListener('autobrow:uipt-sheet-export', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    const requestId = detail?.requestId;
    const format: 'xlsx' | 'csv' = detail?.format === 'csv' ? 'csv' : 'xlsx';
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) {
      emitUiptSheetOpResult({ requestId, ok: false, error: 'Storage unavailable.' });
      return;
    }
    try {
      const current = await new Promise<UiptSharedSheetState | null>((resolve) => {
        chrome.storage.local.get([UIPT_SHARED_SHEET_STORAGE_KEY], (res) => {
          if (chrome.runtime?.lastError) return resolve(null);
          resolve(
            (res?.[UIPT_SHARED_SHEET_STORAGE_KEY] as UiptSharedSheetState | undefined) || null
          );
        });
      });
      if (!current) {
        emitUiptSheetOpResult({ requestId, ok: false, error: 'No shared sheet loaded.' });
        return;
      }
      if (format === 'csv') {
        const csv = buildCsvFromUiptSheet(current);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        triggerBlobDownload(blob, makeExportFileName(current.fileName, 'csv'));
      } else {
        const worker = await ensureUiptSheetWorker();
        if (!worker || typeof worker.buildXlsxUint8Array !== 'function') {
          throw new Error('Excel export worker unavailable. Try exporting CSV or reload.');
        }
        const bytes: Uint8Array = worker.buildXlsxUint8Array(current);
        const blob = new Blob([bytes as BlobPart], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        triggerBlobDownload(blob, makeExportFileName(current.fileName, 'xlsx'));
      }
      emitUiptSheetOpResult({ requestId, ok: true, format });
    } catch (err: any) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: err?.message || 'Failed to export sheet.',
      });
    }
  }) as EventListener);

  window.addEventListener('autobrow:uipt-sheet-ingest-properties', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    const requestId = detail?.requestId;
    const records = toPlainArray<Record<string, unknown>>(detail?.records);
    if (!detail || !records || records.length === 0) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: 'No property records captured from SearchProperty grid.',
      });
      return;
    }
    try {
      const existingSheet = await readStoredUiptSheet();
      const table = buildTableFromPortalPropertyRecords(records);
      const built = buildUiptSharedSheetFromTable({
        fileName:
          typeof detail.fileName === 'string' && detail.fileName.trim()
            ? detail.fileName.trim()
            : 'PortalAutoSync_SearchProperty.xlsx',
        sheetName: 'Properties',
        table,
      });
      const nextSheet = preserveUiptSheetProgressByPin(built, existingSheet);
      if (detail.filterScope && typeof detail.filterScope === 'object') {
        nextSheet.filterScope = detail.filterScope;
      }
      await saveStoredUiptSheet(nextSheet);
      broadcastUiptSheetState(nextSheet);
      emitUiptSheetOpResult({
        requestId,
        ok: true,
        sheet: toUiptSharedSheetClientView(nextSheet),
        propertiesCount: nextSheet.rows.length,
      });
    } catch (err: any) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: err?.message || 'Failed to ingest property records.',
      });
    }
  }) as EventListener);

  window.addEventListener('autobrow:uipt-sheet-ingest-issued', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    const requestId = detail?.requestId;
    const records = toPlainArray<Record<string, unknown>>(detail?.records);
    if (!detail || !records) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: 'Invalid Issued PT5 records payload.',
      });
      return;
    }
    try {
      const existingSheet = await readStoredUiptSheet();
      if (!existingSheet) {
        throw new Error('SearchProperty sheet not found. Sync Properties first.');
      }
      const table = buildTableFromPortalIssuedRecords(records);
      const parsedIssued = parseUiptIssuedTable({
        fileName:
          typeof detail.fileName === 'string' && detail.fileName.trim()
            ? detail.fileName.trim()
            : 'PortalAutoSync_IssuedPT5.xlsx',
        sheetName: 'PT10_Issued_List',
        table,
        targetMonth: typeof detail.targetMonth === 'string' ? detail.targetMonth : undefined,
      });
      const { sheet: reconciled, stats } = reconcileUiptSheetWithIssuedPins(
        existingSheet,
        parsedIssued
      );
      await saveStoredUiptSheet(reconciled);
      broadcastUiptSheetState(reconciled);
      emitUiptSheetOpResult({
        requestId,
        ok: true,
        sheet: toUiptSharedSheetClientView(reconciled),
        stats,
      });
    } catch (err: any) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: err?.message || 'Failed to reconcile Issued PT5 records.',
      });
    }
  }) as EventListener);

  const readStoredAutoSyncJob = (): Promise<UiptAutoSyncJob | null> =>
    new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) {
        return resolve(null);
      }
      try {
        chrome.storage.local.get([UIPT_AUTOSYNC_JOB_STORAGE_KEY], (res) => {
          if (chrome.runtime?.lastError) return resolve(null);
          const job = res?.[UIPT_AUTOSYNC_JOB_STORAGE_KEY] as UiptAutoSyncJob | undefined;
          if (!job || typeof job !== 'object') return resolve(null);
          if (job.expiresAt && Date.now() > job.expiresAt) return resolve(null);
          resolve(job);
        });
      } catch {
        resolve(null);
      }
    });

  const writeStoredAutoSyncJob = (job: UiptAutoSyncJob): Promise<void> =>
    new Promise((resolve, reject) => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local?.set) {
        return resolve();
      }
      chrome.storage.local.set({ [UIPT_AUTOSYNC_JOB_STORAGE_KEY]: job }, () => {
        if (chrome.runtime?.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve();
      });
    });

  window.addEventListener('autobrow:uipt-autosync-start', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    const requestId = detail?.requestId;
    const targetUrl = typeof detail?.targetUrl === 'string' ? detail.targetUrl.trim() : '';
    const stage =
      detail?.stage === 'sync_properties' ? 'sync_properties' : 'sync_issued';
    if (!targetUrl.startsWith('http://116.0.52.52:82/')) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: 'Invalid auto-sync target URL.',
      });
      return;
    }
    try {
      const now = Date.now();
      const job: UiptAutoSyncJob = {
        jobId:
          typeof detail?.jobId === 'string' && detail.jobId.trim()
            ? detail.jobId.trim()
            : `ab_sync_${now}_${Math.random().toString(36).slice(2, 8)}`,
        stage,
        startedAt: now,
        updatedAt: now,
        expiresAt: now + 5 * 60_000,
        targetMonth: typeof detail?.targetMonth === 'string' ? detail.targetMonth : '',
        originUrl: typeof detail?.originUrl === 'string' ? detail.originUrl : window.location.href,
        progressText:
          typeof detail?.progressText === 'string'
            ? detail.progressText
            : 'Starting background portal sync…',
        ...(typeof detail?.propertiesCount === 'number'
          ? { propertiesCount: detail.propertiesCount }
          : {}),
        ...(detail?.filterScope && typeof detail.filterScope === 'object'
          ? { filterScope: detail.filterScope }
          : {}),
      };
      await writeStoredAutoSyncJob(job);
      const tabRes = await sendRuntimeMessage({
        type: 'OPEN_BACKGROUND_TAB',
        url: targetUrl,
        trackAsAutoSync: true,
      });
      if (tabRes && tabRes.success === false) {
        throw new Error(tabRes.error || 'Failed to open background sync tab.');
      }
      broadcastUiptAutoSyncState(job);
      emitUiptSheetOpResult({ requestId, ok: true, job });
    } catch (err: any) {
      emitUiptSheetOpResult({
        requestId,
        ok: false,
        error: err?.message || 'Failed to start background sync.',
      });
    }
  }) as EventListener);

  window.addEventListener('autobrow:uipt-autosync-update', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    if (!detail || typeof detail.jobId !== 'string') return;
    try {
      const current = await readStoredAutoSyncJob();
      if (!current || current.jobId !== detail.jobId) return;
      if (current.stage === 'cancelled' && detail.stage !== 'cancelled') return;
      const updated: UiptAutoSyncJob = {
        ...current,
        ...(detail.stage === 'sync_issued' ||
        detail.stage === 'sync_properties' ||
        detail.stage === 'done' ||
        detail.stage === 'error' ||
        detail.stage === 'cancelled'
          ? { stage: detail.stage }
          : {}),
        ...(typeof detail.progressText === 'string' ? { progressText: detail.progressText } : {}),
        ...(typeof detail.propertiesCount === 'number'
          ? { propertiesCount: detail.propertiesCount }
          : {}),
        ...(typeof detail.issuedCount === 'number' ? { issuedCount: detail.issuedCount } : {}),
        ...(detail.stats && typeof detail.stats === 'object' ? { stats: detail.stats } : {}),
        ...(typeof detail.error === 'string' ? { error: detail.error } : {}),
        updatedAt: Date.now(),
      };
      await writeStoredAutoSyncJob(updated);
      broadcastUiptAutoSyncState(updated);
    } catch {}
  }) as EventListener);

  window.addEventListener('autobrow:uipt-autosync-cancel', (async (ev: Event) => {
    if (!isUiptPortalPage()) return;
    const detail = readPageEventDetail(ev);
    try {
      const current = await readStoredAutoSyncJob();
      if (!current) return;
      if (detail?.jobId && current.jobId !== detail.jobId) return;
      const updated: UiptAutoSyncJob = {
        ...current,
        stage: 'cancelled',
        progressText: 'Sync cancelled by user.',
        updatedAt: Date.now(),
      };
      await writeStoredAutoSyncJob(updated);
      broadcastUiptAutoSyncState(updated);
    } catch {}
  }) as EventListener);

  window.addEventListener('autobrow:uipt-autosync-query', (async () => {
    if (!isUiptPortalPage()) return;
    const job = await readStoredAutoSyncJob();
    broadcastUiptAutoSyncState(job);
  }) as EventListener);

  window.addEventListener('autobrow:close-autosync-tab', (() => {
    if (!isUiptPortalPage()) return;
    sendRuntimeMessage({ type: 'CLOSE_SENDER_TAB', reason: 'uipt_autosync' });
  }) as EventListener);
}

function applyElementBlockerForUrl(targetUrl?: string) {
  if (typeof document === 'undefined' || typeof chrome === 'undefined' || !chrome.storage?.local) return;
  const url = targetUrl || window.location.href;
  if (!isBlockableUrl(url)) return;
  try {
    chrome.storage.local.get(['autobrow_settings', ELEMENT_BLOCKER_STORAGE_KEY], (res) => {
      if (chrome.runtime?.lastError) return;
      const settings = res?.autobrow_settings;
      if (settings && settings.enableElementBlocker === false) {
        removeElementBlockerStyle(document);
        return;
      }
      const rules = Array.isArray(res?.[ELEMENT_BLOCKER_STORAGE_KEY])
        ? res[ELEMENT_BLOCKER_STORAGE_KEY]
        : [];
      const css = buildElementBlockerCss(rules, url);
      applyElementBlockerStyle(document, css);
    });
  } catch {}
}

function syncZoomWidgetForUrl(targetUrl?: string) {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  const url = targetUrl || window.location.href;
  if (!url.startsWith('http')) return;
  try {
    chrome.storage.local.get([ZOOM_PROFILES_STORAGE_KEY], (res) => {
      if (chrome.runtime?.lastError) return;
      const cfg = res?.[ZOOM_PROFILES_STORAGE_KEY];
      const matched = cfg ? resolveZoomForUrl(url, cfg) : null;
      const w = window as any;
      if (matched) {
        waitForBody(() => triggerUtilityWidgets({ hardRefresh: false, zoomProfiles: true }));
      } else if (w.__autobrowUtilityBridge) {
        w.__autobrowUtilityBridge.configure({ hardRefresh: false, zoomProfiles: false });
      }
    });
  } catch {}
}

function attachElementBlockerStorageListener() {
  if (elementBlockerStorageHooked) return;
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged?.addListener) return;
  elementBlockerStorageHooked = true;
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.autobrow_settings || changes[ELEMENT_BLOCKER_STORAGE_KEY]) {
      applyElementBlockerForUrl(window.location.href);
    }
    if (changes[ZOOM_PROFILES_STORAGE_KEY]) {
      syncZoomWidgetForUrl(window.location.href);
    }
    if (changes[BUILTIN_PREFS_STORAGE_KEY]) {
      const nextAll = changes[BUILTIN_PREFS_STORAGE_KEY].newValue;
      const prevAll = changes[BUILTIN_PREFS_STORAGE_KEY].oldValue;
      if (nextAll && typeof nextAll === 'object') {
        for (const scriptId of injectedBuiltinPortalIds) {
          const nextScriptPrefs = (nextAll as Record<string, unknown>)[scriptId];
          if (!nextScriptPrefs || typeof nextScriptPrefs !== 'object') continue;
          const prevScriptPrefs =
            prevAll && typeof prevAll === 'object'
              ? (prevAll as Record<string, unknown>)[scriptId]
              : undefined;
          let changed = true;
          try {
            changed = JSON.stringify(nextScriptPrefs) !== JSON.stringify(prevScriptPrefs);
          } catch {}
          if (changed) {
            dispatchToPage('autobrow:builtin-prefs-hydrate', {
              scriptId,
              prefs: nextScriptPrefs,
            });
          }
        }
      }
    }
  });
}

function triggerElementBlockerPicker() {
  const w = window as any;
  if (w.__autobrowElementBlockerPicker) {
    w.__autobrowElementBlockerPicker.start();
    return;
  }
  w.__autobrowPendingBlockerPickerStart = true;
  if (elementBlockerPickerInFlight) return;
  elementBlockerPickerInFlight = true;
  if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
    sendRuntimeMessage({ type: 'INJECT_ELEMENT_BLOCKER_PICKER' }).finally(() => {
      elementBlockerPickerInFlight = false;
    });
  } else {
    elementBlockerPickerInFlight = false;
  }
}

function isHardRefreshUserScript(script: UserScript): boolean {
  const lowerName = (script.name || '').toLowerCase();
  return script.id === 'script-hard-refresh' || lowerName.includes('hard refresh');
}

function isZoomProfileUserScript(script: UserScript): boolean {
  const lowerName = (script.name || '').toLowerCase();
  return script.id === 'script-zoom-profiles' || lowerName.includes('zoom profile');
}

function triggerUtilityWidgets(opts: {
  hardRefresh?: boolean;
  zoomProfiles?: boolean;
  openZoomPopover?: boolean;
}) {
  const w = window as any;
  if (w.__autobrowUtilityBridge) {
    w.__autobrowUtilityBridge.configure(opts);
    return;
  }

  w.__autobrowPendingUtilityConfig = {
    ...(w.__autobrowPendingUtilityConfig || {}),
    ...opts,
  };
  if (utilityWidgetInjectionInFlight) return;
  utilityWidgetInjectionInFlight = true;

  if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
    sendRuntimeMessage({ type: 'INJECT_UTILITY_WIDGETS', ...opts }).finally(() => {
      utilityWidgetInjectionInFlight = false;
    });
  } else {
    utilityWidgetInjectionInFlight = false;
  }
}

async function ensureRecorderRuntime(): Promise<any> {
  const w = window as any;
  if (w.__autobrowRecorderBridge) {
    return w.__autobrowRecorderBridge;
  }
  if (!recorderRuntimePromise) {
    recorderRuntimePromise = sendRuntimeMessage({ type: 'INJECT_RECORDER_RUNTIME' })
      .then(() => (window as any).__autobrowRecorderBridge || null)
      .finally(() => {
        recorderRuntimePromise = null;
      });
  }
  return recorderRuntimePromise;
}

async function ensureAutomationRuntime(): Promise<any> {
  const w = window as any;
  if (w.__autobrowAutomationBridge) {
    return w.__autobrowAutomationBridge;
  }
  if (!automationRuntimePromise) {
    automationRuntimePromise = sendRuntimeMessage({ type: 'INJECT_AUTOMATION_RUNTIME' })
      .then(() => (window as any).__autobrowAutomationBridge || null)
      .finally(() => {
        automationRuntimePromise = null;
      });
  }
  return automationRuntimePromise;
}

function attachExcelShortcutOnce() {
  if (excelShortcutAttached || typeof window === 'undefined') return;
  excelShortcutAttached = true;
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (
      !e.repeat &&
      e.altKey &&
      e.shiftKey &&
      (e.key === 'H' || e.key === 'h' || e.code === 'KeyH') &&
      ((window as any).__autobrowExcelBridge ||
        hasMatchedExcelScriptOnPage ||
        isExcelBatchTargetUrl(window.location.href, true, configuredExcelUrlPatterns))
    ) {
      e.preventDefault();
      triggerExcelHudAction('toggle');
    }
  });
}

function isExcelUserScript(script: UserScript): boolean {
  const lowerName = (script.name || '').toLowerCase();
  return (
    script.id === 'script-chatgpt-excel-batch' ||
    lowerName.includes('excel') ||
    lowerName.includes('knowsights')
  );
}

function triggerExcelHudAction(action: 'mount' | 'mount_manual' | 'toggle' = 'mount') {
  if (action === 'toggle') {
    const now = Date.now();
    if (now - lastExcelToggleAt < 180) return;
    lastExcelToggleAt = now;
  }

  const w = window as any;
  if (w.__autobrowExcelBridge) {
    if (action === 'toggle') {
      w.__autobrowExcelBridge.toggle();
    } else {
      w.__autobrowExcelBridge.mount(action === 'mount_manual');
    }
    return;
  }

  w.__autobrowPendingExcelAction = action;
  if (excelHudInjectionInFlight) return;
  excelHudInjectionInFlight = true;

  if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
    sendRuntimeMessage({ type: 'INJECT_EXCEL_HUD', action }).finally(() => {
      excelHudInjectionInFlight = false;
    });
  } else {
    excelHudInjectionInFlight = false;
  }
}

function hasActiveHiptAutonomousSession(): boolean {
  try {
    return (
      typeof window.sessionStorage !== 'undefined' &&
      window.sessionStorage.getItem('autobrow_hipt_autonomous_active_v1') === '1'
    );
  } catch {
    return false;
  }
}

function triggerHiptHudAction(action: 'mount' | 'mount_manual' | 'toggle' = 'mount') {
  const w = window as any;
  if (w.__autobrowHiptBridge) {
    if (action === 'toggle') {
      w.__autobrowHiptBridge.toggle();
    } else {
      w.__autobrowHiptBridge.mount(action === 'mount_manual');
    }
    return;
  }

  w.__autobrowPendingHiptAction = action;
  if (hiptHudInjectionInFlight) return;
  hiptHudInjectionInFlight = true;

  if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
    sendRuntimeMessage({ type: 'INJECT_HIPT_HUD', action }).finally(() => {
      hiptHudInjectionInFlight = false;
    });
  } else {
    hiptHudInjectionInFlight = false;
  }
}

function scheduleIdleExcelAutoMount(targetUrl?: string) {
  if (!allowExcelAutoMountOnPage) return;
  const url = targetUrl || window.location.href;
  const matchesTarget =
    hasMatchedExcelScriptOnPage || isExcelBatchTargetUrl(url, false, configuredExcelUrlPatterns);
  if (!matchesTarget) return;
  if (excelAutoMountTimer !== null) return;

  const runWhenReady = () => {
    excelAutoMountTimer = null;
    if (!allowExcelAutoMountOnPage) return;
    if (
      hasMatchedExcelScriptOnPage ||
      isExcelBatchTargetUrl(window.location.href, false, configuredExcelUrlPatterns)
    ) {
      triggerExcelHudAction('mount');
    }
  };

  if (typeof window !== 'undefined' && typeof (window as any).requestIdleCallback === 'function') {
    excelAutoMountTimer = window.setTimeout(() => {
      (window as any).requestIdleCallback(runWhenReady, { timeout: 1200 });
    }, 150);
  } else {
    excelAutoMountTimer = window.setTimeout(runWhenReady, 250);
  }
}

let lastHandledSpaUrl = '';
let spaDetectorAttached = false;

function handleSpaRouteChange(nextUrl: string, force = false) {
  if (!nextUrl || !nextUrl.startsWith('http')) return;
  if (!force && nextUrl === lastHandledSpaUrl) return;
  lastHandledSpaUrl = nextUrl;
    applyElementBlockerForUrl(nextUrl);
    const w = window as any;
    if (w.__autobrowHiptBridge) {
      w.__autobrowHiptBridge.handleRouteChange(nextUrl);
    } else if (
      isHiptTargetUrl(nextUrl) &&
      (hasActiveHiptAutonomousSession() || allowHiptAutoMountOnPage)
    ) {
      waitForBody(() => triggerHiptHudAction('mount'));
    }
    sendRuntimeMessage<{
      scripts?: UserScript[];
      scriptsEnabled?: boolean;
      excelAutoMount?: boolean;
      hiptAutoMount?: boolean;
      excelUrlPatterns?: string[];
      hasMatchedZoomRule?: boolean;
    }>({ type: 'GET_SCRIPTS_FOR_URL', url: nextUrl }).then((res) => {
      if (!res) {
        if (w.__autobrowExcelBridge) {
          w.__autobrowExcelBridge.handleRouteChange(nextUrl);
        }
        return;
      }
      scriptsEngineEnabled = res.scriptsEnabled !== false;
      allowExcelAutoMountOnPage = Boolean(res.excelAutoMount);
      allowHiptAutoMountOnPage = Boolean(res.hiptAutoMount);
      if (!w.__autobrowHiptBridge && allowHiptAutoMountOnPage && isHiptTargetUrl(nextUrl)) {
        waitForBody(() => triggerHiptHudAction('mount'));
      }
      if (Array.isArray(res.excelUrlPatterns)) {
        configuredExcelUrlPatterns = res.excelUrlPatterns;
      }
      const matched: UserScript[] = res?.scripts || [];
      const matchedBuiltinIds = matched
        .filter((s) => BUILTIN_PORTAL_SCRIPT_IDS.has(s.id))
        .map((s) => s.id);
      dispatchToPage('autobrow:builtin-route-sync', {
        url: nextUrl,
        matchedIds: matchedBuiltinIds,
      });
      const isMatchedScript = matched.some((s) => isExcelUserScript(s));
      const isMatchedUrl = isExcelBatchTargetUrl(nextUrl, false, configuredExcelUrlPatterns);
      const isMatched = isMatchedScript || isMatchedUrl;
      hasMatchedExcelScriptOnPage = isMatchedScript;
      if (w.__autobrowExcelBridge) {
        w.__autobrowExcelBridge.handleRouteChange(nextUrl, isMatched);
      }
      if (w.__autobrowUtilityBridge) {
        w.__autobrowUtilityBridge.configure({ hardRefresh: false, zoomProfiles: Boolean(res.hasMatchedZoomRule) });
      } else if (res.hasMatchedZoomRule) {
        waitForBody(() => triggerUtilityWidgets({ hardRefresh: false, zoomProfiles: true }));
      }
      for (const s of matched) {
        if (
          (isBuiltinPortalScriptUnmodified(s) ||
            (isBuiltinPortalScript(s) && s.builtinUserModified !== true)) &&
          !injectedBuiltinPortalIds.has(s.id)
        ) {
          executeScript(s, false);
        }
      }
      if (isMatched) {
        attachExcelShortcutOnce();
        if (allowExcelAutoMountOnPage) {
          scheduleIdleExcelAutoMount(nextUrl);
        }
      }
    });
}

function attachLocalSpaRouteDetector() {
  if (spaDetectorAttached || typeof window === 'undefined') return;
  spaDetectorAttached = true;
  const check = () => {
    if (window.location.href !== lastHandledSpaUrl) handleSpaRouteChange(window.location.href);
  };
  const scheduleChecks = () => {
    window.setTimeout(check, 40);
    window.setTimeout(check, 220);
  };
  window.addEventListener('popstate', check);
  window.addEventListener('hashchange', check);
  window.addEventListener('click', scheduleChecks, { capture: true, passive: true });
  window.addEventListener('keyup', scheduleChecks, { capture: true, passive: true });
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  main() {
    const g = typeof globalThis !== 'undefined' ? globalThis : window;
    if (typeof (g as any).GM_log === 'undefined') {
      (g as any).GM_log = console.log.bind(console, '[Autobrow]');
    }
    if (typeof (g as any).GM_notification === 'undefined') {
      (g as any).GM_notification = (text: string, title?: string) =>
        console.log('[Autobrow Notification]', title || 'Autobrow', text);
    }

    initContentScript();
    listenForExtensionEvents();
  },
});

function listenForExtensionEvents() {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'APPLY_STEALTH') {
      ensureAutomationRuntime().then((rt) => sendResponse(rt?.applyStealth?.() ?? { applied: false, patches: [] }));
      return true;
    }

    if (message.type === 'START_ELEMENT_PICKER') {
      ensureAutomationRuntime().then((rt) =>
        rt?.startElementPicker ? rt.startElementPicker().then((selector: string | null) => sendResponse({ selector })) : sendResponse({ selector: null })
      );
      return true;
    }

    if (message.type === 'PICK_ELEMENT_FOR_MACRO') {
      ensureAutomationRuntime().then((rt) =>
        rt?.pickElementForMacro
          ? rt.pickElementForMacro(message.stepId, message.workflowId, ensureRecorderRuntime).then(sendResponse)
          : sendResponse({ cancelled: true })
      );
      return true;
    }

    if (message.type === 'EXECUTE_AUTOFILL_NOW') {
      ensureAutomationRuntime().then((rt) =>
        rt?.executeAutofillNow ? rt.executeAutofillNow().then(sendResponse) : sendResponse({ error: 'Runtime unavailable' })
      );
      return true;
    }

    if (message.type === 'DISMISS_OVERLAYS_NOW') {
      ensureAutomationRuntime().then((rt) => sendResponse(rt?.dismissOverlaysNow?.() ?? { dismissedCount: 0, dismissedSelectors: [] }));
      return true;
    }

    if (message.type === 'START_RECORDING_FLOW') {
      ensureRecorderRuntime().then((rec) => {
        const started = rec?.start?.({ showFloatingControl: true }) ?? false;
        sendResponse({ started });
      });
      return true;
    }

    if (message.type === 'STOP_RECORDING_FLOW') {
      ensureRecorderRuntime().then((rec) => {
        const actions = rec?.stop?.() ?? [];
        const baseTitle = (document.title || 'Recorded Flow').slice(0, 35);
        const code =
          rec?.generateUserScript?.(actions, {
            targetUrl: window.location.href,
            scriptName: baseTitle + ' Flow',
          }) ?? '';
        const macroWorkflow = rec?.generateMacroWorkflow?.(actions, {
          targetUrl: window.location.href,
          name: baseTitle + ' Macro',
        });
        sendResponse({ actions, code, macroWorkflow });
      });
      return true;
    }

    if (message.type === 'GET_RECORDER_STATUS') {
      const rec = (window as any).__autobrowRecorderBridge;
      sendResponse({
        isRecording: rec?.isCurrentlyRecording?.() ?? false,
        isPaused: rec?.isCurrentlyPaused?.() ?? false,
        actionsCount: rec?.getActions?.()?.length ?? 0,
      });
      return false;
    }

    if (message.type === 'EXECUTE_MACRO_STEP') {
      ensureAutomationRuntime().then((rt) =>
        rt?.executeMacroStep ? rt.executeMacroStep(message.step).then(sendResponse) : sendResponse({ success: false, message: 'Runtime unavailable' })
      );
      return true;
    }

    if (message.type === 'EXECUTE_MACRO_WORKFLOW') {
      ensureAutomationRuntime().then((rt) =>
        rt?.executeMacroWorkflow
          ? rt.executeMacroWorkflow(message.workflow).then(sendResponse)
          : sendResponse({ success: false, executedSteps: 0, totalSteps: 0, message: 'Runtime unavailable', extractedData: {} })
      );
      return true;
    }

    if (message.type === 'SNAPSHOT_FILLED_FIELDS') {
      ensureRecorderRuntime().then((rec) => {
        const fields = rec?.snapshotFilledFields?.() ?? {};
        sendResponse({ success: true, count: Object.keys(fields).length, fields });
      });
      return true;
    }

    if (message.type === 'MOUNT_EXCEL_RUNNER') {
      triggerExcelHudAction('mount_manual');
      sendResponse({ success: true, mode: 'excel_hud' });
      return false;
    }

    if (message.type === 'TOGGLE_EXCEL_HUD') {
      triggerExcelHudAction('toggle');
      sendResponse({ success: true });
      return false;
    }

    if (message.type === 'MOUNT_HIPT_HUD') {
      triggerHiptHudAction('mount_manual');
      sendResponse({ success: true, mode: 'hipt_hud' });
      return false;
    }

    if (message.type === 'TOGGLE_HIPT_HUD') {
      triggerHiptHudAction('toggle');
      sendResponse({ success: true });
      return false;
    }

    if (message.type === 'MOUNT_UTILITY_WIDGETS') {
      triggerUtilityWidgets({
        hardRefresh: message.hardRefresh,
        zoomProfiles: message.zoomProfiles,
        openZoomPopover: message.openZoomPopover,
      });
      sendResponse({ success: true });
      return false;
    }

    if (message.type === 'START_ELEMENT_BLOCKER_PICKER') {
      waitForBody(() => triggerElementBlockerPicker());
      sendResponse({ success: true });
      return false;
    }

    if (message.type === 'PORTAL_DOWNLOAD_EVENT') {
      dispatchToPage('autobrow:portal-download', {
        state: message.state,
        downloadId: message.downloadId,
        filename: message.filename || '',
        url: message.url || '',
      });
      sendResponse({ success: true });
      return false;
    }

    if (message.type === 'CHATGPT_ROUTE_CHANGED') {
      handleSpaRouteChange(message.url || window.location.href);
      sendResponse({ success: true });
      return false;
    }

    if (message.type === 'SCRIPTS_ENGINE_TOGGLED') {
      scriptsEngineEnabled = Boolean(message.enabled);
      if (!scriptsEngineEnabled) {
        dispatchToPage('autobrow:builtin-route-sync', {
          url: window.location.href,
          matchedIds: [],
        });
      } else {
        handleSpaRouteChange(window.location.href, true);
      }
      sendResponse({ success: true, enabled: scriptsEngineEnabled });
      return false;
    }

    if (message.type === 'EXECUTE_SCRIPT_NOW') {
      if (!scriptsEngineEnabled) {
        sendResponse({ error: 'Scripts engine is turned off' });
        return false;
      }
      const script: UserScript = message.script;
      if (script) {
        executeScript(script, true);
        sendResponse({ success: true, scriptName: script.name });
      } else {
        sendResponse({ error: 'No script provided' });
      }
      return false;
    }
  });
}

async function initContentScript() {
  if (!window.location.protocol.startsWith('http')) {
    return;
  }

  // Fast synchronous check for same-tab active recorder session
  let hasSessionStorageRecording = false;
  try {
    hasSessionStorageRecording =
      typeof window.sessionStorage !== 'undefined' &&
      !!window.sessionStorage.getItem('autobrow_active_recording_session');
  } catch {}

  if (hasSessionStorageRecording) {
    waitForBody(() => {
      ensureRecorderRuntime().then((rec) => rec?.restoreSessionIfActive?.().catch?.(() => {}));
    });
  }

  const currentUrl = window.location.href;
  lastHandledSpaUrl = currentUrl;
  attachLocalSpaRouteDetector();
  attachBuiltinPortalBridge();
  attachElementBlockerStorageListener();
  applyElementBlockerForUrl(currentUrl);

  const hasActiveHiptBulkSession =
    isHiptTargetUrl(currentUrl) && hasActiveHiptAutonomousSession();
  if (hasActiveHiptBulkSession) {
    waitForBody(() => triggerHiptHudAction('mount'));
  }

  try {
    const response = await sendRuntimeMessage<{
      scripts?: UserScript[];
      scriptsEnabled?: boolean;
      hasActiveRecording?: boolean;
      excelAutoMount?: boolean;
      hiptAutoMount?: boolean;
      excelUrlPatterns?: string[];
      hasMatchedZoomRule?: boolean;
      enableHardRefreshWidget?: boolean;
      enableZoomProfileWidget?: boolean;
    }>({
      type: 'GET_SCRIPTS_FOR_URL',
      url: currentUrl,
    });

    scriptsEngineEnabled = response?.scriptsEnabled !== false;

    allowHiptAutoMountOnPage = Boolean(response?.hiptAutoMount);
    if (!hasActiveHiptBulkSession && allowHiptAutoMountOnPage && isHiptTargetUrl(currentUrl)) {
      waitForBody(() => triggerHiptHudAction('mount'));
    }

    if (response?.hasMatchedZoomRule) {
      waitForBody(() => {
        triggerUtilityWidgets({
          hardRefresh: false,
          zoomProfiles: true,
        });
      });
    }

    allowExcelAutoMountOnPage = Boolean(response?.excelAutoMount);
    if (Array.isArray(response?.excelUrlPatterns)) {
      configuredExcelUrlPatterns = response.excelUrlPatterns;
    }

    if (isExcelBatchTargetUrl(currentUrl, true, configuredExcelUrlPatterns)) {
      attachExcelShortcutOnce();
      if (allowExcelAutoMountOnPage && isExcelBatchTargetUrl(currentUrl, false, configuredExcelUrlPatterns)) {
        scheduleIdleExcelAutoMount(currentUrl);
      }
    }

    if (!hasSessionStorageRecording && response?.hasActiveRecording) {
      waitForBody(() => {
        ensureRecorderRuntime().then((rec) => rec?.restoreSessionIfActive?.().catch?.(() => {}));
      });
    }

    if (!response || !response.scripts || response.scripts.length === 0) {
      return;
    }

    const scripts: UserScript[] = response.scripts;

    // Group scripts by run-at stage
    const startScripts = scripts.filter((s) => s.runAt === 'document-start');
    const bodyScripts = scripts.filter((s) => s.runAt === 'document-body');
    const endScripts = scripts.filter((s) => s.runAt === 'document-end');
    const idleScripts = scripts.filter((s) => s.runAt === 'document-idle' || !s.runAt);

    for (const script of startScripts) {
      executeScript(script);
    }

    if (bodyScripts.length > 0) {
      waitForBody(() => {
        for (const script of bodyScripts) {
          executeScript(script);
        }
      });
    }

    if (endScripts.length > 0) {
      if (document.readyState === 'loading') {
        document.addEventListener(
          'DOMContentLoaded',
          () => {
            for (const script of endScripts) {
              executeScript(script);
            }
          },
          { once: true }
        );
      } else {
        for (const script of endScripts) {
          executeScript(script);
        }
      }
    }

    if (idleScripts.length > 0) {
      const runIdle = () => {
        for (const script of idleScripts) {
          executeScript(script);
        }
      };

      if (document.readyState === 'complete') {
        if ('requestIdleCallback' in window) {
          (window as any).requestIdleCallback(runIdle);
        } else {
          setTimeout(runIdle, 50);
        }
      } else {
        window.addEventListener(
          'load',
          () => {
            if ('requestIdleCallback' in window) {
              (window as any).requestIdleCallback(runIdle);
            } else {
              setTimeout(runIdle, 50);
            }
          },
          { once: true }
        );
      }
    }
  } catch (err) {
    console.debug('[Autobrow] Script initialization skipped or blocked:', err);
  }
}

function waitForBody(callback: () => void) {
  if (document.body) {
    callback();
    return;
  }
  document.addEventListener('DOMContentLoaded', () => callback(), { once: true });
}

function injectBuiltinPortalScript(script: UserScript, manualRun: boolean = false): boolean {
  const entry = getBuiltinPortalEntry(script.id);
  if (!entry) return false;
  if (manualRun && injectedBuiltinPortalIds.has(script.id)) {
    dispatchToPage('autobrow:builtin-command', {
      scriptId: script.id,
      action: 'reopen',
    });
    return true;
  }
  if (!manualRun && injectedBuiltinPortalIds.has(script.id)) return true;
  injectedBuiltinPortalIds.add(script.id);

  waitForBody(() => {
    if (import.meta.env.BROWSER === 'firefox') {
      const api = getExtApi();
      const srcUrl = api?.runtime?.getURL?.(entry.file);
      if (srcUrl && typeof document !== 'undefined') {
        const el = document.createElement('script');
        el.src = srcUrl;
        el.async = false;
        el.onload = () => el.remove();
        el.onerror = () => el.remove();
        (document.head || document.documentElement).appendChild(el);
      }
    } else {
      sendRuntimeMessage({
        type: 'INJECT_BUILTIN_PORTAL_SCRIPT',
        scriptId: script.id,
      });
    }
  });

  sendRuntimeMessage({
    type: 'LOG_MESSAGE',
    log: {
      scriptId: script.id,
      scriptName: script.name,
      level: 'info',
      message: manualRun
        ? 'Built-in portal script executed manually in MAIN world'
        : 'Built-in portal script auto-executed in MAIN world',
      timestamp: Date.now(),
      url: window.location.href,
    },
  });
  return true;
}

function executeScript(script: UserScript, manualRun: boolean = false) {
  if (isExcelUserScript(script)) {
    hasMatchedExcelScriptOnPage = true;
    attachExcelShortcutOnce();
    if (manualRun) {
      triggerExcelHudAction('mount_manual');
    } else if (allowExcelAutoMountOnPage) {
      scheduleIdleExcelAutoMount(window.location.href);
    } else {
      return;
    }
    sendRuntimeMessage({
      type: 'LOG_MESSAGE',
      log: {
        scriptId: script.id,
        scriptName: script.name,
        level: 'info',
        message: manualRun
          ? 'Excel Batch Runner HUD launched manually'
          : 'Excel Batch Runner HUD auto-mounted on configured URL',
        timestamp: Date.now(),
        url: window.location.href,
      },
    });
    return;
  }

  if (isHardRefreshUserScript(script)) {
    return;
  }

  if (isZoomProfileUserScript(script)) {
    if (manualRun) {
      waitForBody(() =>
        triggerUtilityWidgets({ hardRefresh: false, zoomProfiles: true, openZoomPopover: true })
      );
    } else {
      syncZoomWidgetForUrl(window.location.href);
    }
    return;
  }

  if (
    isBuiltinPortalScriptUnmodified(script) ||
    (isBuiltinPortalScript(script) && script.builtinUserModified !== true)
  ) {
    injectBuiltinPortalScript(script, manualRun);
    return;
  }

  ensureAutomationRuntime().then((rt) => rt?.executeUserScript?.(script));
}
