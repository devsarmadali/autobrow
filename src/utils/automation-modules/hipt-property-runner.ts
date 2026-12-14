/**
 * Autobrow - HIPT (Punjab Highway Immovable Property Tax) Property HUD & Automation Engine
 * Consolidates Single-mode static autofill + Bulk Excel/CSV property unit automation.
 * 100% DOM-safe (zero innerHTML / outerHTML / insertAdjacentHTML) for strict AMO/CWS compliance.
 */
import { clearElement } from '../dom-safe';
import {
  isHiptAddEditPropertyUrl,
  isHiptNewPropertyUrl,
  isHiptTargetUrl,
} from '../matcher';
import {
  buildHiptStatusExportWorkbook,
  buildHiptTemplateWorkbook,
  buildUpdatedHiptCsv,
  DEFAULT_HIPT_STATIC_CONFIG,
  formatCnicDashed,
  HIPT_DROPDOWN_CATALOG,
  HiptBulkUnitRecord,
  HiptOccupierEntry,
  HiptOwnerEntry,
  HiptScannedCatalog,
  HiptStaticDefaults,
  normalizeCnicDigits,
  normalizeCollapsedText,
  normalizeCompareText,
  normalizeUnitKey,
  parseRowsToHiptUnits,
  parseShareFraction,
  parseWorkbookToTable,
  splitPipeValues,
  workbookToUint8Array,
} from './hipt-schema';

export type HiptHudMode = 'single' | 'bulk';
export type HiptRunPhase = 'idle' | 'running' | 'done' | 'stopped' | 'skipped' | 'error';

export interface HiptCompletedEntry {
  unitKey: string;
  propertyNo: string;
  serialNo: string;
  savedAt: number;
  fileName?: string;
}

interface PersistedBulkState {
  fileName: string;
  sheetNames: string[];
  activeSheet: string;
  rawTable: unknown[][];
  records: HiptBulkUnitRecord[];
  activeIndex: number;
}

class HiptAbortedError extends Error {
  constructor(msg = 'Stopped by user') {
    super(msg);
    this.name = 'HiptAbortedError';
  }
}

const STORAGE_KEYS = {
  CONFIG: 'autobrow_hipt_config_v1',
  BULK: 'autobrow_hipt_bulk_state_v1',
  CATALOG: 'autobrow_hipt_scanned_catalog_v1',
  MODE: 'autobrow_hipt_mode_v1',
  LEDGER: 'autobrow_hipt_completed_ledger_v1',
};

const PLACEHOLDER_REGEX = /^(please\s*select|--|choose)/i;

const HUD_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }

.panel {
  --ink: #17233a;
  --ink-2: #44526b;
  --mute: #64748b;
  --line: #e2e8f0;
  --wash: #f4f6fa;
  --surface: #ffffff;
  --teal: #0b7a66;
  --teal-wash: #ddf2ec;
  --amber: #92570a;
  --amber-wash: #fcefd6;
  --red: #b42318;
  --red-wash: #fde7e4;
  --blue: #1d4ed8;
  --blue-wash: #dbeafe;
  --sans: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
  --mono: ui-monospace, "Cascadia Mono", Consolas, monospace;

  position: fixed;
  right: 18px;
  bottom: 18px;
  width: 344px;
  max-width: calc(100vw - 24px);
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.08), 0 18px 36px -12px rgba(15, 23, 42, 0.28);
  font: 12px/1.4 var(--sans);
  z-index: 2147483647;
  overflow: hidden;
}

button, input, select, summary { font: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled, input:disabled, select:disabled { cursor: not-allowed; opacity: 0.55; }

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 40px;
  padding: 0 8px 0 12px;
  cursor: pointer;
  user-select: none;
  border-bottom: 1px solid transparent;
}
.panel.open .head { border-bottom-color: var(--line); }

.ttl { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ttl strong { font-size: 12.5px; font-weight: 700; white-space: nowrap; }

.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 19px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--wash);
  color: var(--ink-2);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}
.pill i { width: 6px; height: 6px; border-radius: 50%; background: #94a3b8; display: inline-block; }
.panel[data-phase="running"] .pill { background: var(--teal-wash); color: var(--teal); }
.panel[data-phase="running"] .pill i { background: var(--teal); animation: pulse 1.2s ease-in-out infinite; }
.panel[data-phase="done"] .pill { background: var(--teal-wash); color: var(--teal); }
.panel[data-phase="done"] .pill i { background: var(--teal); }
.panel[data-phase="stopped"] .pill,
.panel[data-phase="skipped"] .pill { background: var(--amber-wash); color: var(--amber); }
.panel[data-phase="stopped"] .pill i,
.panel[data-phase="skipped"] .pill i { background: var(--amber); }
.panel[data-phase="error"] .pill { background: var(--red-wash); color: var(--red); }
.panel[data-phase="error"] .pill i { background: var(--red); }
@keyframes pulse { 50% { opacity: 0.35; } }

.icons { display: flex; gap: 2px; }
.icon-btn {
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--mute);
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.icon-btn:hover { background: var(--wash); color: var(--ink); }
.icon-btn.close:hover { background: var(--red-wash); color: var(--red); }

.top-bar { padding: 8px 10px 10px; border-bottom: 1px solid var(--line); }
.rowline { display: flex; gap: 6px; align-items: center; }

.tabs {
  position: relative;
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 3px;
  background: var(--wash);
  border-radius: 9px;
}
.tab {
  height: 26px;
  border: 0;
  background: transparent;
  border-radius: 7px;
  font-weight: 600;
  font-size: 11.5px;
  color: var(--ink-2);
}
.tab.active {
  background: var(--ink);
  color: #ffffff;
}

.btn {
  height: 30px;
  border: 0;
  border-radius: 8px;
  padding: 0 11px;
  font-weight: 600;
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
}
.btn.primary { background: var(--teal); color: #ffffff; }
.btn.primary:hover:not(:disabled) { filter: brightness(1.07); }
.btn.secondary { background: var(--wash); color: var(--ink); border: 1px solid var(--line); }
.btn.secondary:hover:not(:disabled) { background: #e8edf5; }
.btn.danger { background: var(--red); color: #ffffff; }
.btn.danger.armed { background: #7d1a11; box-shadow: 0 0 0 3px var(--red-wash); }
.btn.sm { height: 26px; padding: 0 9px; font-size: 11px; }

.body {
  display: none;
  padding: 12px;
  max-height: calc(100vh - 170px);
  overflow-y: auto;
}
.panel.open .body { display: block; }

.desc { margin: 0 0 10px; font-size: 11.5px; color: var(--ink-2); }

.sec {
  margin-top: 8px;
  border-top: 1px solid var(--line);
  padding-top: 8px;
}
.sec:first-of-type { margin-top: 0; border-top: 0; padding-top: 0; }
.sec summary {
  cursor: pointer;
  font-weight: 650;
  font-size: 11.5px;
  color: var(--ink-2);
  user-select: none;
  margin-bottom: 6px;
}

.stack { display: grid; gap: 7px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.field { min-width: 0; }
.field label {
  display: block;
  margin-bottom: 3px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-2);
}
.field input[type="text"],
.field input[type="number"],
.field select {
  width: 100%;
  height: 28px;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
  background: #ffffff;
  padding: 0 8px;
  font-size: 11.5px;
  color: var(--ink);
}

.check-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  color: var(--ink-2);
  cursor: pointer;
  user-select: none;
}
.check-row input { margin: 0; }

.btn-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }

.stats-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
  margin: 8px 0;
}
.stat-box {
  background: var(--wash);
  border-radius: 7px;
  padding: 5px 4px;
  text-align: center;
}
.stat-box b { display: block; font-size: 13px; font-weight: 700; }
.stat-box span { font-size: 9.5px; color: var(--mute); }

.queue-list {
  max-height: 155px;
  overflow-y: auto;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fafbfd;
  margin: 6px 0 8px;
}
.queue-empty {
  padding: 12px;
  text-align: center;
  color: var(--mute);
  font-size: 11px;
}
.queue-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--line);
  cursor: pointer;
  font-size: 11px;
}
.queue-item:last-child { border-bottom: 0; }
.queue-item:hover { background: #eef2f8; }
.queue-item.active { background: var(--teal-wash); }
.queue-meta { min-width: 0; flex: 1; }
.queue-title { font-weight: 650; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.queue-sub { font-size: 10px; color: var(--mute); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.badge {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 650;
  text-transform: uppercase;
  flex-shrink: 0;
}
.badge.pending { background: var(--wash); color: var(--ink-2); }
.badge.filled { background: var(--blue-wash); color: var(--blue); }
.badge.saved { background: var(--teal-wash); color: var(--teal); }
.badge.error { background: var(--red-wash); color: var(--red); }

.msg {
  margin: 8px 0 0;
  padding: 7px 9px;
  border-radius: 8px;
  background: var(--wash);
  color: var(--ink-2);
  font-size: 11px;
  word-break: break-word;
}
.msg.ok { background: var(--teal-wash); color: #075c4c; }
.msg.warn { background: var(--amber-wash); color: var(--amber); }
.msg.error { background: var(--red-wash); color: var(--red); }

.log-box {
  height: 92px;
  overflow-y: auto;
  margin-top: 6px;
  padding: 6px 8px;
  background: var(--wash);
  border-radius: 7px;
  font: 10px/1.45 var(--mono);
  color: var(--ink-2);
}
.log-line.success { color: #075c4c; }
.log-line.warn { color: var(--amber); }
.log-line.error { color: var(--red); }

.bar { height: 3px; background: var(--wash); }
.bar i { display: block; height: 100%; width: 0%; background: var(--teal); transition: width 0.2s; }
`;

export class HiptPropertyRunner {
  private static instance: HiptPropertyRunner | null = null;

  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private panelEl: HTMLElement | null = null;

  private mode: HiptHudMode = 'single';
  private phase: HiptRunPhase = 'idle';
  private isOpen = false;
  private manualLaunch = false;
  private closedForUrl = '';

  private config: HiptStaticDefaults = { ...DEFAULT_HIPT_STATIC_CONFIG };
  private scannedCatalog: HiptScannedCatalog = {};
  private currentWorkbookBytes: Uint8Array | null = null;
  private completedLedger: Record<string, HiptCompletedEntry> = {};
  private linkedCsvHandle: any = null;
  private bulkState: PersistedBulkState = {
    fileName: '',
    sheetNames: [],
    activeSheet: '',
    rawTable: [],
    records: [],
    activeIndex: 0,
  };

  private runSeq = 0;
  private activeRunId = 0;
  private stopArmed = false;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private routeTimer: ReturnType<typeof setInterval> | null = null;
  private lastCheckedUrl = '';
  private saveListenerAttachedTo: WeakSet<HTMLElement> = new WeakSet();

  private logLines: Array<{ text: string; level: 'info' | 'success' | 'warn' | 'error' }> = [];
  private statusText = 'Ready.';
  private statusKind: 'neutral' | 'ok' | 'warn' | 'error' = 'neutral';

  // UI refs (inside Shadow DOM)
  private pillTextEl: HTMLElement | null = null;
  private progressBarFillEl: HTMLElement | null = null;
  private singleTabBtn: HTMLButtonElement | null = null;
  private bulkTabBtn: HTMLButtonElement | null = null;
  private primaryActionBtn: HTMLButtonElement | null = null;
  private stopBtn: HTMLButtonElement | null = null;
  private singlePaneEl: HTMLElement | null = null;
  private bulkPaneEl: HTMLElement | null = null;
  private msgEl: HTMLElement | null = null;
  private logBoxEl: HTMLElement | null = null;
  private queueListEl: HTMLElement | null = null;
  private statsEls: Record<string, HTMLElement> = {};
  private sheetSelectEl: HTMLSelectElement | null = null;
  private sheetWrapEl: HTMLElement | null = null;
  private fileLabelEl: HTMLElement | null = null;
  private csvLinkLabelEl: HTMLElement | null = null;
  private fieldInputs: Map<string, HTMLInputElement> = new Map();
  private fieldCheckboxes: Map<string, HTMLInputElement> = new Map();
  private datalistEls: Map<string, HTMLDataListElement> = new Map();

  private constructor() {
    this.loadPersistedState();
    void this.hydrateFromExtensionStorage();
  }

  public static getInstance(): HiptPropertyRunner {
    if (!HiptPropertyRunner.instance) {
      HiptPropertyRunner.instance = new HiptPropertyRunner();
    }
    return HiptPropertyRunner.instance;
  }

  public static resetForTests(): void {
    if (HiptPropertyRunner.instance?.routeTimer) {
      clearInterval(HiptPropertyRunner.instance.routeTimer);
    }
    if (HiptPropertyRunner.instance?.stopTimer) {
      clearTimeout(HiptPropertyRunner.instance.stopTimer);
    }
    HiptPropertyRunner.instance = null;
  }

  public static mount(manualLaunch = false): HiptPropertyRunner {
    const inst = HiptPropertyRunner.getInstance();
    inst.mountInternal(manualLaunch);
    return inst;
  }

  public static toggleVisibility(): void {
    const inst = HiptPropertyRunner.getInstance();
    if (!inst.host || !inst.host.isConnected) {
      inst.mountInternal(true);
      inst.setOpen(true);
      return;
    }
    const hidden = inst.host.style.display === 'none';
    inst.host.style.display = hidden ? 'block' : 'none';
  }

  public static handleRouteChange(url: string): void {
    const inst = HiptPropertyRunner.getInstance();
    inst.onRouteUpdate(url);
  }

  // =========================================================================
  // PERSISTENCE
  // =========================================================================

  private getExtensionStorageArea(): chrome.storage.StorageArea | null {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        return chrome.storage.local;
      }
    } catch {}
    return null;
  }

  private async extStorageGet(keys: string[]): Promise<Record<string, any>> {
    const area = this.getExtensionStorageArea();
    if (!area) return {};
    return new Promise((resolve) => {
      try {
        let settled = false;
        const finish = (items: any) => {
          if (settled) return;
          settled = true;
          resolve(items && typeof items === 'object' ? items : {});
        };
        const maybePromise = (area as any).get(keys, finish);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(finish, () => finish({}));
        }
      } catch {
        resolve({});
      }
    });
  }

  private extStorageSet(items: Record<string, any>): void {
    const area = this.getExtensionStorageArea();
    if (!area) return;
    try {
      const maybePromise = (area as any).set(items, () => {});
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {}
  }

  private loadPersistedState(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const savedMode = localStorage.getItem(STORAGE_KEYS.MODE);
      if (savedMode === 'single' || savedMode === 'bulk') {
        this.mode = savedMode;
      }
      const rawCfg = localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg);
        this.config = { ...DEFAULT_HIPT_STATIC_CONFIG, ...parsed };
      }
      const rawLedger = localStorage.getItem(STORAGE_KEYS.LEDGER);
      if (rawLedger) {
        const parsedLedger = JSON.parse(rawLedger);
        if (parsedLedger && typeof parsedLedger === 'object') {
          this.completedLedger = parsedLedger;
        }
      }
      const rawBulk = localStorage.getItem(STORAGE_KEYS.BULK);
      if (rawBulk) {
        const parsed = JSON.parse(rawBulk);
        this.bulkState = {
          fileName: parsed.fileName || '',
          sheetNames: Array.isArray(parsed.sheetNames) ? parsed.sheetNames : [],
          activeSheet: parsed.activeSheet || '',
          rawTable: Array.isArray(parsed.rawTable) ? parsed.rawTable : [],
          records: Array.isArray(parsed.records) ? parsed.records : [],
          activeIndex: Number.isFinite(parsed.activeIndex) ? parsed.activeIndex : 0,
        };
        this.ensureRecordKeys(this.bulkState.records);
        this.reconcileRecordsWithLedger(this.bulkState.records);
      }
      const rawCatalog = localStorage.getItem(STORAGE_KEYS.CATALOG);
      if (rawCatalog) {
        this.scannedCatalog = JSON.parse(rawCatalog) || {};
      }
    } catch {
      // Ignore storage failures
    }
  }

  public async hydrateFromExtensionStorage(): Promise<void> {
    try {
      const data = await this.extStorageGet([
        STORAGE_KEYS.LEDGER,
        STORAGE_KEYS.BULK,
        STORAGE_KEYS.CONFIG,
        STORAGE_KEYS.MODE,
        STORAGE_KEYS.CATALOG,
      ]);

      let changed = false;
      const storedLedger = data[STORAGE_KEYS.LEDGER];
      if (storedLedger && typeof storedLedger === 'object') {
        for (const [k, entry] of Object.entries(storedLedger as Record<string, HiptCompletedEntry>)) {
          if (!entry || typeof entry !== 'object') continue;
          const prev = this.completedLedger[k];
          if (!prev || (entry.savedAt || 0) > (prev.savedAt || 0)) {
            this.completedLedger[k] = entry;
            changed = true;
          }
        }
      }

      const hasLsMode = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.MODE);
      if ((data[STORAGE_KEYS.MODE] === 'single' || data[STORAGE_KEYS.MODE] === 'bulk') && !hasLsMode) {
        this.mode = data[STORAGE_KEYS.MODE];
        changed = true;
      }

      const hasLsCfg = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (data[STORAGE_KEYS.CONFIG] && typeof data[STORAGE_KEYS.CONFIG] === 'object' && !hasLsCfg) {
        this.config = { ...DEFAULT_HIPT_STATIC_CONFIG, ...data[STORAGE_KEYS.CONFIG] };
        changed = true;
      }

      const hasLsCat = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.CATALOG);
      if (data[STORAGE_KEYS.CATALOG] && typeof data[STORAGE_KEYS.CATALOG] === 'object' && !hasLsCat) {
        this.scannedCatalog = data[STORAGE_KEYS.CATALOG];
        changed = true;
      }

      const storedBulk = data[STORAGE_KEYS.BULK];
      if (storedBulk && typeof storedBulk === 'object' && Array.isArray(storedBulk.records)) {
        if (this.bulkState.records.length === 0 && storedBulk.records.length > 0) {
          this.bulkState = {
            fileName: storedBulk.fileName || '',
            sheetNames: Array.isArray(storedBulk.sheetNames) ? storedBulk.sheetNames : [],
            activeSheet: storedBulk.activeSheet || '',
            rawTable: Array.isArray(storedBulk.rawTable) ? storedBulk.rawTable : [],
            records: storedBulk.records,
            activeIndex: Number.isFinite(storedBulk.activeIndex) ? storedBulk.activeIndex : 0,
          };
          changed = true;
        }
      }

      this.ensureRecordKeys(this.bulkState.records);
      const { restoredDoneCount } = this.reconcileRecordsWithLedger(this.bulkState.records);
      if (restoredDoneCount > 0) changed = true;

      const cur = this.getActiveRecord();
      if (cur && cur.status === 'saved') {
        const nextPending = this.findNextPendingIndex();
        if (nextPending >= 0 && nextPending !== this.bulkState.activeIndex) {
          this.bulkState.activeIndex = nextPending;
          changed = true;
        }
      }

      if (changed && this.host) {
        this.syncInputsFromConfig();
        this.refreshDatalists();
        this.renderAll();
      }
    } catch {
      // Ignore extension storage hydration errors
    }
  }

  private ensureRecordKeys(records: HiptBulkUnitRecord[]): void {
    for (const rec of records) {
      if (!rec.unitKey) {
        rec.unitKey = rec.unit?.propertyNo
          ? `${rec.unit.highway || this.config.highway}::${rec.unit.propertyNo}`
          : rec.id;
      }
    }
  }

  private saveCompletedLedger(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.LEDGER, JSON.stringify(this.completedLedger));
      }
    } catch {}
    this.extStorageSet({ [STORAGE_KEYS.LEDGER]: this.completedLedger });
  }

  private saveConfig(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(this.config));
      }
    } catch {}
    this.extStorageSet({ [STORAGE_KEYS.CONFIG]: this.config });
  }

  private saveMode(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.MODE, this.mode);
      }
    } catch {}
    this.extStorageSet({ [STORAGE_KEYS.MODE]: this.mode });
  }

  private saveBulkState(): void {
    const toStore: PersistedBulkState = {
      ...this.bulkState,
      rawTable: this.bulkState.rawTable.length <= 5000 ? this.bulkState.rawTable : [],
    };
    this.extStorageSet({ [STORAGE_KEYS.BULK]: toStore });
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.BULK, JSON.stringify(toStore));
      }
    } catch {
      // Retry localStorage without rawTable if quota exceeded
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEYS.BULK, JSON.stringify({ ...toStore, rawTable: [] }));
        }
      } catch {}
    }
  }

  private saveScannedCatalog(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.CATALOG, JSON.stringify(this.scannedCatalog));
      }
    } catch {}
    this.extStorageSet({ [STORAGE_KEYS.CATALOG]: this.scannedCatalog });
  }

  private reconcileRecordsWithLedger(
    records: HiptBulkUnitRecord[]
  ): { csvDoneCount: number; ledgerDoneCount: number; restoredDoneCount: number } {
    this.ensureRecordKeys(records);
    let csvDoneCount = 0;
    let ledgerDoneCount = 0;
    let ledgerUpdated = false;

    for (const rec of records) {
      const k = normalizeUnitKey(rec.unitKey);
      if (!k) continue;
      if (rec.status === 'saved') {
        csvDoneCount++;
        if (!this.completedLedger[k]) {
          this.completedLedger[k] = {
            unitKey: rec.unitKey,
            propertyNo: rec.unit.propertyNo,
            serialNo: rec.unit.serialNo,
            savedAt: rec.updatedAt || Date.now(),
            fileName: this.bulkState.fileName,
          };
          ledgerUpdated = true;
        }
      } else if (this.completedLedger[k]) {
        rec.status = 'saved';
        rec.updatedAt = this.completedLedger[k].savedAt;
        ledgerDoneCount++;
      }
    }

    if (ledgerUpdated) {
      this.saveCompletedLedger();
    }

    return {
      csvDoneCount,
      ledgerDoneCount,
      restoredDoneCount: csvDoneCount + ledgerDoneCount,
    };
  }

  private markRecordDone(rec: HiptBulkUnitRecord, reason: string): void {
    const now = Date.now();
    rec.status = 'saved';
    rec.updatedAt = now;
    const key = normalizeUnitKey(rec.unitKey);
    if (key) {
      this.completedLedger[key] = {
        unitKey: rec.unitKey,
        propertyNo: rec.unit.propertyNo,
        serialNo: rec.unit.serialNo,
        savedAt: now,
        fileName: this.bulkState.fileName,
      };
      this.saveCompletedLedger();
    }
    this.addLog(
      `${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`} (Prop ${rec.unit.propertyNo || '—'}) marked Done (${reason}).`,
      'success'
    );
    if (this.linkedCsvHandle) {
      void this.writeUpdatedCsvToLinkedFile();
    }
  }

  private async writeUpdatedCsvToLinkedFile(): Promise<void> {
    if (!this.linkedCsvHandle || typeof this.linkedCsvHandle.createWritable !== 'function') return;
    try {
      const csvText = buildUpdatedHiptCsv(this.bulkState.rawTable, this.bulkState.records);
      const writable = await this.linkedCsvHandle.createWritable();
      await writable.write(csvText);
      await writable.close();
      if (this.csvLinkLabelEl) {
        this.csvLinkLabelEl.textContent = `Linked CSV auto-synced at ${new Date().toLocaleTimeString()}`;
      }
    } catch (err: any) {
      this.addLog(`Could not auto-write linked CSV: ${err?.message || err}`, 'warn');
    }
  }

  // =========================================================================
  // LIFECYCLE & ROUTE WATCHER
  // =========================================================================

  private mountInternal(manualLaunch: boolean): void {
    if (typeof document === 'undefined' || !document.body) return;
    this.manualLaunch = manualLaunch;

    if (!this.host) {
      this.buildHudDom();
    }

    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (!manualLaunch && url && url === this.closedForUrl) {
      return;
    }

    if (this.host && !this.host.isConnected) {
      document.body.appendChild(this.host);
    }
    if (this.host) {
      this.host.style.display = 'block';
    }

    if (manualLaunch) {
      this.setOpen(true);
    }

    this.attachSaveButtonWatcher();
    this.startRouteWatcher();
    this.renderAll();

    if (!manualLaunch && isHiptNewPropertyUrl(url) && this.mode === 'single' && this.config.singleAutoRun) {
      this.maybeTriggerAutoSingleFill();
    }
  }

  private startRouteWatcher(): void {
    if (this.routeTimer) return;
    this.lastCheckedUrl = typeof window !== 'undefined' ? window.location.href : '';
    this.routeTimer = setInterval(() => {
      if (typeof window === 'undefined' || !document.body) return;
      const cur = window.location.href;
      if (cur !== this.lastCheckedUrl) {
        this.lastCheckedUrl = cur;
        this.onRouteUpdate(cur);
      } else {
        this.attachSaveButtonWatcher();
      }
    }, 700);
  }

  private onRouteUpdate(url: string): void {
    if (!this.host) return;
    const onAddEdit = isHiptAddEditPropertyUrl(url);
    if (!onAddEdit && !this.manualLaunch && this.phase !== 'running') {
      if (this.host.isConnected) {
        this.host.style.display = 'none';
      }
      return;
    }

    if (onAddEdit) {
      if (url !== this.closedForUrl) {
        if (!this.host.isConnected && document.body) {
          document.body.appendChild(this.host);
        }
        this.host.style.display = 'block';
      }
      this.attachSaveButtonWatcher();

      if (isHiptNewPropertyUrl(url) && this.phase !== 'running') {
        if (this.mode === 'single' && this.config.singleAutoRun) {
          this.maybeTriggerAutoSingleFill();
        } else if (this.mode === 'bulk' && this.config.autoCueNextOnNewForm) {
          const nextIdx = this.findNextPendingIndex();
          if (nextIdx >= 0) {
            this.bulkState.activeIndex = nextIdx;
            this.saveBulkState();
            const nextRec = this.bulkState.records[nextIdx];
            this.setStatus(
              `Fresh form ready. Click "Fill Current Row" for ${nextRec.unitKey || `Row #${nextRec.rowNumbers.join(',')}`}.`,
              'neutral'
            );
            this.renderBulkQueue();
          }
        }
      }
    } else if (isHiptTargetUrl(url) && this.manualLaunch) {
      this.host.style.display = 'block';
    }
  }

  private attachSaveButtonWatcher(): void {
    if (typeof document === 'undefined') return;
    const saveBtn = this.findGlobalSaveButton();
    if (!saveBtn || this.saveListenerAttachedTo.has(saveBtn)) return;
    this.saveListenerAttachedTo.add(saveBtn);
    saveBtn.addEventListener('click', () => {
      if (this.mode !== 'bulk' || this.phase === 'running') return;
      const rec = this.getActiveRecord();
      if (rec && rec.status === 'filled') {
        this.markRecordDone(rec, 'Save clicked');
        this.advanceToNextPending();
        this.saveBulkState();
        this.renderBulkQueue();
      }
    });
  }

  private async maybeTriggerAutoSingleFill(): Promise<void> {
    if (this.activeRunId) return;
    await this.sleep(this.config.delayMs);
    if (this.hasExistingEntryOnForm()) {
      this.setPhase('skipped');
      this.setStatus('Form already has Highway or Mauza selected — skipped auto-fill.', 'warn');
      return;
    }
    await this.startSingleFill();
  }

  private hasExistingEntryOnForm(): boolean {
    const hw = HiptPropertyRunner.findFormControl('highwayId');
    const mauza = HiptPropertyRunner.findFormControl('dcRatePropertyAreaLocation');
    const hwText = hw ? HiptPropertyRunner.readNgSelectDisplayText(hw) : '';
    const mauzaText = mauza ? HiptPropertyRunner.readNgSelectDisplayText(mauza) : '';
    return Boolean(hwText || mauzaText);
  }

  // =========================================================================
  // PURE DOM & ANGULAR <ng-select> PRIMITIVES (Static + Exported for Tests)
  // =========================================================================

  public static isVisible(el: Element | null | undefined): boolean {
    if (!el || !(el as any).isConnected) return false;
    const htmlEl = el as HTMLElement;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(htmlEl);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    if (typeof htmlEl.getClientRects === 'function') {
      return htmlEl.getClientRects().length > 0 || htmlEl.style?.display !== 'none';
    }
    return true;
  }

  public static realClick(el: Element | null | undefined): void {
    if (!el) return;
    const htmlEl = el as HTMLElement;
    let clientX = 0;
    let clientY = 0;
    if (typeof htmlEl.getBoundingClientRect === 'function') {
      const r = htmlEl.getBoundingClientRect();
      clientX = r.left + r.width / 2;
      clientY = r.top + r.height / 2;
    }
    const view = typeof window !== 'undefined' ? window : undefined;
    const opts: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      view,
      button: 0,
      detail: 1,
      clientX,
      clientY,
    };
    if (typeof MouseEvent === 'function') {
      for (const type of ['mouseover', 'mousemove', 'mousedown']) {
        htmlEl.dispatchEvent(new MouseEvent(type, opts));
      }
    }
    try {
      htmlEl.focus?.({ preventScroll: true });
    } catch {}
    if (typeof MouseEvent === 'function') {
      for (const type of ['mouseup', 'click']) {
        htmlEl.dispatchEvent(new MouseEvent(type, opts));
      }
    } else if (typeof htmlEl.click === 'function') {
      htmlEl.click();
    }
  }

  public static getSectionCard(
    section: 'owner' | 'occupier' | 'dcRate',
    root: ParentNode = document
  ): HTMLElement | null {
    const pattern =
      section === 'owner'
        ? /owner.?s\s+information/i
        : section === 'occupier'
        ? /occupier.?s\s+information/i
        : /dc\s+rate\s+information/i;
    const cards = Array.from(root.querySelectorAll('.card')) as HTMLElement[];
    for (const card of cards) {
      const hdr = card.querySelector('.card-header');
      if (hdr && pattern.test(hdr.textContent || '')) {
        return card;
      }
    }
    return null;
  }

  public static findFormControl(
    controlName: string,
    scope: ParentNode = document
  ): HTMLElement | null {
    const targetLower = controlName.toLowerCase();
    const candidates = Array.from(scope.querySelectorAll('[formcontrolname], [formControlName]')) as HTMLElement[];
    for (const el of candidates) {
      const attr =
        el.getAttribute('formcontrolname') ||
        el.getAttribute('formControlName') ||
        '';
      if (attr.toLowerCase() === targetLower) {
        return el;
      }
    }
    return null;
  }

  public static readNgSelectDisplayText(el: HTMLElement): string {
    const labels = Array.from(el.querySelectorAll('.ng-value-label')) as HTMLElement[];
    if (labels.length > 0) {
      return labels
        .map((l) => (l.textContent || '').trim())
        .filter((t) => t && !PLACEHOLDER_REGEX.test(t))
        .join(' | ');
    }
    const singleVal = el.querySelector('.ng-value') as HTMLElement | null;
    if (singleVal) {
      const t = (singleVal.textContent || '').trim();
      return PLACEHOLDER_REGEX.test(t) ? '' : t;
    }
    return '';
  }

  private static getNgSelectOptions(el: HTMLElement): HTMLElement[] {
    let panel = el.querySelector('.ng-dropdown-panel') as HTMLElement | null;
    if (!panel && typeof document !== 'undefined') {
      const panels = Array.from(document.querySelectorAll('.ng-dropdown-panel')) as HTMLElement[];
      panel = panels.find((p) => HiptPropertyRunner.isVisible(p)) || panels[panels.length - 1] || null;
    }
    if (!panel) return [];
    return Array.from(
      panel.querySelectorAll('.ng-option:not(.ng-option-disabled):not(.ng-optgroup)')
    ) as HTMLElement[];
  }

  private static matchNgOption(
    options: HTMLElement[],
    wanted: string
  ): { el: HTMLElement; text: string; partial: boolean } | null {
    const rows = options
      .map((o) => {
        const lbl = o.querySelector('.ng-option-label') as HTMLElement | null;
        const text = (lbl ? lbl.textContent : o.textContent || '').trim();
        return { el: o, text };
      })
      .filter((r) => r.text && !PLACEHOLDER_REGEX.test(r.text));

    if (rows.length === 0) return null;

    const targetNorm = normalizeCompareText(wanted);
    const targetCollapsed = normalizeCollapsedText(wanted);
    if (!targetNorm) return null;

    // 1. Exact trimmed/normalized match
    const exactNorm = rows.find((r) => normalizeCompareText(r.text) === targetNorm);
    if (exactNorm) return { ...exactNorm, partial: false };

    // 2. Collapsed-whitespace exact match (handles "Mitroo,On Road" vs "Mitroo, On Road")
    const exactCollapsed = rows.find((r) => normalizeCollapsedText(r.text) === targetCollapsed);
    if (exactCollapsed) return { ...exactCollapsed, partial: false };

    // Guard against partial matching pure numbers (e.g. "1" matching "10")
    if (/^\d+$/.test(targetCollapsed)) {
      return null;
    }

    // 3. StartsWith match (unique or first)
    const startsWithMatches = rows.filter((r) =>
      normalizeCollapsedText(r.text).startsWith(targetCollapsed)
    );
    if (startsWithMatches.length === 1) {
      return { ...startsWithMatches[0], partial: true };
    }

    // 4. Unique contains match
    const containsMatches = rows.filter((r) =>
      normalizeCollapsedText(r.text).includes(targetCollapsed)
    );
    if (containsMatches.length === 1) {
      return { ...containsMatches[0], partial: true };
    }

    return null;
  }

  private static closeNgSelect(el: HTMLElement): void {
    if (!el.classList.contains('ng-select-opened')) return;
    const arrow =
      (el.querySelector('.ng-arrow-wrapper') as HTMLElement | null) ||
      (el.querySelector('.ng-select-container') as HTMLElement | null);
    if (arrow) {
      HiptPropertyRunner.realClick(arrow);
    }
    if (el.classList.contains('ng-select-opened')) {
      const searchInput = el.querySelector('.ng-input input') as HTMLInputElement | null;
      if (searchInput) {
        try {
          searchInput.blur();
        } catch {}
      }
      if (typeof document !== 'undefined') {
        const neutralHeader = document.querySelector('.card-header') as HTMLElement | null;
        if (neutralHeader) {
          HiptPropertyRunner.realClick(neutralHeader);
        }
      }
    }
  }

  public async selectNgSelect(
    el: HTMLElement,
    wanted: string,
    options?: {
      timeoutMs?: number;
      settleMs?: number;
      multiple?: boolean;
      allowEmptySkip?: boolean;
      label?: string;
      runId?: number;
    }
  ): Promise<{ selectedText: string; partial: boolean; skipped?: boolean }> {
    const trimmed = String(wanted || '').trim();
    if (!trimmed) {
      return { selectedText: '', partial: false, skipped: true };
    }

    const timeoutMs = options?.timeoutMs ?? this.config.waitTimeoutMs;
    const settleMs = options?.settleMs ?? this.config.settleMs;
    const isMultiple = Boolean(options?.multiple || el.classList.contains('ng-select-multiple'));
    const targets = isMultiple ? splitPipeValues(trimmed) : [trimmed];
    const label = options?.label || el.getAttribute('formcontrolname') || 'dropdown';

    // Wait for control to be enabled and not loading
    const ready = await this.waitForCondition(
      () =>
        !el.classList.contains('ng-select-disabled') &&
        !el.querySelector('.ng-spinner-loader'),
      timeoutMs,
      120,
      options?.runId
    );
    if (!ready) {
      throw new Error(`${label} stayed disabled or loading for ${Math.round(timeoutMs / 1000)}s.`);
    }

    const selectedTexts: string[] = [];
    let anyPartial = false;

    for (const target of targets) {
      const currentSelected = HiptPropertyRunner.readNgSelectDisplayText(el);
      if (
        !isMultiple &&
        normalizeCollapsedText(currentSelected) === normalizeCollapsedText(target)
      ) {
        selectedTexts.push(currentSelected);
        continue;
      }
      if (
        isMultiple &&
        splitPipeValues(currentSelected).some(
          (s) => normalizeCollapsedText(s) === normalizeCollapsedText(target)
        )
      ) {
        selectedTexts.push(target);
        continue;
      }

      if (!el.classList.contains('ng-select-opened')) {
        const opener =
          (el.querySelector('.ng-select-container') as HTMLElement | null) ||
          (el.querySelector('.ng-arrow-wrapper') as HTMLElement | null) ||
          el;
        HiptPropertyRunner.realClick(opener);
        await this.sleep(160);
      }

      let matched = await this.waitForCondition(
        () => {
          const opts = HiptPropertyRunner.getNgSelectOptions(el);
          return HiptPropertyRunner.matchNgOption(opts, target);
        },
        Math.min(timeoutMs, 8000),
        120,
        options?.runId
      );

      // If not found yet and searchable input exists, try typing into .ng-input input
      if (!matched) {
        const searchBox = el.querySelector('.ng-input input') as HTMLInputElement | null;
        if (searchBox && !searchBox.readOnly && !searchBox.disabled) {
          this.writeNativeInputValue(searchBox, target.slice(0, 18), false);
          matched = await this.waitForCondition(
            () => {
              const opts = HiptPropertyRunner.getNgSelectOptions(el);
              return HiptPropertyRunner.matchNgOption(opts, target);
            },
            3500,
            120,
            options?.runId
          );
          if (!matched) {
            this.writeNativeInputValue(searchBox, '', false);
          }
        }
      }

      if (!matched) {
        const available = HiptPropertyRunner.getNgSelectOptions(el)
          .map((o) => (o.textContent || '').trim())
          .filter((t) => t && !PLACEHOLDER_REGEX.test(t));
        HiptPropertyRunner.closeNgSelect(el);

        if (options?.allowEmptySkip && available.length === 0) {
          return { selectedText: '', partial: false, skipped: true };
        }
        const preview = available.slice(0, 10).join(' | ') || 'none';
        throw new Error(`Option "${target}" not found in ${label}. Available: ${preview}`);
      }

      if (matched.partial) anyPartial = true;
      matched.el.scrollIntoView?.({ block: 'nearest' });
      HiptPropertyRunner.realClick(matched.el);
      selectedTexts.push(matched.text);
      await this.sleep(Math.min(settleMs, 260));
    }

    HiptPropertyRunner.closeNgSelect(el);
    await this.sleep(settleMs);
    return { selectedText: selectedTexts.join(' | '), partial: anyPartial };
  }

  private writeNativeInputValue(
    el: HTMLInputElement | HTMLTextAreaElement,
    value: string,
    dispatchBlur = true
  ): void {
    try {
      el.focus?.({ preventScroll: true });
    } catch {}
    const proto =
      el.tagName.toUpperCase() === 'TEXTAREA'
        ? typeof HTMLTextAreaElement !== 'undefined'
          ? HTMLTextAreaElement.prototype
          : Object.getPrototypeOf(el)
        : typeof HTMLInputElement !== 'undefined'
        ? HTMLInputElement.prototype
        : Object.getPrototypeOf(el);
    const descriptor =
      Object.getOwnPropertyDescriptor(proto, 'value') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (dispatchBlur) {
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    }
  }

  public async setInputValue(
    el: HTMLInputElement | HTMLTextAreaElement,
    value: string,
    options?: { isCnic?: boolean; label?: string; timeoutMs?: number; runId?: number }
  ): Promise<void> {
    const strVal = String(value ?? '');
    const timeoutMs = options?.timeoutMs ?? this.config.waitTimeoutMs;
    const ready = await this.waitForCondition(
      () => !el.disabled && !el.readOnly,
      timeoutMs,
      100,
      options?.runId
    );
    if (!ready) {
      throw new Error(`${options?.label || el.getAttribute('formcontrolname') || 'Input'} is disabled or read-only.`);
    }

    const toWrite = options?.isCnic ? formatCnicDashed(strVal) : strVal;
    this.writeNativeInputValue(el, toWrite, true);
    await this.sleep(80);

    if (options?.isCnic) {
      const expectedDigits = normalizeCnicDigits(strVal);
      const actualDigits = normalizeCnicDigits(el.value);
      if (expectedDigits && actualDigits !== expectedDigits) {
        // Fallback: try raw digits in case cnicmaskdirective expects unformatted digits
        this.writeNativeInputValue(el, expectedDigits, true);
        await this.sleep(80);
      }
    }
  }

  public async setOrganizationMode(
    enabled: boolean,
    ownerCard?: HTMLElement | null,
    runId?: number
  ): Promise<void> {
    const card = ownerCard || HiptPropertyRunner.getSectionCard('owner');
    const toggle =
      ((card?.querySelector('#customSwitch1') ||
        (typeof document !== 'undefined' ? document.getElementById('customSwitch1') : null)) as HTMLInputElement | null);
    if (!toggle) return;

    if (Boolean(toggle.checked) === enabled) return;

    HiptPropertyRunner.realClick(toggle);
    if (Boolean(toggle.checked) !== enabled) {
      toggle.checked = enabled;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
    }

    await this.waitForCondition(
      () => {
        const father = HiptPropertyRunner.findFormControl('fatherHusbandName', card || document);
        return enabled ? !father || !HiptPropertyRunner.isVisible(father) : Boolean(father);
      },
      2500,
      100,
      runId
    );
    await this.sleep(150);
  }

  public async ensurePanelExpanded(
    section: 'owner' | 'occupier',
    runId?: number
  ): Promise<HTMLElement> {
    const card = HiptPropertyRunner.getSectionCard(section);
    if (!card) {
      throw new Error(`${section === 'owner' ? "Owner's" : "Occupier's"} Information section not found.`);
    }

    const probeName = section === 'owner' ? 'ownerName' : 'portionPrefix';
    const existing = HiptPropertyRunner.findFormControl(probeName, card);
    if (existing && HiptPropertyRunner.isVisible(existing)) {
      return card;
    }

    const linkRe =
      section === 'owner'
        ? /show\s+owner|owner.?s\s+information/i
        : /show\s+occupier|occupier.?s\s+information/i;

    const btns = Array.from(card.querySelectorAll('a, button, [role="button"]')) as HTMLElement[];
    const toggle = btns.find((b) => {
      const t = (b.textContent || '').trim();
      return linkRe.test(t) && !/hide/i.test(t);
    });

    if (!toggle) {
      throw new Error(`Toggle link to open ${section} panel was not found.`);
    }

    HiptPropertyRunner.realClick(toggle);
    const opened = await this.waitForCondition(
      () => {
        const ctrl = HiptPropertyRunner.findFormControl(probeName, card);
        return ctrl && HiptPropertyRunner.isVisible(ctrl) ? ctrl : null;
      },
      5000,
      120,
      runId
    );
    if (!opened) {
      throw new Error(`${section} panel did not open in time.`);
    }
    await this.sleep(Math.min(this.config.settleMs, 300));
    return card;
  }

  public async addOwnerEntry(
    owner: HiptOwnerEntry,
    clickAdd: boolean,
    runId?: number
  ): Promise<void> {
    const card = await this.ensurePanelExpanded('owner', runId);
    const isOrg = Boolean(owner.isOrganization);
    await this.setOrganizationMode(isOrg, card, runId);

    const nameEl = HiptPropertyRunner.findFormControl('ownerName', card) as HTMLInputElement | null;
    if (nameEl && owner.name) {
      await this.setInputValue(nameEl, owner.name, { label: isOrg ? 'Organization Name' : 'Owner Name', runId });
    }

    if (!isOrg && owner.fatherHusbandName) {
      const fatherEl = HiptPropertyRunner.findFormControl('fatherHusbandName', card) as HTMLInputElement | null;
      if (fatherEl) {
        await this.setInputValue(fatherEl, owner.fatherHusbandName, { label: 'Owner Father/Husband', runId });
      }
    }

    if (owner.cnic) {
      const cnicEl = HiptPropertyRunner.findFormControl('cnic', card) as HTMLInputElement | null;
      if (cnicEl) {
        await this.setInputValue(cnicEl, owner.cnic, {
          isCnic: !isOrg,
          label: isOrg ? 'NTN Number' : 'Owner CNIC',
          runId,
        });
      }
    }

    if (owner.ownerType) {
      const typeEl = HiptPropertyRunner.findFormControl('ownerTypeId', card);
      if (typeEl) {
        await this.selectNgSelect(typeEl, owner.ownerType, { label: 'Owner Type', runId });
      }
    }

    if (owner.email) {
      const emailEl = HiptPropertyRunner.findFormControl('email', card) as HTMLInputElement | null;
      if (emailEl) {
        await this.setInputValue(emailEl, owner.email, { label: 'Owner Email', runId });
      }
    }

    if (owner.phone) {
      const phoneEl = HiptPropertyRunner.findFormControl('cellNo', card) as HTMLInputElement | null;
      if (phoneEl) {
        await this.setInputValue(phoneEl, owner.phone, { label: 'Owner Phone', runId });
      }
    }

    if (!isOrg && owner.gender) {
      const genderEl = HiptPropertyRunner.findFormControl('gender', card);
      if (genderEl) {
        await this.selectNgSelect(genderEl, owner.gender, { label: 'Gender', runId });
      }
    }

    if (!isOrg && owner.share) {
      const [numPart, denPart] = parseShareFraction(owner.share);
      if (numPart && denPart) {
        const h1 = HiptPropertyRunner.findFormControl('holding1', card) as HTMLInputElement | null;
        const h2 = HiptPropertyRunner.findFormControl('holding2', card) as HTMLInputElement | null;
        if (h1) await this.setInputValue(h1, numPart, { label: 'Share Numerator', runId });
        if (h2) await this.setInputValue(h2, denPart, { label: 'Share Denominator', runId });
      }
    }

    if (clickAdd) {
      const addBtn = this.findSectionAddButton(card);
      if (!addBtn) {
        throw new Error('Owner "Add" button not found.');
      }
      const prevCount = this.countFilledTableRows(card, 'No owner added yet');
      HiptPropertyRunner.realClick(addBtn);
      await this.waitForCondition(
        () => this.countFilledTableRows(card, 'No owner added yet') > prevCount,
        2500,
        120,
        runId
      );
      await this.sleep(Math.min(this.config.settleMs, 350));
    }
  }

  public async addOccupierEntry(
    occupier: HiptOccupierEntry,
    clickAdd: boolean,
    runId?: number
  ): Promise<void> {
    const card = await this.ensurePanelExpanded('occupier', runId);

    if (occupier.portionPrefix) {
      const prefixEl = HiptPropertyRunner.findFormControl('portionPrefix', card);
      if (prefixEl) {
        await this.selectNgSelect(prefixEl, occupier.portionPrefix, { label: 'Portion Prefix', runId });
      }
    }

    if (occupier.portionNo) {
      const portionEl = HiptPropertyRunner.findFormControl('portionId', card);
      if (portionEl) {
        await this.selectNgSelect(portionEl, occupier.portionNo, { label: 'Portion No', runId });
      }
    }

    if (occupier.name) {
      const nameEl = HiptPropertyRunner.findFormControl('occupierName', card) as HTMLInputElement | null;
      if (nameEl) {
        await this.setInputValue(nameEl, occupier.name, { label: 'Occupier Name', runId });
      }
    }

    if (occupier.fatherHusbandName) {
      const fatherEl = HiptPropertyRunner.findFormControl('fatherHusbandName', card) as HTMLInputElement | null;
      if (fatherEl) {
        await this.setInputValue(fatherEl, occupier.fatherHusbandName, {
          label: 'Occupier Father/Husband',
          runId,
        });
      }
    }

    if (occupier.cnic) {
      const cnicEl = HiptPropertyRunner.findFormControl('cnic', card) as HTMLInputElement | null;
      if (cnicEl) {
        await this.setInputValue(cnicEl, occupier.cnic, {
          isCnic: true,
          label: 'Occupier CNIC',
          runId,
        });
      }
    }

    if (occupier.coverAreaUnit) {
      const unitEl = HiptPropertyRunner.findFormControl('coverAreaUnit', card);
      if (unitEl) {
        await this.selectNgSelect(unitEl, occupier.coverAreaUnit, { label: 'Cover Area Unit', runId });
      }
    }

    if (occupier.coverArea) {
      const areaEl = HiptPropertyRunner.findFormControl('coveredAreaInSqFt', card) as HTMLInputElement | null;
      if (areaEl) {
        await this.setInputValue(areaEl, occupier.coverArea, { label: 'Cover Area', runId });
      }
    }

    if (occupier.classification) {
      const classEl = HiptPropertyRunner.findFormControl('classificationOfPropertyId', card);
      if (classEl) {
        await this.selectNgSelect(classEl, occupier.classification, {
          label: 'Classification Of Property',
          runId,
        });
      }
    }

    if (occupier.buildingType) {
      const bldgEl = HiptPropertyRunner.findFormControl('buildingTypeId', card);
      if (bldgEl) {
        await this.selectNgSelect(bldgEl, occupier.buildingType, { label: 'Type Of Building', runId });
      }
    }

    if (occupier.knownFor) {
      const knownEl = HiptPropertyRunner.findFormControl('knownFor', card) as HTMLInputElement | null;
      if (knownEl) {
        await this.setInputValue(knownEl, occupier.knownFor, { label: 'Known For', runId });
      }
    }

    if (occupier.occupancyStatus) {
      const statusEl = HiptPropertyRunner.findFormControl('selfRented', card);
      if (statusEl) {
        await this.selectNgSelect(statusEl, occupier.occupancyStatus, {
          label: 'Occupancy Status',
          runId,
        });
      }
    }

    if (occupier.phone) {
      const phoneEl = HiptPropertyRunner.findFormControl('cellNo', card) as HTMLInputElement | null;
      if (phoneEl) {
        await this.setInputValue(phoneEl, occupier.phone, { label: 'Occupier Phone', runId });
      }
    }

    if (clickAdd) {
      const addBtn = this.findSectionAddButton(card);
      if (!addBtn) {
        throw new Error('Occupier "Add" button not found.');
      }
      const prevCount = this.countFilledTableRows(card, 'No occupier added yet');
      HiptPropertyRunner.realClick(addBtn);
      await this.waitForCondition(
        () => this.countFilledTableRows(card, 'No occupier added yet') > prevCount,
        2500,
        120,
        runId
      );
      await this.sleep(Math.min(this.config.settleMs, 350));
    }
  }

  private findSectionAddButton(card: HTMLElement): HTMLButtonElement | null {
    const buttons = Array.from(card.querySelectorAll('button')) as HTMLButtonElement[];
    return (
      buttons.find((b) => /\badd\b/i.test((b.textContent || '').trim()) && (b.type === 'submit' || b.classList.contains('btn-success'))) ||
      buttons.find((b) => /\badd\b/i.test((b.textContent || '').trim())) ||
      null
    );
  }

  private findGlobalSaveButton(): HTMLButtonElement | null {
    if (typeof document === 'undefined') return null;
    const buttons = Array.from(document.querySelectorAll('button[type="submit"], button.btn-success')) as HTMLButtonElement[];
    return (
      buttons.find(
        (b) =>
          normalizeCompareText(b.textContent || '') === 'save' &&
          !b.closest('.card')?.querySelector('.card-header')?.textContent?.match(/owner|occupier/i)
      ) || null
    );
  }

  private countFilledTableRows(card: HTMLElement, emptyPhrase: string): number {
    const rows = Array.from(card.querySelectorAll('table tbody tr')) as HTMLTableRowElement[];
    return rows.filter((tr) => !(tr.textContent || '').toLowerCase().includes(emptyPhrase.toLowerCase())).length;
  }

  // =========================================================================
  // FILL ORCHESTRATION (SINGLE + BULK)
  // =========================================================================

  private async fillLocationAndPropertySection(
    values: {
      division: string;
      district: string;
      tehsil: string;
      circle: string;
      serialNo?: string;
      highway: string;
      propertyNo?: string;
      propertyType: string;
      totalLandAreaUnit: string;
      totalLandArea?: string;
      propertyAddress?: string;
      constructionType: string;
    },
    runId: number
  ): Promise<void> {
    const steps: Array<[string, string, string]> = [
      ['divisionId', values.division, 'Division'],
      ['districtId', values.district, 'District'],
      ['tehsilId', values.tehsil, 'Tehsil'],
      ['circleId', values.circle, 'Circle'],
    ];

    for (const [ctrlName, val, label] of steps) {
      this.checkRunActive(runId);
      if (!val) continue;
      const el = await this.waitForControl(ctrlName, document, label, runId);
      await this.selectNgSelect(el, val, { label, runId });
      await this.sleep(this.config.gapMs);
    }

    if (values.serialNo) {
      const serialEl = HiptPropertyRunner.findFormControl('serialNo') as HTMLInputElement | null;
      if (serialEl) {
        await this.setInputValue(serialEl, values.serialNo, { label: 'Serial No', runId });
      }
    }

    if (values.highway) {
      const hwEl = await this.waitForControl('highwayId', document, 'Highway / Landmark', runId);
      await this.selectNgSelect(hwEl, values.highway, { label: 'Highway / Landmark', runId });
      await this.sleep(this.config.gapMs);
    }

    if (values.propertyNo) {
      const propNoEl = HiptPropertyRunner.findFormControl('propertyNo') as HTMLInputElement | null;
      if (propNoEl) {
        await this.setInputValue(propNoEl, values.propertyNo, { label: 'Property Number', runId });
      }
    }

    if (values.propertyType) {
      const propTypeEl = HiptPropertyRunner.findFormControl('propertyTypeId');
      if (propTypeEl) {
        await this.selectNgSelect(propTypeEl, values.propertyType, { label: 'Property Type', runId });
      }
    }

    if (values.totalLandAreaUnit) {
      const unitEl = HiptPropertyRunner.findFormControl('totalLandAreaUnit');
      if (unitEl) {
        await this.selectNgSelect(unitEl, values.totalLandAreaUnit, { label: 'Total Land Area Unit', runId });
      }
    }

    if (values.totalLandArea) {
      const areaEl = HiptPropertyRunner.findFormControl('totalLandArea') as HTMLInputElement | null;
      if (areaEl) {
        await this.setInputValue(areaEl, values.totalLandArea, { label: 'Total Land Area', runId });
      }
    }

    if (values.propertyAddress) {
      const addrEl = HiptPropertyRunner.findFormControl('propertyAddress') as HTMLInputElement | null;
      if (addrEl) {
        await this.setInputValue(addrEl, values.propertyAddress, { label: 'Property Address', runId });
      }
    }

    if (values.constructionType) {
      const constEl = HiptPropertyRunner.findFormControl('constructionTypeId');
      if (constEl) {
        await this.selectNgSelect(constEl, values.constructionType, { label: 'Construction Type', runId });
      }
    }
  }

  private async fillDcRateSection(
    dc: {
      dcRateTehsil: string;
      dcRateTown: string;
      dcRateCircle: string;
      dcRateMauza: string;
      dcRateSquareNo: string;
      dcRateKillaNo: string;
      dcRateKhasraNo: string;
    },
    runId: number
  ): Promise<number> {
    const dcCard = HiptPropertyRunner.getSectionCard('dcRate') || document;
    const cascade: Array<[string, string, string, boolean]> = [
      ['dcRateTehsil', dc.dcRateTehsil, 'DC Tehsil', false],
      ['dcRateTown', dc.dcRateTown, 'DC Town', false],
      ['dcRateCircle', dc.dcRateCircle, 'DC Revenue Circle', false],
      ['dcRatePropertyAreaLocation', dc.dcRateMauza, 'Property Area Location / Mauza', false],
    ];

    for (const [ctrlName, val, label] of cascade) {
      this.checkRunActive(runId);
      if (!val) continue;
      const el = await this.waitForControl(ctrlName, dcCard, label, runId);
      await this.selectNgSelect(el, val, { label, runId });
      await this.sleep(this.config.gapMs);
    }

    // Wait briefly for dynamic Square/Killa/Khasra ng-select-multiple fields after Mauza
    if (dc.dcRateSquareNo || dc.dcRateKillaNo || dc.dcRateKhasraNo) {
      await this.waitForCondition(
        () => Boolean(HiptPropertyRunner.findFormControl('dcRateSquareNo', dcCard)),
        4500,
        120,
        runId
      );
    }

    const dynFields: Array<[string, string, string, boolean]> = [
      ['dcRateSquareNo', dc.dcRateSquareNo, 'Square No', false],
      ['dcRateKillaNo', dc.dcRateKillaNo, 'Killa No', false],
      ['dcRateKhasraNo', dc.dcRateKhasraNo, 'Khasra No', true],
    ];

    for (const [ctrlName, val, label, allowEmptySkip] of dynFields) {
      this.checkRunActive(runId);
      if (!val) continue;
      const el = HiptPropertyRunner.findFormControl(ctrlName, dcCard);
      if (!el) continue;
      await this.selectNgSelect(el, val, {
        label,
        multiple: true,
        allowEmptySkip,
        runId,
      });
      await this.sleep(this.config.gapMs);
    }

    const cardEl = HiptPropertyRunner.getSectionCard('dcRate');
    return cardEl ? cardEl.querySelectorAll('table tbody tr').length : 0;
  }

  public async fillStaticOnly(runId?: number): Promise<void> {
    const id = runId ?? this.beginRun();
    try {
      this.setStatus('Filling static Location, Property & DC Rate defaults...', 'neutral');
      await this.fillLocationAndPropertySection(
        {
          division: this.config.division,
          district: this.config.district,
          tehsil: this.config.tehsil,
          circle: this.config.circle,
          highway: this.config.highway,
          propertyType: this.config.propertyType,
          totalLandAreaUnit: this.config.totalLandAreaUnit,
          constructionType: this.config.constructionType,
        },
        id
      );

      if (this.config.singleIncludeOwnerOccupier) {
        await this.addOwnerEntry(
          {
            isOrganization: this.config.ownerIsOrg,
            name: '',
            ownerType: this.config.ownerType,
            gender: this.config.ownerGender,
          },
          false,
          id
        );
        await this.addOccupierEntry(
          {
            portionPrefix: this.config.portionPrefix,
            portionNo: this.config.portionNo,
            name: '',
            coverAreaUnit: this.config.coverAreaUnit,
            classification: this.config.classification,
            buildingType: this.config.buildingType,
            occupancyStatus: this.config.occupancyStatus,
          },
          false,
          id
        );
      }

      const dcRows = await this.fillDcRateSection(this.config, id);
      this.endRun(
        'done',
        `Static defaults filled (${dcRows} DC rate row${dcRows === 1 ? '' : 's'}). Enter property-specific fields and press Save.`,
        'ok'
      );
    } catch (err: any) {
      this.handleRunError(id, err);
    }
  }

  public async fillBulkUnit(record: HiptBulkUnitRecord, runId?: number): Promise<void> {
    const id = runId ?? this.beginRun();
    try {
      const u = record.unit;
      const unitLabel = record.unitKey || `Row #${record.rowNumbers.join(',')}`;
      this.setStatus(`Filling ${unitLabel} (Prop #${u.propertyNo || '?'})...`, 'neutral');

      await this.fillLocationAndPropertySection(
        {
          division: u.division,
          district: u.district,
          tehsil: u.tehsil,
          circle: u.circle,
          serialNo: u.serialNo,
          highway: u.highway,
          propertyNo: u.propertyNo,
          propertyType: u.propertyType,
          totalLandAreaUnit: u.totalLandAreaUnit,
          totalLandArea: u.totalLandArea,
          propertyAddress: u.propertyAddress,
          constructionType: u.constructionType,
        },
        id
      );

      for (let i = 0; i < u.owners.length; i++) {
        this.checkRunActive(id);
        this.setStatus(`Adding Owner ${i + 1}/${u.owners.length}...`, 'neutral');
        await this.addOwnerEntry(u.owners[i], this.config.clickAddOwner, id);
      }

      for (let i = 0; i < u.occupiers.length; i++) {
        this.checkRunActive(id);
        this.setStatus(`Adding Occupier ${i + 1}/${u.occupiers.length}...`, 'neutral');
        await this.addOccupierEntry(u.occupiers[i], this.config.clickAddOccupier, id);
      }

      const dcRows = await this.fillDcRateSection(u, id);
      record.notes = `${u.owners.length} owner(s), ${u.occupiers.length} occupier(s), ${dcRows} DC row(s)`;
      record.error = '';
      record.updatedAt = Date.now();

      if (this.config.autoSaveInBulk) {
        const invalidCount = this.countMainFormInvalidControls();
        if (invalidCount > 0) {
          record.status = 'filled';
          this.saveBulkState();
          this.renderBulkQueue();
          this.endRun(
            'done',
            `Row #${record.rowNumbers.join(',')} filled, but ${invalidCount} required field(s) look incomplete. Review before saving.`,
            'warn'
          );
          return;
        }
        const saveBtn = this.findGlobalSaveButton();
        if (saveBtn) {
          HiptPropertyRunner.realClick(saveBtn);
          this.markRecordDone(record, 'Auto-Save clicked');
          this.advanceToNextPending();
          this.saveBulkState();
          this.renderBulkQueue();
          this.endRun('done', `${record.unitKey || `Row #${record.rowNumbers.join(',')}`} filled and Save clicked.`, 'ok');
          return;
        }
      }

      record.status = 'filled';
      this.saveBulkState();
      this.renderBulkQueue();
      this.endRun(
        'done',
        `${record.unitKey || `Row #${record.rowNumbers.join(',')}`} filled (${record.notes}). Review & click Save!`,
        'ok'
      );
    } catch (err: any) {
      record.status = 'error';
      record.error = err?.message || String(err);
      record.updatedAt = Date.now();
      this.saveBulkState();
      this.renderBulkQueue();
      this.handleRunError(id, err);
    }
  }

  private countMainFormInvalidControls(): number {
    if (typeof document === 'undefined') return 0;
    const ownerCard = HiptPropertyRunner.getSectionCard('owner');
    const occupierCard = HiptPropertyRunner.getSectionCard('occupier');
    const invalids = Array.from(document.querySelectorAll('[formcontrolname].ng-invalid')) as HTMLElement[];
    return invalids.filter((el) => {
      if (ownerCard && ownerCard.contains(el)) return false;
      if (occupierCard && occupierCard.contains(el)) return false;
      return HiptPropertyRunner.isVisible(el);
    }).length;
  }

  // =========================================================================
  // LIVE DROPDOWN SCANNER (READ-ONLY)
  // =========================================================================

  public async scanLiveDropdowns(): Promise<HiptScannedCatalog> {
    const mapping: Array<[string, keyof HiptScannedCatalog]> = [
      ['divisionId', 'divisions'],
      ['districtId', 'districts'],
      ['tehsilId', 'tehsils'],
      ['circleId', 'circles'],
      ['highwayId', 'highways'],
      ['propertyTypeId', 'propertyTypes'],
      ['totalLandAreaUnit', 'totalLandAreaUnits'],
      ['constructionTypeId', 'constructionTypes'],
      ['ownerTypeId', 'ownerTypes'],
      ['gender', 'genders'],
      ['portionPrefix', 'portionPrefixes'],
      ['portionId', 'portionIds'],
      ['coverAreaUnit', 'coverAreaUnits'],
      ['classificationOfPropertyId', 'classifications'],
      ['buildingTypeId', 'buildingTypes'],
      ['selfRented', 'occupancyStatuses'],
      ['dcRateTehsil', 'dcRateTehsils'],
      ['dcRateTown', 'dcRateTowns'],
      ['dcRateCircle', 'dcRateCircles'],
      ['dcRatePropertyAreaLocation', 'dcRateMauzas'],
      ['dcRateSquareNo', 'dcRateSquares'],
      ['dcRateKillaNo', 'dcRateKillas'],
      ['dcRateKhasraNo', 'dcRateKhasras'],
    ];

    const scanned: HiptScannedCatalog = { ...this.scannedCatalog, scannedAt: Date.now() };
    let scannedFieldsCount = 0;

    for (const [ctrlName, key] of mapping) {
      const el = HiptPropertyRunner.findFormControl(ctrlName);
      if (!el || el.classList.contains('ng-select-disabled')) continue;
      const wasOpen = el.classList.contains('ng-select-opened');
      if (!wasOpen) {
        const opener = (el.querySelector('.ng-select-container') as HTMLElement | null) || el;
        HiptPropertyRunner.realClick(opener);
        await this.sleep(140);
      }
      const opts = HiptPropertyRunner.getNgSelectOptions(el)
        .map((o) => {
          const lbl = o.querySelector('.ng-option-label') as HTMLElement | null;
          return (lbl ? lbl.textContent : o.textContent || '').trim();
        })
        .filter((t) => t && !PLACEHOLDER_REGEX.test(t));

      if (opts.length > 0) {
        (scanned as any)[key] = Array.from(new Set(opts));
        scannedFieldsCount++;
      }
      if (!wasOpen) {
        HiptPropertyRunner.closeNgSelect(el);
        await this.sleep(60);
      }
    }

    this.scannedCatalog = scanned;
    this.saveScannedCatalog();
    this.refreshDatalists();
    this.addLog(`Scanned ${scannedFieldsCount} live dropdown(s).`, 'success');
    this.setStatus(`Scanned ${scannedFieldsCount} live dropdown(s) & updated autocomplete.`, 'ok');
    return scanned;
  }

  // =========================================================================
  // ASYNC TIMERS & RUN STATE
  // =========================================================================

  private beginRun(): number {
    this.activeRunId = ++this.runSeq;
    this.disarmStop();
    this.setPhase('running');
    return this.activeRunId;
  }

  private checkRunActive(runId: number): void {
    if (this.activeRunId !== runId) {
      throw new HiptAbortedError();
    }
  }

  private endRun(phase: HiptRunPhase, message: string, kind: 'ok' | 'warn' | 'error'): void {
    this.activeRunId = 0;
    this.disarmStop();
    this.setPhase(phase);
    this.setStatus(message, kind);
    this.addLog(message, kind === 'error' ? 'error' : kind === 'warn' ? 'warn' : 'success');
    if (phase === 'error') {
      this.setOpen(true);
    }
  }

  private handleRunError(runId: number, err: any): void {
    if (err instanceof HiptAbortedError || this.activeRunId !== runId) return;
    this.endRun('error', err?.message || String(err), 'error');
  }

  private async waitForControl(
    name: string,
    scope: ParentNode,
    label: string,
    runId: number
  ): Promise<HTMLElement> {
    const found = await this.waitForCondition(
      () => HiptPropertyRunner.findFormControl(name, scope),
      this.config.waitTimeoutMs,
      120,
      runId
    );
    if (!found) {
      throw new Error(`Field "${label}" ([formcontrolname="${name}"]) not found on page.`);
    }
    return found;
  }

  private async waitForCondition<T>(
    predicate: () => T | null | false | undefined,
    timeoutMs: number,
    pollMs: number,
    runId?: number
  ): Promise<T | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (runId !== undefined) this.checkRunActive(runId);
      const res = predicate();
      if (res) return res;
      await this.sleep(pollMs);
    }
    if (runId !== undefined) this.checkRunActive(runId);
    const last = predicate();
    return last || null;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  }

  // =========================================================================
  // BULK QUEUE MANAGEMENT
  // =========================================================================

  private getActiveRecord(): HiptBulkUnitRecord | null {
    if (this.bulkState.records.length === 0) return null;
    const idx = Math.min(Math.max(0, this.bulkState.activeIndex), this.bulkState.records.length - 1);
    return this.bulkState.records[idx] || null;
  }

  private findNextPendingIndex(): number {
    const { records, activeIndex } = this.bulkState;
    for (let i = activeIndex; i < records.length; i++) {
      if (records[i].status === 'pending' || records[i].status === 'error') return i;
    }
    for (let i = 0; i < records.length; i++) {
      if (records[i].status === 'pending' || records[i].status === 'error') return i;
    }
    return -1;
  }

  private advanceToNextPending(): void {
    const next = this.findNextPendingIndex();
    if (next >= 0) {
      this.bulkState.activeIndex = next;
    }
  }

  private async startSingleFill(): Promise<void> {
    if (this.activeRunId) return;
    this.readStaticInputsIntoConfig();
    this.saveConfig();
    await this.fillStaticOnly();
  }

  private async startBulkFillCurrent(): Promise<void> {
    if (this.activeRunId) return;
    const rec = this.getActiveRecord();
    if (!rec) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    const ledgerKey = normalizeUnitKey(rec.unitKey);
    const alreadyDone = rec.status === 'saved' || (ledgerKey !== '' && Boolean(this.completedLedger[ledgerKey]));
    if (alreadyDone) {
      const confirmed =
        typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(
              `Unit ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`} (Prop ${rec.unit.propertyNo || '—'}) is already marked DONE. Fill it again anyway?`
            )
          : false;
      if (!confirmed) {
        this.setStatus(`Skipped already-done unit ${rec.unitKey || ''}.`.trim(), 'warn');
        this.addLog(`Blocked duplicate fill for ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`}.`, 'warn');
        return;
      }
    }
    this.readStaticInputsIntoConfig();
    this.saveConfig();
    await this.fillBulkUnit(rec);
  }

  private handleMarkSavedAndNext(): void {
    const rec = this.getActiveRecord();
    if (!rec) return;
    this.markRecordDone(rec, 'Marked Done');
    const next = this.findNextPendingIndex();
    if (next >= 0) {
      this.bulkState.activeIndex = next;
      const nextRec = this.bulkState.records[next];
      this.setStatus(`Moved to ${nextRec.unitKey || `Row #${nextRec.rowNumbers.join(',')}`}.`, 'ok');
    } else {
      this.setStatus('All units in batch are marked Done!', 'ok');
    }
    this.saveBulkState();
    this.renderBulkQueue();
  }

  private async handleWorkbookUpload(file: File): Promise<void> {
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const parsed = parseWorkbookToTable(bytes);
      if (parsed.sheetNames.length === 0 || parsed.rows.length < 2) {
        this.setStatus('No data rows found in uploaded spreadsheet.', 'error');
        return;
      }
      const records = parseRowsToHiptUnits(parsed.rows, this.config, {
        groupByPropertyNo: this.config.groupByPropertyNo,
      });
      if (records.length === 0) {
        this.setStatus('Spreadsheet has headers but zero non-empty property rows.', 'warn');
        return;
      }
      this.currentWorkbookBytes = bytes;
      this.bulkState = {
        fileName: file.name,
        sheetNames: parsed.sheetNames,
        activeSheet: parsed.activeSheet,
        rawTable: parsed.rows,
        records,
        activeIndex: 0,
      };
      const { restoredDoneCount } = this.reconcileRecordsWithLedger(this.bulkState.records);
      const nextPending = this.findNextPendingIndex();
      this.bulkState.activeIndex = nextPending >= 0 ? nextPending : 0;

      this.saveBulkState();
      this.renderBulkQueue();

      const doneMsg =
        restoredDoneCount > 0 ? ` (${restoredDoneCount} already Done, auto-skipped)` : '';
      this.setStatus(`Loaded ${records.length} property unit(s) from "${file.name}"${doneMsg}.`, 'ok');
      this.addLog(`Loaded ${records.length} unit(s) from ${file.name}${doneMsg}.`, 'success');
    } catch (err: any) {
      this.setStatus(`Failed to parse spreadsheet: ${err?.message || err}`, 'error');
    }
  }

  private async handleLinkLocalCsv(): Promise<void> {
    const picker = typeof window !== 'undefined' ? (window as any).showOpenFilePicker : undefined;
    if (typeof picker !== 'function') {
      this.setStatus(
        'Direct CSV file linking requires HTTPS or localhost. Use Upload + Export CSV anytime — your Done history stays saved permanently.',
        'warn'
      );
      return;
    }
    try {
      const [handle] = await picker({
        types: [{ description: 'CSV Files', accept: { 'text/csv': ['.csv'] } }],
        multiple: false,
      });
      if (!handle) return;
      const file = await handle.getFile();
      this.linkedCsvHandle = handle;
      if (this.csvLinkLabelEl) {
        this.csvLinkLabelEl.textContent = `Linked CSV: ${file.name} (auto-updates on Done)`;
      }
      await this.handleWorkbookUpload(file);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      this.setStatus(`Link CSV unavailable: ${err?.message || err}`, 'warn');
    }
  }

  private triggerTextDownload(filename: string, mimeType: string, content: string): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  private triggerWorkbookDownload(filename: string, data: Uint8Array): void {
    const blob = new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // =========================================================================
  // DOM-SAFE HUD CONSTRUCTION (ZERO innerHTML)
  // =========================================================================

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props?: { className?: string; id?: string; text?: string; title?: string; type?: string },
    ...children: Array<Node | string | null | undefined>
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (props?.className) node.className = props.className;
    if (props?.id) node.id = props.id;
    if (props?.text !== undefined) node.textContent = props.text;
    if (props?.title) node.title = props.title;
    if (props?.type && 'type' in node) (node as any).type = props.type;
    for (const c of children) {
      if (c == null) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  private buildHudDom(): void {
    const host = document.createElement('div');
    host.id = 'autobrow-hipt-hud-root';
    const shadow = host.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = HUD_CSS;
    shadow.appendChild(styleEl);

    const panel = this.el('div', { className: 'panel', id: 'hipt-panel' });
    panel.dataset.phase = this.phase;

    // Header
    const dot = this.el('i');
    const pillText = this.el('span', { text: 'Idle' });
    this.pillTextEl = pillText;
    const pill = this.el('span', { className: 'pill' }, dot, pillText);
    const title = this.el('strong', { text: 'HIPT Property Fill' });
    const ttl = this.el('div', { className: 'ttl' }, title, pill);

    const toggleBtn = this.el('button', {
      className: 'icon-btn',
      text: '▲',
      title: 'Expand / Collapse',
      type: 'button',
    });
    const closeBtn = this.el('button', {
      className: 'icon-btn close',
      text: '✕',
      title: 'Close HUD',
      type: 'button',
    });
    const icons = this.el('div', { className: 'icons' }, toggleBtn, closeBtn);
    const head = this.el('div', { className: 'head' }, ttl, icons);

    head.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      this.setOpen(!this.isOpen);
    });
    toggleBtn.addEventListener('click', () => this.setOpen(!this.isOpen));
    closeBtn.addEventListener('click', () => {
      this.closedForUrl = typeof window !== 'undefined' ? window.location.href : '';
      this.activeRunId = 0;
      if (this.host) this.host.style.display = 'none';
    });

    // Top bar (Mode Switch + Primary Run + Stop)
    this.singleTabBtn = this.el('button', { className: 'tab', text: 'Single', type: 'button' });
    this.bulkTabBtn = this.el('button', { className: 'tab', text: 'Bulk Excel', type: 'button' });
    const tabs = this.el('div', { className: 'tabs' }, this.singleTabBtn, this.bulkTabBtn);

    this.primaryActionBtn = this.el('button', { className: 'btn primary', text: 'Fill Static', type: 'button' });
    this.stopBtn = this.el('button', { className: 'btn danger', text: 'Stop', type: 'button' });
    this.stopBtn.hidden = true;

    this.singleTabBtn.addEventListener('click', () => this.setMode('single'));
    this.bulkTabBtn.addEventListener('click', () => this.setMode('bulk'));
    this.primaryActionBtn.addEventListener('click', () => {
      if (this.mode === 'single') {
        this.startSingleFill();
      } else {
        this.startBulkFillCurrent();
      }
    });
    this.stopBtn.addEventListener('click', () => this.handleStopClick());

    const topBar = this.el('div', { className: 'top-bar' }, this.el('div', { className: 'rowline' }, tabs, this.primaryActionBtn, this.stopBtn));

    // Body
    const body = this.el('div', { className: 'body' });

    this.singlePaneEl = this.buildSinglePane();
    this.bulkPaneEl = this.buildBulkPane();
    this.msgEl = this.el('p', { className: 'msg', text: 'Ready.' });

    const logDetails = this.el('details', { className: 'sec' });
    logDetails.appendChild(this.el('summary', { text: 'Activity Log' }));
    this.logBoxEl = this.el('div', { className: 'log-box' });
    const clearLogBtn = this.el('button', { className: 'btn secondary sm', text: 'Clear Log', type: 'button' });
    clearLogBtn.addEventListener('click', () => {
      this.logLines = [];
      this.renderLogs();
    });
    logDetails.append(this.logBoxEl, this.el('div', { className: 'btn-row', id: 'log-tools' }, clearLogBtn));
    (logDetails.lastElementChild as HTMLElement).style.marginTop = '6px';

    body.append(this.singlePaneEl, this.bulkPaneEl, this.msgEl, logDetails);

    const barFill = this.el('i');
    this.progressBarFillEl = barFill;
    const bar = this.el('div', { className: 'bar' }, barFill);

    panel.append(head, topBar, body, bar);
    shadow.appendChild(panel);

    this.host = host;
    this.shadow = shadow;
    this.panelEl = panel;
    this.refreshDatalists();
  }

  private makeTextField(
    key: keyof HiptStaticDefaults,
    label: string,
    datalistKey?: string,
    type: 'text' | 'number' = 'text'
  ): HTMLElement {
    const input = document.createElement('input');
    input.type = type;
    input.spellcheck = false;
    input.autocomplete = 'off';
    const val = this.config[key];
    input.value = val !== undefined && val !== null ? String(val) : '';

    if (datalistKey) {
      const listId = `hipt-dl-${datalistKey}`;
      input.setAttribute('list', listId);
      if (!this.datalistEls.has(datalistKey) && this.shadow) {
        const dl = document.createElement('datalist');
        dl.id = listId;
        this.datalistEls.set(datalistKey, dl);
        this.shadow.appendChild(dl);
      }
    }

    input.addEventListener('input', () => {
      this.readStaticInputsIntoConfig();
      this.saveConfig();
    });

    this.fieldInputs.set(String(key), input);
    return this.el('div', { className: 'field' }, this.el('label', { text: label }), input);
  }

  private makeCheckboxField(key: keyof HiptStaticDefaults, label: string): HTMLElement {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(this.config[key]);
    cb.addEventListener('change', () => {
      (this.config as any)[key] = cb.checked;
      this.saveConfig();
    });
    this.fieldCheckboxes.set(String(key), cb);
    return this.el('label', { className: 'check-row' }, cb, this.el('span', { text: label }));
  }

  private buildSinglePane(): HTMLElement {
    const pane = this.el('div', { className: 'stack' });
    pane.appendChild(
      this.el('p', {
        className: 'desc',
        text: 'Fills static/shared defaults on the Add Property form. Enter per-property fields and press Save.',
      })
    );

    pane.append(
      this.makeCheckboxField('singleAutoRun', 'Auto-fill static fields when a new form opens'),
      this.makeCheckboxField('singleIncludeOwnerOccupier', 'Also fill Owner & Occupier static defaults')
    );

    const locSec = this.el('details', { className: 'sec' });
    locSec.open = true;
    locSec.appendChild(this.el('summary', { text: 'Location & Highway Defaults' }));
    const locStack = this.el(
      'div',
      { className: 'stack' },
      this.el(
        'div',
        { className: 'grid2' },
        this.makeTextField('division', 'Division', 'divisions'),
        this.makeTextField('district', 'District', 'districts'),
        this.makeTextField('tehsil', 'Tehsil', 'tehsils'),
        this.makeTextField('circle', 'Circle', 'circles')
      ),
      this.makeTextField('highway', 'Highway / Landmark', 'highways')
    );
    locSec.appendChild(locStack);

    const propSec = this.el('details', { className: 'sec' });
    propSec.appendChild(this.el('summary', { text: 'Property Defaults' }));
    propSec.appendChild(
      this.el(
        'div',
        { className: 'stack' },
        this.el(
          'div',
          { className: 'grid2' },
          this.makeTextField('propertyType', 'Property Type', 'propertyTypes'),
          this.makeTextField('totalLandAreaUnit', 'Land Area Unit', 'totalLandAreaUnits')
        ),
        this.makeTextField('constructionType', 'Construction Type', 'constructionTypes')
      )
    );

    const dcSec = this.el('details', { className: 'sec' });
    dcSec.appendChild(this.el('summary', { text: 'DC Rate Defaults' }));
    dcSec.appendChild(
      this.el(
        'div',
        { className: 'stack' },
        this.el(
          'div',
          { className: 'grid2' },
          this.makeTextField('dcRateTehsil', 'DC Tehsil', 'dcRateTehsils'),
          this.makeTextField('dcRateTown', 'DC Town', 'dcRateTowns'),
          this.makeTextField('dcRateCircle', 'Revenue Circle', 'dcRateCircles'),
          this.makeTextField('dcRateSquareNo', 'Square No', 'dcRateSquares')
        ),
        this.makeTextField('dcRateMauza', 'Mauza / Property Area', 'dcRateMauzas'),
        this.el(
          'div',
          { className: 'grid2' },
          this.makeTextField('dcRateKillaNo', 'Killa No', 'dcRateKillas'),
          this.makeTextField('dcRateKhasraNo', 'Khasra No', 'dcRateKhasras')
        )
      )
    );

    const ooSec = this.el('details', { className: 'sec' });
    ooSec.appendChild(this.el('summary', { text: 'Owner & Occupier Defaults' }));
    ooSec.appendChild(
      this.el(
        'div',
        { className: 'stack' },
        this.makeCheckboxField('ownerIsOrg', 'Owner is Organization'),
        this.el(
          'div',
          { className: 'grid2' },
          this.makeTextField('ownerType', 'Owner Type', 'ownerTypes'),
          this.makeTextField('ownerGender', 'Gender', 'genders'),
          this.makeTextField('portionPrefix', 'Portion Prefix', 'portionPrefixes'),
          this.makeTextField('portionNo', 'Portion No', 'portionIds'),
          this.makeTextField('coverAreaUnit', 'Cover Area Unit', 'coverAreaUnits'),
          this.makeTextField('classification', 'Classification', 'classifications'),
          this.makeTextField('buildingType', 'Type Of Building', 'buildingTypes'),
          this.makeTextField('occupancyStatus', 'Occupancy Status', 'occupancyStatuses')
        )
      )
    );

    const timeSec = this.el('details', { className: 'sec' });
    timeSec.appendChild(this.el('summary', { text: 'Timing (ms)' }));
    timeSec.appendChild(
      this.el(
        'div',
        { className: 'grid2' },
        this.makeTextField('delayMs', 'Auto delay', undefined, 'number'),
        this.makeTextField('waitTimeoutMs', 'Timeout', undefined, 'number'),
        this.makeTextField('settleMs', 'Settle time', undefined, 'number'),
        this.makeTextField('gapMs', 'Step gap', undefined, 'number')
      )
    );

    const scanBtn = this.el('button', { className: 'btn secondary sm', text: 'Scan Live Dropdowns', type: 'button' });
    const resetBtn = this.el('button', { className: 'btn secondary sm', text: 'Reset Defaults', type: 'button' });

    scanBtn.addEventListener('click', () => this.scanLiveDropdowns());
    resetBtn.addEventListener('click', () => {
      this.config = { ...DEFAULT_HIPT_STATIC_CONFIG };
      this.saveConfig();
      this.syncInputsFromConfig();
      this.setStatus('Defaults restored.', 'ok');
    });

    pane.append(locSec, propSec, dcSec, ooSec, timeSec, this.el('div', { className: 'btn-row' }, scanBtn, resetBtn));
    return pane;
  }

  private buildBulkPane(): HTMLElement {
    const pane = this.el('div', { className: 'stack' });
    pane.appendChild(
      this.el('p', {
        className: 'desc',
        text: 'Upload .xlsx/.csv property units. Blank columns inherit your Static Defaults. Pauses before Save by default.',
      })
    );

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.xlsx,.xls,.csv';
    fileInput.hidden = true;
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) this.handleWorkbookUpload(f);
      fileInput.value = '';
    });

    const uploadBtn = this.el('button', { className: 'btn primary sm', text: 'Upload Excel / CSV', type: 'button' });
    const linkCsvBtn = this.el('button', { className: 'btn secondary sm', text: 'Link CSV', type: 'button' });
    const tplBtn = this.el('button', { className: 'btn secondary sm', text: 'Template', type: 'button' });
    uploadBtn.addEventListener('click', () => fileInput.click());
    linkCsvBtn.addEventListener('click', () => this.handleLinkLocalCsv());
    tplBtn.addEventListener('click', () => {
      const wb = buildHiptTemplateWorkbook(this.config, this.scannedCatalog);
      this.triggerWorkbookDownload('hipt_units_template.xlsx', workbookToUint8Array(wb));
      this.setStatus('Downloaded hipt_units_template.xlsx with dropdown values.', 'ok');
    });

    this.fileLabelEl = this.el('div', { className: 'desc', text: 'No spreadsheet loaded.' });
    this.csvLinkLabelEl = this.el('div', { className: 'desc', text: '' });
    this.csvLinkLabelEl.style.marginTop = '-6px';

    this.sheetSelectEl = document.createElement('select');
    this.sheetSelectEl.addEventListener('change', () => {
      const sheetName = this.sheetSelectEl?.value || '';
      if (!sheetName) return;
      this.bulkState.activeSheet = sheetName;
      if (this.currentWorkbookBytes) {
        const parsed = parseWorkbookToTable(this.currentWorkbookBytes, sheetName);
        this.bulkState.rawTable = parsed.rows;
        this.bulkState.records = parseRowsToHiptUnits(parsed.rows, this.config, {
          groupByPropertyNo: this.config.groupByPropertyNo,
        });
        const { restoredDoneCount } = this.reconcileRecordsWithLedger(this.bulkState.records);
        const nextPending = this.findNextPendingIndex();
        this.bulkState.activeIndex = nextPending >= 0 ? nextPending : 0;
        const suffix = restoredDoneCount > 0 ? ` (${restoredDoneCount} already Done)` : '';
        this.setStatus(`Switched to "${sheetName}" (${this.bulkState.records.length} unit(s)${suffix}).`, 'ok');
      }
      this.saveBulkState();
      this.renderBulkQueue();
    });
    this.sheetWrapEl = this.el('div', { className: 'field' }, this.el('label', { text: 'Worksheet' }), this.sheetSelectEl);
    this.sheetWrapEl.hidden = true;

    const groupCb = this.makeCheckboxField('groupByPropertyNo', 'Group consecutive rows sharing Property No');
    const groupInput = groupCb.querySelector('input') as HTMLInputElement;
    groupInput.addEventListener('change', () => {
      if (this.bulkState.rawTable.length > 1) {
        this.bulkState.records = parseRowsToHiptUnits(this.bulkState.rawTable, this.config, {
          groupByPropertyNo: this.config.groupByPropertyNo,
        });
        this.reconcileRecordsWithLedger(this.bulkState.records);
        const nextPending = this.findNextPendingIndex();
        this.bulkState.activeIndex = nextPending >= 0 ? nextPending : 0;
        this.saveBulkState();
        this.renderBulkQueue();
      }
    });

    const statsGrid = this.el('div', { className: 'stats-grid' });
    for (const [k, lbl] of [
      ['total', 'Total'],
      ['pending', 'Pending'],
      ['filled', 'Filled'],
      ['saved', 'Done'],
      ['error', 'Error'],
    ]) {
      const b = this.el('b', { text: '0' });
      this.statsEls[k] = b;
      statsGrid.appendChild(this.el('div', { className: 'stat-box' }, b, this.el('span', { text: lbl })));
    }

    this.queueListEl = this.el('div', { className: 'queue-list' });

    const markSavedBtn = this.el('button', { className: 'btn secondary sm', text: 'Mark Done & Next', type: 'button' });
    const exportCsvBtn = this.el('button', { className: 'btn secondary sm', text: 'Export CSV', type: 'button' });
    const exportBtn = this.el('button', { className: 'btn secondary sm', text: 'Export XLSX', type: 'button' });
    const clearBtn = this.el('button', { className: 'btn secondary sm', text: 'Clear Queue', type: 'button' });

    markSavedBtn.addEventListener('click', () => this.handleMarkSavedAndNext());
    exportCsvBtn.addEventListener('click', () => {
      if (this.bulkState.records.length === 0) {
        this.setStatus('Nothing to export yet.', 'warn');
        return;
      }
      const csvText = buildUpdatedHiptCsv(this.bulkState.rawTable, this.bulkState.records);
      const base = (this.bulkState.fileName || 'hipt_units').replace(/\.(xlsx|xls|csv)$/i, '');
      this.triggerTextDownload(`${base}_updated.csv`, 'text/csv;charset=utf-8', csvText);
      this.setStatus(`Exported ${base}_updated.csv with permanent Done statuses.`, 'ok');
    });
    exportBtn.addEventListener('click', () => {
      if (this.bulkState.records.length === 0) {
        this.setStatus('Nothing to export yet.', 'warn');
        return;
      }
      const wb = buildHiptStatusExportWorkbook(this.bulkState.records);
      this.triggerWorkbookDownload('hipt_units_status.xlsx', workbookToUint8Array(wb));
      this.setStatus('Exported hipt_units_status.xlsx.', 'ok');
    });
    clearBtn.addEventListener('click', () => {
      this.linkedCsvHandle = null;
      this.bulkState = { fileName: '', sheetNames: [], activeSheet: '', rawTable: [], records: [], activeIndex: 0 };
      if (this.csvLinkLabelEl) this.csvLinkLabelEl.textContent = '';
      this.saveBulkState();
      this.renderBulkQueue();
      this.setStatus('Cleared active queue (permanent Done history stays protected).', 'neutral');
    });

    pane.append(
      fileInput,
      this.el('div', { className: 'btn-row' }, uploadBtn, linkCsvBtn, tplBtn),
      this.fileLabelEl,
      this.csvLinkLabelEl,
      this.sheetWrapEl,
      groupCb,
      this.makeCheckboxField('clickAddOwner', 'Click Owner "Add" button automatically'),
      this.makeCheckboxField('clickAddOccupier', 'Click Occupier "Add" button automatically'),
      this.makeCheckboxField('autoSaveInBulk', 'Auto-click Save after filling (use with caution)'),
      statsGrid,
      this.queueListEl,
      this.el('div', { className: 'btn-row' }, markSavedBtn, exportCsvBtn, exportBtn, clearBtn)
    );
    return pane;
  }

  private refreshDatalists(): void {
    const sets: Record<string, string[]> = {
      divisions: this.scannedCatalog.divisions?.length ? this.scannedCatalog.divisions : HIPT_DROPDOWN_CATALOG.divisions,
      districts: this.scannedCatalog.districts?.length ? this.scannedCatalog.districts : HIPT_DROPDOWN_CATALOG.districts,
      tehsils: this.scannedCatalog.tehsils?.length ? this.scannedCatalog.tehsils : HIPT_DROPDOWN_CATALOG.tehsils,
      circles: this.scannedCatalog.circles?.length ? this.scannedCatalog.circles : HIPT_DROPDOWN_CATALOG.circles,
      highways: this.scannedCatalog.highways?.length ? this.scannedCatalog.highways : HIPT_DROPDOWN_CATALOG.highways,
      propertyTypes: this.scannedCatalog.propertyTypes?.length ? this.scannedCatalog.propertyTypes : HIPT_DROPDOWN_CATALOG.propertyTypes,
      totalLandAreaUnits: this.scannedCatalog.totalLandAreaUnits?.length ? this.scannedCatalog.totalLandAreaUnits : HIPT_DROPDOWN_CATALOG.totalLandAreaUnits,
      constructionTypes: this.scannedCatalog.constructionTypes?.length ? this.scannedCatalog.constructionTypes : HIPT_DROPDOWN_CATALOG.constructionTypes,
      ownerTypes: this.scannedCatalog.ownerTypes?.length ? this.scannedCatalog.ownerTypes : HIPT_DROPDOWN_CATALOG.ownerTypes,
      genders: this.scannedCatalog.genders?.length ? this.scannedCatalog.genders : HIPT_DROPDOWN_CATALOG.genders,
      portionPrefixes: this.scannedCatalog.portionPrefixes?.length ? this.scannedCatalog.portionPrefixes : HIPT_DROPDOWN_CATALOG.portionPrefixes,
      portionIds: this.scannedCatalog.portionIds?.length ? this.scannedCatalog.portionIds : HIPT_DROPDOWN_CATALOG.portionIdsByPrefix.B,
      coverAreaUnits: this.scannedCatalog.coverAreaUnits?.length ? this.scannedCatalog.coverAreaUnits : HIPT_DROPDOWN_CATALOG.coverAreaUnits,
      classifications: this.scannedCatalog.classifications?.length ? this.scannedCatalog.classifications : HIPT_DROPDOWN_CATALOG.classifications,
      buildingTypes: this.scannedCatalog.buildingTypes?.length
        ? this.scannedCatalog.buildingTypes
        : [
            ...HIPT_DROPDOWN_CATALOG.buildingTypesByClassification.Residential,
            ...HIPT_DROPDOWN_CATALOG.buildingTypesByClassification.Commercial,
          ],
      occupancyStatuses: this.scannedCatalog.occupancyStatuses?.length ? this.scannedCatalog.occupancyStatuses : HIPT_DROPDOWN_CATALOG.occupancyStatuses,
      dcRateTehsils: this.scannedCatalog.dcRateTehsils?.length ? this.scannedCatalog.dcRateTehsils : HIPT_DROPDOWN_CATALOG.dcRateTehsils,
      dcRateTowns: this.scannedCatalog.dcRateTowns?.length ? this.scannedCatalog.dcRateTowns : HIPT_DROPDOWN_CATALOG.dcRateTowns,
      dcRateCircles: this.scannedCatalog.dcRateCircles?.length ? this.scannedCatalog.dcRateCircles : HIPT_DROPDOWN_CATALOG.dcRateCircles,
      dcRateMauzas: this.scannedCatalog.dcRateMauzas?.length ? this.scannedCatalog.dcRateMauzas : HIPT_DROPDOWN_CATALOG.dcRateMauzas,
      dcRateSquares: this.scannedCatalog.dcRateSquares?.length ? this.scannedCatalog.dcRateSquares : HIPT_DROPDOWN_CATALOG.dcRateSquares,
      dcRateKillas: this.scannedCatalog.dcRateKillas?.length ? this.scannedCatalog.dcRateKillas : HIPT_DROPDOWN_CATALOG.dcRateKillas,
      dcRateKhasras: this.scannedCatalog.dcRateKhasras || [],
    };

    for (const [key, dl] of this.datalistEls.entries()) {
      clearElement(dl);
      for (const optVal of sets[key] || []) {
        const opt = document.createElement('option');
        opt.value = optVal;
        dl.appendChild(opt);
      }
    }
  }

  private readStaticInputsIntoConfig(): void {
    for (const [key, input] of this.fieldInputs.entries()) {
      if (input.type === 'number') {
        const n = Number(input.value);
        (this.config as any)[key] = Number.isFinite(n) && n >= 0 ? n : (DEFAULT_HIPT_STATIC_CONFIG as any)[key];
      } else {
        (this.config as any)[key] = input.value.trim();
      }
    }
  }

  private syncInputsFromConfig(): void {
    for (const [key, input] of this.fieldInputs.entries()) {
      const val = (this.config as any)[key];
      input.value = val !== undefined && val !== null ? String(val) : '';
    }
    for (const [key, cb] of this.fieldCheckboxes.entries()) {
      cb.checked = Boolean((this.config as any)[key]);
    }
  }

  private setMode(next: HiptHudMode): void {
    if (this.phase === 'running') return;
    this.mode = next;
    this.saveMode();
    this.renderMode();
  }

  private setOpen(open: boolean): void {
    this.isOpen = open;
    this.panelEl?.classList.toggle('open', open);
  }

  private setPhase(next: HiptRunPhase): void {
    this.phase = next;
    if (this.panelEl) this.panelEl.dataset.phase = next;
    const labels: Record<HiptRunPhase, string> = {
      idle: 'Idle',
      running: 'Running',
      done: 'Done',
      stopped: 'Stopped',
      skipped: 'Skipped',
      error: 'Error',
    };
    if (this.pillTextEl) this.pillTextEl.textContent = labels[next];
    if (this.primaryActionBtn) this.primaryActionBtn.hidden = next === 'running';
    if (this.stopBtn) this.stopBtn.hidden = next !== 'running';
    if (this.progressBarFillEl) {
      this.progressBarFillEl.style.width = next === 'running' ? '55%' : next === 'done' ? '100%' : '0%';
    }
  }

  private setStatus(text: string, kind: 'neutral' | 'ok' | 'warn' | 'error'): void {
    this.statusText = text;
    this.statusKind = kind;
    if (this.msgEl) {
      this.msgEl.textContent = text;
      this.msgEl.className = `msg${kind === 'neutral' ? '' : ' ' + kind}`;
    }
  }

  private addLog(text: string, level: 'info' | 'success' | 'warn' | 'error'): void {
    const line = `[${new Date().toLocaleTimeString()}] ${text}`;
    this.logLines.push({ text: line, level });
    if (this.logLines.length > 150) {
      this.logLines.shift();
    }
    this.renderLogs();
  }

  private renderLogs(): void {
    if (!this.logBoxEl) return;
    clearElement(this.logBoxEl);
    for (const entry of this.logLines) {
      const div = this.el('div', { className: `log-line ${entry.level}`, text: entry.text });
      this.logBoxEl.appendChild(div);
    }
    this.logBoxEl.scrollTop = this.logBoxEl.scrollHeight;
  }

  private handleStopClick(): void {
    if (!this.activeRunId) return;
    if (!this.stopArmed) {
      this.stopArmed = true;
      if (this.stopBtn) {
        this.stopBtn.textContent = 'Confirm Stop';
        this.stopBtn.classList.add('armed');
      }
      if (this.stopTimer) clearTimeout(this.stopTimer);
      this.stopTimer = setTimeout(() => this.disarmStop(), 3000);
      return;
    }
    this.endRun('stopped', 'Stopped by user.', 'warn');
  }

  private disarmStop(): void {
    this.stopArmed = false;
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.stopBtn) {
      this.stopBtn.textContent = 'Stop';
      this.stopBtn.classList.remove('armed');
    }
  }

  private renderMode(): void {
    const isSingle = this.mode === 'single';
    this.singleTabBtn?.classList.toggle('active', isSingle);
    this.bulkTabBtn?.classList.toggle('active', !isSingle);
    if (this.singlePaneEl) this.singlePaneEl.hidden = !isSingle;
    if (this.bulkPaneEl) this.bulkPaneEl.hidden = isSingle;
    if (this.primaryActionBtn) {
      this.primaryActionBtn.textContent = isSingle ? 'Fill Static' : 'Fill Current Row';
    }
  }

  private renderBulkQueue(): void {
    const { fileName, sheetNames, activeSheet, records, activeIndex } = this.bulkState;
    if (this.fileLabelEl) {
      this.fileLabelEl.textContent = fileName
        ? `File: ${fileName} (${records.length} property unit${records.length === 1 ? '' : 's'})`
        : 'No spreadsheet loaded.';
    }
    if (this.sheetWrapEl && this.sheetSelectEl) {
      clearElement(this.sheetSelectEl);
      for (const name of sheetNames) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        opt.selected = name === activeSheet;
        this.sheetSelectEl.appendChild(opt);
      }
      this.sheetWrapEl.hidden = sheetNames.length <= 1;
    }

    const counts = { total: records.length, pending: 0, filled: 0, saved: 0, error: 0 };
    for (const r of records) counts[r.status]++;
    for (const [k, v] of Object.entries(counts)) {
      if (this.statsEls[k]) this.statsEls[k].textContent = String(v);
    }

    if (!this.queueListEl) return;
    clearElement(this.queueListEl);
    if (records.length === 0) {
      this.queueListEl.appendChild(
        this.el('div', { className: 'queue-empty', text: 'Upload an Excel or CSV file to populate units.' })
      );
      return;
    }

    records.forEach((rec, idx) => {
      const ownerSummary = rec.unit.owners.map((o) => o.name).filter(Boolean).join(', ') || 'No owner';
      const item = this.el(
        'div',
        { className: `queue-item${idx === activeIndex ? ' active' : ''}` },
        this.el(
          'div',
          { className: 'queue-meta' },
          this.el('div', {
            className: 'queue-title',
            text: `${rec.unitKey || `Unit #${idx + 1}`} · Prop ${rec.unit.propertyNo || '—'} · Row #${rec.rowNumbers.join(',')}`,
          }),
          this.el('div', {
            className: 'queue-sub',
            text: `${ownerSummary} (${rec.unit.owners.length}O / ${rec.unit.occupiers.length}Occ)`,
          })
        ),
        this.el('span', {
          className: `badge ${rec.status}`,
          text: rec.status === 'saved' ? 'Done' : rec.status,
        })
      );
      item.addEventListener('click', () => {
        this.bulkState.activeIndex = idx;
        this.saveBulkState();
        this.renderBulkQueue();
      });
      this.queueListEl?.appendChild(item);
    });
  }

  private renderAll(): void {
    this.renderMode();
    this.setPhase(this.phase);
    this.setStatus(this.statusText, this.statusKind);
    this.renderBulkQueue();
    this.renderLogs();
  }
}
