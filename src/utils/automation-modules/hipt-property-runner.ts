/**
 * Autobrow - HIPT (Punjab Highway Immovable Property Tax) Property HUD & Automation Engine
 * Consolidates Single-mode static autofill + Bulk Excel/CSV property unit automation.
 * 100% DOM-safe (zero innerHTML / outerHTML / insertAdjacentHTML) for strict AMO/CWS compliance.
 */
import { clearElement } from '../dom-safe';
import { DraggableController, makeElementDraggable } from '../ui-draggable';
import {
  isHiptAddEditPropertyUrl,
  isHiptArrearSearchUrl,
  isHiptNewPropertyUrl,
  isHiptPropertySearchUrl,
  isHiptTargetUrl,
} from '../matcher';
import {
  buildEmptyArrears,
  buildHiptStatusExportWorkbook,
  buildHiptTemplateWorkbook,
  buildUpdatedHiptCsv,
  DEFAULT_HIPT_STATIC_CONFIG,
  formatCnicDashed,
  formatStatusForSheet,
  HIPT_ARREAR_YEARS,
  HIPT_DROPDOWN_CATALOG,
  HiptBulkUnitRecord,
  HiptFieldAuditItem,
  HiptOccupierEntry,
  HiptOwnerEntry,
  HiptPropertyUnit,
  HiptScannedCatalog,
  HiptStaticDefaults,
  HiptUnitAuditReport,
  isValidPortalSystemPin,
  normalizeArrearAmount,
  normalizeCnicDigits,
  normalizeCollapsedText,
  normalizeCompareText,
  normalizeOwnerType,
  normalizePositiveAreaValue,
  normalizeUnitKey,
  parseRowsToHiptUnits,
  parseShareFraction,
  parseWorkbookToTable,
  splitPipeValues,
  workbookToUint8Array,
} from './hipt-schema';

export type HiptHudMode = 'single' | 'bulk';
export type HiptBulkWorkflow = 'feed' | 'arrear' | 'editArrear';
export type HiptRunPhase = 'idle' | 'running' | 'done' | 'stopped' | 'skipped' | 'error';

export interface HiptCompletedEntry {
  unitKey: string;
  systemPin?: string;
  propertyNo: string;
  serialNo: string;
  savedAt: number;
  submitted?: boolean;
  fileName?: string;
}

interface PersistedBulkState {
  fileName: string;
  sheetNames: string[];
  activeSheet: string;
  rawTable: unknown[][];
  records: HiptBulkUnitRecord[];
  activeIndex: number;
  updatedAt?: number;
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
  BULK_WORKFLOW: 'autobrow_hipt_bulk_workflow_v1',
  LEDGER: 'autobrow_hipt_completed_ledger_v1',
  ARREAR_LEDGER: 'autobrow_hipt_arrear_ledger_v1',
  AUTO_RUN: 'autobrow_hipt_autonomous_active_v1',
  AUTO_SUBMIT_ONLY: 'autobrow_hipt_autonomous_submit_only_v1',
  AUTO_EDIT_ARREAR: 'autobrow_hipt_autonomous_edit_arrear_v1',
  EDIT_ARREAR_DONE_KEYS: 'autobrow_hipt_edit_arrear_done_keys_v1',
  MIGRATION_V166: 'autobrow_hipt_migration_v166_done',
  MIGRATION_V176: 'autobrow_hipt_migration_v176_done',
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
  width: 256px;
  max-width: calc(100vw - 24px);
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.08), 0 18px 36px -12px rgba(15, 23, 42, 0.28);
  font: 12px/1.4 var(--sans);
  z-index: 2147483647;
  overflow: hidden;
  transition: width 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}
.panel.open {
  width: 344px;
}
.panel:not(.open) .head { padding: 0 6px 0 9px; }
.panel:not(.open) .ttl { gap: 5px; }
.panel:not(.open) .ttl strong { font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; }
.panel:not(.open) .top-bar { padding: 6px 8px 8px; }
.panel:not(.open) .tab { font-size: 10.5px; padding: 0 4px; }
.panel:not(.open) .btn { padding: 0 8px; font-size: 10.5px; }

button, input, select, summary { font: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled, input:disabled, select:disabled { cursor: not-allowed; opacity: 0.55; }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid #2f6feb; outline-offset: 2px; }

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
.tabs.tabs-3 {
  grid-template-columns: repeat(3, 1fr);
}
.tab {
  height: 26px;
  border: 0;
  background: transparent;
  border-radius: 7px;
  font-weight: 600;
  font-size: 11.5px;
  color: var(--ink-2);
  transition: background 0.14s ease, color 0.14s ease, transform 0.1s ease;
}
.tab:active:not(:disabled) { transform: scale(0.97); }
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
  transition: background 0.14s ease, filter 0.14s ease, transform 0.12s ease, border-color 0.14s ease;
}
.btn:active:not(:disabled) { transform: scale(0.97); }
.btn.primary { background: var(--teal); color: #ffffff; }
.btn.primary:hover:not(:disabled) { filter: brightness(1.07); }
.btn.secondary { background: var(--wash); color: var(--ink); border: 1px solid var(--line); }
.btn.secondary:hover:not(:disabled) { background: #e8edf5; }
.btn.danger { background: var(--red); color: #ffffff; }
.btn.danger.armed { background: #7d1a11; box-shadow: 0 0 0 3px var(--red-wash); }
.btn.sm { height: 26px; padding: 0 9px; font-size: 11px; }

.icon-btn.chev { transition: transform 0.26s cubic-bezier(0.22, 1, 0.36, 1); }
.panel.open .icon-btn.chev { transform: rotate(180deg); }

.collapse {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}
.panel.open .collapse { grid-template-rows: 1fr; }
.collapse-in {
  min-height: 0;
  overflow: hidden;
  visibility: hidden;
  transition: visibility 0s linear 0.26s;
}
.panel.open .collapse-in { visibility: visible; transition-delay: 0s; }
.body {
  padding: 12px;
  max-height: var(--ab-body-max, calc(100vh - 170px));
  overflow-y: auto;
  scrollbar-width: thin;
}
.body::-webkit-scrollbar,
.log::-webkit-scrollbar { width: 5px; height: 5px; }
.body::-webkit-scrollbar-thumb,
.log::-webkit-scrollbar-thumb { background: rgba(100, 116, 139, 0.35); border-radius: 999px; }
.body::-webkit-scrollbar-track,
.log::-webkit-scrollbar-track { background: transparent; }
@media (prefers-reduced-motion: reduce) {
  .panel, .collapse, .collapse-in, .icon-btn.chev, .btn, .tab { transition: none !important; animation: none !important; }
}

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
.badge-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-end;
  flex-shrink: 0;
}
.badge {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 650;
  text-transform: uppercase;
  flex-shrink: 0;
  white-space: nowrap;
}
.badge.pending { background: var(--wash); color: var(--ink-2); }
.badge.filled { background: var(--blue-wash); color: var(--blue); }
.badge.saved { background: var(--teal-wash); color: var(--teal); }
.badge.submitted { background: var(--teal-wash); color: var(--teal); }
.badge.error { background: var(--red-wash); color: var(--red); }
.badge.skipped { background: var(--amber-wash); color: var(--amber); }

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
  private bulkWorkflow: HiptBulkWorkflow = 'feed';
  private phase: HiptRunPhase = 'idle';
  private isOpen = false;
  private manualLaunch = false;
  private closedForUrl = '';

  private config: HiptStaticDefaults = { ...DEFAULT_HIPT_STATIC_CONFIG };
  private scannedCatalog: HiptScannedCatalog = {};
  private currentWorkbookBytes: Uint8Array | null = null;
  private completedLedger: Record<string, HiptCompletedEntry> = {};
  private arrearLedger: Record<string, HiptCompletedEntry> = {};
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
  private skippedControls: Set<string> = new Set();
  private autonomousActive = false;
  private autonomousResumeTimer: ReturnType<typeof setTimeout> | null = null;
  private editArrearAttemptedKeys: Set<string> = new Set();

  private logLines: Array<{ text: string; level: 'info' | 'success' | 'warn' | 'error' }> = [];
  private statusText = 'Ready.';
  private statusKind: 'neutral' | 'ok' | 'warn' | 'error' = 'neutral';

  // UI refs (inside Shadow DOM)
  private pillTextEl: HTMLElement | null = null;
  private progressBarFillEl: HTMLElement | null = null;
  private singleTabBtn: HTMLButtonElement | null = null;
  private bulkTabBtn: HTMLButtonElement | null = null;
  private wfFeedTabBtn: HTMLButtonElement | null = null;
  private wfArrearTabBtn: HTMLButtonElement | null = null;
  private wfEditArrearTabBtn: HTMLButtonElement | null = null;
  private feedControlsEl: HTMLElement | null = null;
  private arrearControlsEl: HTMLElement | null = null;
  private editArrearControlsEl: HTMLElement | null = null;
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
  private singleSheetHintEl: HTMLElement | null = null;
  private csvLinkLabelEl: HTMLElement | null = null;
  private fieldInputs: Map<string, HTMLInputElement> = new Map();
  private fieldCheckboxes: Map<string, HTMLInputElement> = new Map();
  private datalistEls: Map<string, HTMLDataListElement> = new Map();
  private dragController: DraggableController | null = null;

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
    if (HiptPropertyRunner.instance?.autonomousResumeTimer) {
      clearTimeout(HiptPropertyRunner.instance.autonomousResumeTimer);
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
      const savedWf = localStorage.getItem(STORAGE_KEYS.BULK_WORKFLOW);
      if (savedWf === 'feed' || savedWf === 'arrear' || savedWf === 'editArrear') {
        this.bulkWorkflow = savedWf;
      }
      const rawCfg = localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg);
        this.config = { ...DEFAULT_HIPT_STATIC_CONFIG, ...parsed };
      }
      if (localStorage.getItem(STORAGE_KEYS.MIGRATION_V166) !== '1') {
        localStorage.setItem(STORAGE_KEYS.MIGRATION_V166, '1');
        if (this.config.singleAutoRun) {
          this.config.singleAutoRun = false;
          if (rawCfg) {
            localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(this.config));
          }
        }
      }
      if (localStorage.getItem(STORAGE_KEYS.MIGRATION_V176) !== '1') {
        localStorage.setItem(STORAGE_KEYS.MIGRATION_V176, '1');
        if (this.config.dcRateSquareNo === '64') {
          this.config.dcRateSquareNo = '';
          if (rawCfg) {
            localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(this.config));
          }
        }
      }
      const rawLedger = localStorage.getItem(STORAGE_KEYS.LEDGER);
      if (rawLedger) {
        const parsedLedger = JSON.parse(rawLedger);
        if (parsedLedger && typeof parsedLedger === 'object') {
          this.completedLedger = parsedLedger;
        }
      }
      const rawArrearLedger = localStorage.getItem(STORAGE_KEYS.ARREAR_LEDGER);
      if (rawArrearLedger) {
        const parsedArrearLedger = JSON.parse(rawArrearLedger);
        if (parsedArrearLedger && typeof parsedArrearLedger === 'object') {
          this.arrearLedger = parsedArrearLedger;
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
        this.reconcileArrearsWithLedger(this.bulkState.records);
        const changedSq = this.sanitizeCachedBulkSquares();
        const changedVal = this.sanitizeCachedBulkValues();
        if (changedSq || changedVal) {
          localStorage.setItem(STORAGE_KEYS.BULK, JSON.stringify(this.bulkState));
        }
      }
      const rawCatalog = localStorage.getItem(STORAGE_KEYS.CATALOG);
      if (rawCatalog) {
        this.scannedCatalog = JSON.parse(rawCatalog) || {};
      }
      if (typeof sessionStorage !== 'undefined') {
        this.autonomousActive = sessionStorage.getItem(STORAGE_KEYS.AUTO_RUN) === '1';
      }
    } catch {
      // Ignore storage failures
    }
  }

  private setAutonomousActive(active: boolean): void {
    this.autonomousActive = active;
    if (!active && this.autonomousResumeTimer) {
      clearTimeout(this.autonomousResumeTimer);
      this.autonomousResumeTimer = null;
    }
    if (!active) {
      this.editArrearAttemptedKeys.clear();
    }
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (active) {
          sessionStorage.setItem(STORAGE_KEYS.AUTO_RUN, '1');
        } else {
          sessionStorage.removeItem(STORAGE_KEYS.AUTO_RUN);
          sessionStorage.removeItem(STORAGE_KEYS.AUTO_SUBMIT_ONLY);
          sessionStorage.removeItem(STORAGE_KEYS.AUTO_EDIT_ARREAR);
          sessionStorage.removeItem(STORAGE_KEYS.EDIT_ARREAR_DONE_KEYS);
        }
      }
    } catch {}
  }

  private isRecordPendingArrear(rec: HiptBulkUnitRecord | null | undefined): boolean {
    if (!rec) return false;
    const ledgerKey = normalizeUnitKey(rec.unitKey);
    const feedDone = rec.status === 'saved' || (ledgerKey !== '' && Boolean(this.completedLedger[ledgerKey]));
    if (!feedDone) return false;
    if ((rec.arrearStatus || 'pending') !== 'pending') return false;
    if (ledgerKey && Boolean(this.arrearLedger[ledgerKey])) return false;
    if (!isValidPortalSystemPin(rec.unit?.systemPin, rec.unitKey)) return false;
    return true;
  }

  private findNextPendingArrearIndex(): number {
    const { records, activeIndex } = this.bulkState;
    for (let i = activeIndex; i < records.length; i++) {
      if (this.isRecordPendingArrear(records[i])) return i;
    }
    for (let i = 0; i < records.length; i++) {
      if (this.isRecordPendingArrear(records[i])) return i;
    }
    return -1;
  }

  private isRecordPendingSubmit(rec: HiptBulkUnitRecord | null | undefined): boolean {
    if (!rec) return false;
    const ledgerKey = normalizeUnitKey(rec.unitKey);
    const feedDone = rec.status === 'saved' || (ledgerKey !== '' && Boolean(this.completedLedger[ledgerKey]));
    if (!feedDone) return false;
    const arrSt = rec.arrearStatus || 'pending';
    if (arrSt !== 'filled' && arrSt !== 'saved') return false;
    if (ledgerKey && this.arrearLedger[ledgerKey]?.submitted === true) return false;
    if (!isValidPortalSystemPin(rec.unit?.systemPin, rec.unitKey)) return false;
    return true;
  }

  private findNextPendingSubmitIndex(): number {
    const { records, activeIndex } = this.bulkState;
    for (let i = activeIndex; i < records.length; i++) {
      if (this.isRecordPendingSubmit(records[i])) return i;
    }
    for (let i = 0; i < records.length; i++) {
      if (this.isRecordPendingSubmit(records[i])) return i;
    }
    return -1;
  }

  private reloadFreshForNextUnit(targetUrl?: string): void {
    try {
      if (typeof window === 'undefined' || !window.location) return;
      if (targetUrl && window.location.href !== targetUrl) {
        window.location.href = targetUrl;
        return;
      }
      if (typeof window.location.reload === 'function') {
        window.location.reload();
      }
    } catch {
      // Safe fallback in test / restricted environments — caller continues loop
    }
  }

  private getEditArrearDoneSet(): Set<string> {
    const out = new Set<string>(this.editArrearAttemptedKeys);
    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(STORAGE_KEYS.EDIT_ARREAR_DONE_KEYS);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            for (const x of arr) {
              const k = normalizeUnitKey(String(x || ''));
              if (k) out.add(k);
            }
          }
        }
      }
    } catch {}
    return out;
  }

  private markEditArrearAttempted(unitKey: string): void {
    const key = normalizeUnitKey(unitKey);
    if (!key) return;
    this.editArrearAttemptedKeys.add(key);
    const done = this.getEditArrearDoneSet();
    done.add(key);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(STORAGE_KEYS.EDIT_ARREAR_DONE_KEYS, JSON.stringify(Array.from(done)));
      }
    } catch {}
  }

  private clearEditArrearDoneSet(): void {
    this.editArrearAttemptedKeys.clear();
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(STORAGE_KEYS.EDIT_ARREAR_DONE_KEYS);
      }
    } catch {}
  }

  private isRecordEligibleForEditArrear(
    rec: HiptBulkUnitRecord | null | undefined,
    scope: 'errors' | 'all'
  ): boolean {
    if (!rec) return false;
    if (!isValidPortalSystemPin(rec.unit?.systemPin, rec.unitKey)) return false;
    const key = normalizeUnitKey(rec.unitKey);
    if (key && this.getEditArrearDoneSet().has(key)) return false;
    if (scope === 'errors' && (rec.arrearStatus || 'pending') !== 'error') return false;
    return true;
  }

  private findNextEditArrearIndex(scope: 'errors' | 'all'): number {
    const { records, activeIndex } = this.bulkState;
    for (let i = activeIndex; i < records.length; i++) {
      if (this.isRecordEligibleForEditArrear(records[i], scope)) return i;
    }
    for (let i = 0; i < records.length; i++) {
      if (this.isRecordEligibleForEditArrear(records[i], scope)) return i;
    }
    return -1;
  }

  private scheduleAutonomousResume(): void {
    if (!this.autonomousActive || this.mode !== 'bulk' || this.activeRunId || this.autonomousResumeTimer) {
      return;
    }
    let editScope: 'errors' | 'all' | null = null;
    let isSubmitOnly = false;
    try {
      if (typeof sessionStorage !== 'undefined') {
        const rawEdit = sessionStorage.getItem(STORAGE_KEYS.AUTO_EDIT_ARREAR);
        if (rawEdit === 'errors' || rawEdit === 'all') {
          editScope = rawEdit;
        }
        isSubmitOnly = sessionStorage.getItem(STORAGE_KEYS.AUTO_SUBMIT_ONLY) === '1';
      }
    } catch {}
    if (editScope) {
      if (this.findNextEditArrearIndex(editScope) < 0) {
        this.setAutonomousActive(false);
        return;
      }
      const waitMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 150);
      this.autonomousResumeTimer = setTimeout(() => {
        this.autonomousResumeTimer = null;
        if (this.autonomousActive && this.mode === 'bulk' && !this.activeRunId) {
          void this.startAutonomousEditArrearRun(editScope!, true);
        }
      }, waitMs);
      return;
    }
    if (isSubmitOnly) {
      if (this.findNextPendingSubmitIndex() < 0) {
        this.setAutonomousActive(false);
        return;
      }
      const waitMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 150);
      this.autonomousResumeTimer = setTimeout(() => {
        this.autonomousResumeTimer = null;
        if (this.autonomousActive && this.mode === 'bulk' && !this.activeRunId) {
          void this.startAutonomousSubmitRun();
        }
      }, waitMs);
      return;
    }
    if (this.bulkWorkflow === 'arrear') {
      if (this.findNextPendingArrearIndex() < 0) {
        this.setAutonomousActive(false);
        return;
      }
      const waitMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 150);
      this.autonomousResumeTimer = setTimeout(() => {
        this.autonomousResumeTimer = null;
        if (this.autonomousActive && this.mode === 'bulk' && this.bulkWorkflow === 'arrear' && !this.activeRunId) {
          void this.startAutonomousArrearRun();
        }
      }, waitMs);
      return;
    }
    if (this.findNextPendingIndex() < 0) {
      this.setAutonomousActive(false);
      return;
    }
    const waitMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 150);
    this.autonomousResumeTimer = setTimeout(() => {
      this.autonomousResumeTimer = null;
      if (this.autonomousActive && this.mode === 'bulk' && !this.activeRunId) {
        void this.startAutonomousBulkRun();
      }
    }, waitMs);
  }

  public async hydrateFromExtensionStorage(): Promise<void> {
    try {
      const data = await this.extStorageGet([
        STORAGE_KEYS.LEDGER,
        STORAGE_KEYS.ARREAR_LEDGER,
        STORAGE_KEYS.BULK,
        STORAGE_KEYS.CONFIG,
        STORAGE_KEYS.MODE,
        STORAGE_KEYS.BULK_WORKFLOW,
        STORAGE_KEYS.CATALOG,
        STORAGE_KEYS.MIGRATION_V166,
        STORAGE_KEYS.MIGRATION_V176,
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

      const storedArrearLedger = data[STORAGE_KEYS.ARREAR_LEDGER];
      if (storedArrearLedger && typeof storedArrearLedger === 'object') {
        for (const [k, entry] of Object.entries(storedArrearLedger as Record<string, HiptCompletedEntry>)) {
          if (!entry || typeof entry !== 'object') continue;
          const prev = this.arrearLedger[k];
          if (!prev || (entry.savedAt || 0) > (prev.savedAt || 0)) {
            this.arrearLedger[k] = entry;
            changed = true;
          }
        }
      }

      const hasLsMode = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.MODE);
      if ((data[STORAGE_KEYS.MODE] === 'single' || data[STORAGE_KEYS.MODE] === 'bulk') && !hasLsMode) {
        this.mode = data[STORAGE_KEYS.MODE];
        changed = true;
      }

      const hasLsWf = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.BULK_WORKFLOW);
      if (
        (data[STORAGE_KEYS.BULK_WORKFLOW] === 'feed' ||
          data[STORAGE_KEYS.BULK_WORKFLOW] === 'arrear' ||
          data[STORAGE_KEYS.BULK_WORKFLOW] === 'editArrear') &&
        !hasLsWf
      ) {
        this.bulkWorkflow = data[STORAGE_KEYS.BULK_WORKFLOW];
        changed = true;
      }

      const hasLsCfg = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (data[STORAGE_KEYS.CONFIG] && typeof data[STORAGE_KEYS.CONFIG] === 'object' && !hasLsCfg) {
        this.config = { ...DEFAULT_HIPT_STATIC_CONFIG, ...data[STORAGE_KEYS.CONFIG] };
        changed = true;
      }

      if (!data[STORAGE_KEYS.MIGRATION_V166]) {
        const updates: Record<string, any> = { [STORAGE_KEYS.MIGRATION_V166]: true };
        if (this.config.singleAutoRun || data[STORAGE_KEYS.CONFIG]?.singleAutoRun) {
          this.config.singleAutoRun = false;
          updates[STORAGE_KEYS.CONFIG] = this.config;
          changed = true;
        }
        this.extStorageSet(updates);
      }

      if (!data[STORAGE_KEYS.MIGRATION_V176]) {
        const updates: Record<string, any> = { [STORAGE_KEYS.MIGRATION_V176]: true };
        if (this.config.dcRateSquareNo === '64' || data[STORAGE_KEYS.CONFIG]?.dcRateSquareNo === '64') {
          this.config.dcRateSquareNo = '';
          updates[STORAGE_KEYS.CONFIG] = this.config;
          changed = true;
        }
        this.extStorageSet(updates);
      }

      const hasLsCat = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.CATALOG);
      if (data[STORAGE_KEYS.CATALOG] && typeof data[STORAGE_KEYS.CATALOG] === 'object' && !hasLsCat) {
        this.scannedCatalog = data[STORAGE_KEYS.CATALOG];
        changed = true;
      }

      const storedBulk = data[STORAGE_KEYS.BULK];
      if (storedBulk && typeof storedBulk === 'object' && Array.isArray(storedBulk.records)) {
        const storedNewer = (storedBulk.updatedAt || 0) > (this.bulkState.updatedAt || 0);
        if (
          storedBulk.records.length > 0 &&
          (this.bulkState.records.length === 0 || storedNewer)
        ) {
          this.bulkState = {
            fileName: storedBulk.fileName || '',
            sheetNames: Array.isArray(storedBulk.sheetNames) ? storedBulk.sheetNames : [],
            activeSheet: storedBulk.activeSheet || '',
            rawTable:
              Array.isArray(storedBulk.rawTable) && storedBulk.rawTable.length > 0
                ? storedBulk.rawTable
                : storedBulk.fileName === this.bulkState.fileName
                ? this.bulkState.rawTable
                : [],
            records: storedBulk.records,
            activeIndex: Number.isFinite(storedBulk.activeIndex) ? storedBulk.activeIndex : 0,
            updatedAt: storedBulk.updatedAt || Date.now(),
          };
          changed = true;
        }
      }

      this.ensureRecordKeys(this.bulkState.records);
      const { restoredDoneCount } = this.reconcileRecordsWithLedger(this.bulkState.records);
      const { restoredDoneCount: restoredArrearCount } = this.reconcileArrearsWithLedger(this.bulkState.records);
      if (restoredDoneCount > 0 || restoredArrearCount > 0) changed = true;
      const changedSq = this.sanitizeCachedBulkSquares();
      const changedVal = this.sanitizeCachedBulkValues();
      if (changedSq || changedVal) {
        this.saveBulkState();
        changed = true;
      }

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

  private sanitizeCachedBulkValues(): boolean {
    let modified = false;
    for (const rec of this.bulkState.records) {
      if (!rec?.unit) continue;
      if (rec.unit.totalLandArea) {
        const nextLand = normalizePositiveAreaValue(rec.unit.totalLandArea).value;
        if (nextLand !== rec.unit.totalLandArea) {
          rec.unit.totalLandArea = nextLand;
          modified = true;
        }
      }
      if (Array.isArray(rec.unit.occupiers)) {
        for (const occ of rec.unit.occupiers) {
          if (occ.coverArea) {
            const nextArea = normalizePositiveAreaValue(occ.coverArea).value;
            if (nextArea !== occ.coverArea) {
              occ.coverArea = nextArea;
              modified = true;
            }
          }
        }
      }
      if (Array.isArray(rec.unit.owners)) {
        for (const owner of rec.unit.owners) {
          if (owner.ownerType) {
            const nextType = normalizeOwnerType(owner.ownerType, 'Regular');
            if (nextType !== owner.ownerType) {
              owner.ownerType = nextType;
              modified = true;
            }
          }
        }
      }
    }
    return modified;
  }

  private sanitizeCachedBulkSquares(): boolean {
    if (this.bulkState.rawTable.length < 2 || this.bulkState.records.length === 0) return false;
    const reparsed = parseRowsToHiptUnits(this.bulkState.rawTable, {
      ...this.config,
      dcRateSquareNo: '',
      dcRateKillaNo: '',
      dcRateKhasraNo: '',
    });
    const byKey = new Map<string, string>();
    const byFirstRow = new Map<number, string>();
    for (const r of reparsed) {
      if (r.unitKey) byKey.set(normalizeUnitKey(r.unitKey), r.unit.dcRateSquareNo);
      if (r.rowNumbers.length > 0) byFirstRow.set(r.rowNumbers[0], r.unit.dcRateSquareNo);
    }

    let modified = false;
    for (const rec of this.bulkState.records) {
      const stale = String(rec.unit.dcRateSquareNo || '').trim();
      if (!stale) continue;
      const keyMatch = rec.unitKey ? byKey.get(normalizeUnitKey(rec.unitKey)) : undefined;
      const rowMatch = rec.rowNumbers.length > 0 ? byFirstRow.get(rec.rowNumbers[0]) : undefined;
      const freshSq = keyMatch !== undefined ? keyMatch : rowMatch;
      if (freshSq === '') {
        rec.unit.dcRateSquareNo = '';
        modified = true;
      }
    }
    return modified;
  }

  private async triggerBlankNgSelectOption(el: HTMLElement, blankOpt: HTMLElement): Promise<void> {
    if (el.querySelectorAll('.ng-value').length > 0) return;
    HiptPropertyRunner.realClick(blankOpt);
    await this.sleep(100);
    if (el.querySelectorAll('.ng-value').length === 0) {
      const keyTarget = (el.querySelector('.ng-input input') as HTMLElement | null) || el;
      for (const type of ['keydown', 'keyup'] as const) {
        const ev = new KeyboardEvent(type, {
          key: 'Enter',
          code: 'Enter',
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(ev, 'keyCode', { get: () => 13 });
        Object.defineProperty(ev, 'which', { get: () => 13 });
        keyTarget.dispatchEvent(ev);
      }
    }
    await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 260));
  }

  private async selectBlankOptionIfOnlyBlank(
    el: HTMLElement,
    label: string,
    runId?: number
  ): Promise<boolean> {
    const ctrlName = (el.getAttribute('formcontrolname') || el.getAttribute('formControlName') || '').toLowerCase();
    const ready = await this.waitForCondition(
      () => !el.classList.contains('ng-select-disabled') && !el.querySelector('.ng-spinner-loader'),
      Math.min(this.config.waitTimeoutMs, 2500),
      120,
      runId
    );
    if (!ready) return false;

    if (!el.classList.contains('ng-select-opened')) {
      const opener =
        (el.querySelector('.ng-select-container') as HTMLElement | null) ||
        (el.querySelector('.ng-arrow-wrapper') as HTMLElement | null) ||
        el;
      HiptPropertyRunner.realClick(opener);
      await this.sleep(Math.max(120, Math.min(this.config.dropdownReadyDelayMs || 120, 350)));
    }

    await this.waitForCondition(
      () => HiptPropertyRunner.getNgSelectOptions(el).length > 0,
      Math.min(this.config.waitTimeoutMs, 1500),
      120,
      runId
    );

    const rawOpts = HiptPropertyRunner.getNgSelectOptions(el);
    const nonEmpty = rawOpts.filter((o) => {
      const t = (o.textContent || '').trim();
      return t && !PLACEHOLDER_REGEX.test(t);
    });
    const blankOpt = rawOpts.find((o) => (o.textContent || '').trim() === '');

    if (nonEmpty.length === 0 && blankOpt) {
      await this.triggerBlankNgSelectOption(el, blankOpt);
      HiptPropertyRunner.closeNgSelect(el);
      if (ctrlName) this.skippedControls.add(ctrlName);
      this.addLog(`[DC Rate] ${label} has only a blank option for this Mauza; selected blank value.`, 'info');
      return true;
    }

    HiptPropertyRunner.closeNgSelect(el);
    return false;
  }

  private ensureRecordKeys(records: HiptBulkUnitRecord[]): void {
    for (const rec of records) {
      if (!rec.unitKey) {
        rec.unitKey = rec.unit?.propertyNo
          ? `${rec.unit.highway || this.config.highway}::${rec.unit.propertyNo}`
          : rec.id;
      }
      if (!rec.arrearStatus) {
        rec.arrearStatus = 'pending';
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

  private saveArrearLedger(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.ARREAR_LEDGER, JSON.stringify(this.arrearLedger));
      }
    } catch {}
    this.extStorageSet({ [STORAGE_KEYS.ARREAR_LEDGER]: this.arrearLedger });
  }

  private saveBulkWorkflow(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.BULK_WORKFLOW, this.bulkWorkflow);
      }
    } catch {}
    this.extStorageSet({ [STORAGE_KEYS.BULK_WORKFLOW]: this.bulkWorkflow });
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
    const updatedAt = Date.now();
    this.bulkState.updatedAt = updatedAt;
    const toStore: PersistedBulkState = {
      ...this.bulkState,
      updatedAt,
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
            systemPin: rec.unit.systemPin || undefined,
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
        systemPin: rec.unit.systemPin || undefined,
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

  private reconcileArrearsWithLedger(
    records: HiptBulkUnitRecord[]
  ): { csvDoneCount: number; ledgerDoneCount: number; restoredDoneCount: number } {
    this.ensureRecordKeys(records);
    let csvDoneCount = 0;
    let ledgerDoneCount = 0;
    let ledgerUpdated = false;

    for (const rec of records) {
      const k = normalizeUnitKey(rec.unitKey);
      if (!k) continue;
      if (rec.arrearStatus === 'submitted') {
        csvDoneCount++;
        if (!this.arrearLedger[k] || !this.arrearLedger[k].submitted) {
          this.arrearLedger[k] = {
            unitKey: rec.unitKey,
            systemPin: rec.unit.systemPin || undefined,
            propertyNo: rec.unit.propertyNo,
            serialNo: rec.unit.serialNo,
            savedAt: rec.arrearUpdatedAt || Date.now(),
            submitted: true,
            fileName: this.bulkState.fileName,
          };
          ledgerUpdated = true;
        }
      } else if (rec.arrearStatus === 'saved') {
        csvDoneCount++;
        if (!this.arrearLedger[k]) {
          this.arrearLedger[k] = {
            unitKey: rec.unitKey,
            systemPin: rec.unit.systemPin || undefined,
            propertyNo: rec.unit.propertyNo,
            serialNo: rec.unit.serialNo,
            savedAt: rec.arrearUpdatedAt || Date.now(),
            submitted: false,
            fileName: this.bulkState.fileName,
          };
          ledgerUpdated = true;
        } else if (this.arrearLedger[k].submitted) {
          rec.arrearStatus = 'submitted';
          rec.arrearUpdatedAt = this.arrearLedger[k].savedAt;
          ledgerDoneCount++;
        }
      } else if (this.arrearLedger[k]) {
        if (this.arrearLedger[k].submitted) {
          rec.arrearStatus = 'submitted';
          rec.arrearUpdatedAt = this.arrearLedger[k].savedAt;
          ledgerDoneCount++;
        } else if ((rec.arrearStatus || 'pending') === 'pending') {
          rec.arrearStatus = 'saved';
          rec.arrearUpdatedAt = this.arrearLedger[k].savedAt;
          ledgerDoneCount++;
        }
      }
    }

    if (ledgerUpdated) {
      this.saveArrearLedger();
    }

    return {
      csvDoneCount,
      ledgerDoneCount,
      restoredDoneCount: csvDoneCount + ledgerDoneCount,
    };
  }

  private markRecordArrearDone(rec: HiptBulkUnitRecord, reason: string, isSubmitted = false): void {
    const now = Date.now();
    rec.arrearStatus = isSubmitted ? 'submitted' : 'saved';
    rec.arrearError = undefined;
    rec.arrearNotes = reason;
    rec.arrearUpdatedAt = now;
    const key = normalizeUnitKey(rec.unitKey);
    if (key) {
      this.arrearLedger[key] = {
        unitKey: rec.unitKey,
        systemPin: rec.unit.systemPin || undefined,
        propertyNo: rec.unit.propertyNo,
        serialNo: rec.unit.serialNo,
        savedAt: now,
        submitted: isSubmitted,
        fileName: this.bulkState.fileName,
      };
      this.saveArrearLedger();
    }
    this.addLog(
      `${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`}${rec.unit.systemPin ? ` [SysPIN: ${rec.unit.systemPin}]` : ''} marked ${isSubmitted ? 'Submitted' : 'Arrear Done'} (${reason}).`,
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
    } else if (
      !manualLaunch &&
      this.autonomousActive &&
      this.mode === 'bulk' &&
      (isHiptPropertySearchUrl(url) || isHiptArrearSearchUrl(url) || isHiptNewPropertyUrl(url))
    ) {
      this.scheduleAutonomousResume();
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
    const onSearch = isHiptPropertySearchUrl(url);
    const onArrearSearch = isHiptArrearSearchUrl(url);
    const onActivePage = onAddEdit || onSearch || onArrearSearch;

    if (!onActivePage && !this.manualLaunch && this.phase !== 'running' && !this.autonomousActive) {
      if (this.host.isConnected) {
        this.host.style.display = 'none';
      }
      return;
    }

    if (onActivePage) {
      if (url !== this.closedForUrl) {
        if (!this.host.isConnected && document.body) {
          document.body.appendChild(this.host);
        }
        this.host.style.display = 'block';
      }
      if (onAddEdit) {
        this.attachSaveButtonWatcher();
      }

      if (
        this.autonomousActive &&
        this.mode === 'bulk' &&
        !this.activeRunId &&
        (onSearch || onArrearSearch || isHiptNewPropertyUrl(url))
      ) {
        this.scheduleAutonomousResume();
      } else if (isHiptNewPropertyUrl(url) && this.phase !== 'running') {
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
    } else if (isHiptTargetUrl(url) && (this.manualLaunch || this.autonomousActive)) {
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

  private static nodeContains(container: ParentNode | null | undefined, child: Element | null | undefined): boolean {
    if (!container || !child) return false;
    if (typeof (container as any).contains === 'function') {
      return Boolean((container as any).contains(child));
    }
    let cur: any = child;
    while (cur) {
      if (cur === container) return true;
      cur = cur.parent || cur.parentNode || null;
    }
    return false;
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
      readyDelayMs?: number;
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
    const readyDelayMs =
      options?.readyDelayMs ??
      this.config.dropdownReadyDelayMs ??
      DEFAULT_HIPT_STATIC_CONFIG.dropdownReadyDelayMs;
    const isMultiple = Boolean(options?.multiple || el.classList.contains('ng-select-multiple'));
    const targets = isMultiple ? splitPipeValues(trimmed) : [trimmed];
    const ctrlName = (el.getAttribute('formcontrolname') || el.getAttribute('formControlName') || '').toLowerCase();
    const label = options?.label || ctrlName || 'dropdown';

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

    // Safeguard 1A: Wait once dropdown control becomes active/loaded so Angular finishes binding options
    if (readyDelayMs > 0) {
      await this.sleep(readyDelayMs);
      const stillReady = await this.waitForCondition(
        () =>
          !el.classList.contains('ng-select-disabled') &&
          !el.querySelector('.ng-spinner-loader'),
        timeoutMs,
        120,
        options?.runId
      );
      if (!stillReady) {
        throw new Error(`${label} stayed disabled or loading while settling.`);
      }
    }

    const selectedTexts: string[] = [];
    let anyPartial = false;

    for (const target of targets) {
      let pickedText = '';
      for (let attempt = 0; attempt < 2; attempt++) {
        const currentSelected = HiptPropertyRunner.readNgSelectDisplayText(el);
        if (
          !isMultiple &&
          normalizeCollapsedText(currentSelected) === normalizeCollapsedText(target)
        ) {
          pickedText = currentSelected;
          break;
        }
        if (
          isMultiple &&
          splitPipeValues(currentSelected).some(
            (s) => normalizeCollapsedText(s) === normalizeCollapsedText(target)
          )
        ) {
          pickedText = target;
          break;
        }

        if (!el.classList.contains('ng-select-opened')) {
          const opener =
            (el.querySelector('.ng-select-container') as HTMLElement | null) ||
            (el.querySelector('.ng-arrow-wrapper') as HTMLElement | null) ||
            el;
          HiptPropertyRunner.realClick(opener);
          await this.sleep(Math.max(140, Math.min(readyDelayMs || 140, 450)));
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

        // Safeguard 1B: Wait readyDelayMs after list becomes visible, then re-query live option nodes before clicking
        if (matched && readyDelayMs > 0) {
          await this.sleep(readyDelayMs);
          const refreshedOpts = HiptPropertyRunner.getNgSelectOptions(el);
          const freshMatched = HiptPropertyRunner.matchNgOption(refreshedOpts, target);
          if (freshMatched) {
            matched = freshMatched;
          } else if (!matched.el.isConnected) {
            matched = await this.waitForCondition(
              () => HiptPropertyRunner.matchNgOption(HiptPropertyRunner.getNgSelectOptions(el), target),
              Math.min(timeoutMs, 3000),
              120,
              options?.runId
            );
          }
        }

        if (!matched) {
          const rawOpts = HiptPropertyRunner.getNgSelectOptions(el);
          const available = rawOpts
            .map((o) => (o.textContent || '').trim())
            .filter((t) => t && !PLACEHOLDER_REGEX.test(t));

          if (options?.allowEmptySkip && available.length === 0) {
            const blankOpt = rawOpts.find((o) => (o.textContent || '').trim() === '');
            if (blankOpt) {
              await this.triggerBlankNgSelectOption(el, blankOpt);
            }
            HiptPropertyRunner.closeNgSelect(el);
            if (ctrlName) this.skippedControls.add(ctrlName);
            return { selectedText: '', partial: false, skipped: true };
          }
          HiptPropertyRunner.closeNgSelect(el);
          const preview = available.slice(0, 10).join(' | ') || 'none';
          throw new Error(`Option "${target}" not found in ${label}. Available: ${preview}`);
        }

        if (matched.partial) anyPartial = true;
        matched.el.scrollIntoView?.({ block: 'nearest' });
        HiptPropertyRunner.realClick(matched.el);
        await this.sleep(Math.min(Math.max(settleMs, 10), 260));

        // Safeguard 1C: Verify selection immediately took hold in the dropdown
        const readBack = HiptPropertyRunner.readNgSelectDisplayText(el);
        const expectedNorm = normalizeCollapsedText(matched.text);
        const targetNorm = normalizeCollapsedText(target);
        const verified = isMultiple
          ? splitPipeValues(readBack).some((s) => {
              const sn = normalizeCollapsedText(s);
              return sn === expectedNorm || sn === targetNorm;
            })
          : (() => {
              const rn = normalizeCollapsedText(readBack);
              return rn === expectedNorm || rn === targetNorm;
            })();

        if (verified) {
          pickedText = matched.text;
          break;
        }

        if (attempt === 0) {
          this.addLog(
            `${label}: dropdown read-back "${readBack || 'empty'}" != "${matched.text}"; retrying selection...`,
            'warn'
          );
          HiptPropertyRunner.closeNgSelect(el);
          await this.sleep(Math.max(readyDelayMs, 200));
        } else {
          pickedText = matched.text;
        }
      }
      selectedTexts.push(pickedText);
    }

    HiptPropertyRunner.closeNgSelect(el);
    await this.sleep(settleMs);

    // Final single-select post-close confirmation in case blur triggered an Angular list reset
    if (!isMultiple && selectedTexts.length === 1) {
      const afterClose = HiptPropertyRunner.readNgSelectDisplayText(el);
      const targetNorm = normalizeCollapsedText(targets[0]);
      const pickedNorm = normalizeCollapsedText(selectedTexts[0]);
      const afterNorm = normalizeCollapsedText(afterClose);
      if (afterNorm !== pickedNorm && afterNorm !== targetNorm) {
        this.addLog(
          `${label}: value drifted after close ("${afterClose || 'empty'}"); re-selecting "${targets[0]}".`,
          'warn'
        );
        const opener =
          (el.querySelector('.ng-select-container') as HTMLElement | null) ||
          (el.querySelector('.ng-arrow-wrapper') as HTMLElement | null) ||
          el;
        HiptPropertyRunner.realClick(opener);
        await this.sleep(Math.max(readyDelayMs, 150));
        const opt = HiptPropertyRunner.matchNgOption(HiptPropertyRunner.getNgSelectOptions(el), targets[0]);
        if (opt) {
          HiptPropertyRunner.realClick(opt.el);
          await this.sleep(Math.min(Math.max(settleMs, 10), 260));
          selectedTexts[0] = opt.text;
        }
        HiptPropertyRunner.closeNgSelect(el);
        await this.sleep(settleMs);
      }
    }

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

    const isNumberInput =
      !options?.isCnic && String((el as HTMLInputElement).type || '').toLowerCase() === 'number';
    const toWrite = options?.isCnic
      ? formatCnicDashed(strVal)
      : isNumberInput
      ? strVal.replace(/,/g, '').replace(/\s+/g, '')
      : strVal;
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

    // Verify Owner card fields before clicking Add (repair once if needed)
    const ownerMismatches = await this.verifyAndRepairOwnerCard(owner, card, runId);
    if (ownerMismatches.length > 0 && clickAdd) {
      const msg = ownerMismatches
        .map((m) => `${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`)
        .join('; ');
      throw new Error(`Owner verification failed before Add: ${msg}`);
    }

    if (clickAdd) {
      await this.submitSectionAddWithRetry(
        'owner',
        owner.name || owner.cnic || 'Owner',
        card,
        'No owner added yet',
        async () => {
          await this.verifyAndRepairOwnerCard(owner, card, runId, { forceHealInvalid: true });
        },
        runId
      );
    }
  }

  public async addOccupierEntry(
    occupier: HiptOccupierEntry,
    clickAdd: boolean,
    runId?: number,
    fallbackConstructionType?: string
  ): Promise<void> {
    const card = await this.ensurePanelExpanded('occupier', runId);
    const effectiveConstructionType = (
      occupier.constructionType ||
      fallbackConstructionType ||
      this.config.constructionType ||
      ''
    ).trim();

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
        const normArea = normalizePositiveAreaValue(occupier.coverArea);
        if (normArea.coercedFromZero) {
          this.addLog(
            `[Area] Cover Area "${occupier.coverArea}" normalized to "1" (HIPT requires >= 1).`,
            'warn'
          );
        }
        await this.setInputValue(areaEl, normArea.value, { label: 'Cover Area', runId });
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

    if (effectiveConstructionType) {
      const constEl = HiptPropertyRunner.findFormControl('constructionTypeId', card);
      if (constEl) {
        await this.selectNgSelect(constEl, effectiveConstructionType, {
          label: 'Construction Type',
          runId,
        });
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

    // Verify Occupier card fields before clicking Add (repair once if needed)
    const occMismatches = await this.verifyAndRepairOccupierCard(
      occupier,
      card,
      runId,
      effectiveConstructionType
    );
    if (occMismatches.length > 0 && clickAdd) {
      const msg = occMismatches
        .map((m) => `${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`)
        .join('; ');
      throw new Error(`Occupier verification failed before Add: ${msg}`);
    }

    if (clickAdd) {
      await this.submitSectionAddWithRetry(
        'occupier',
        occupier.name || occupier.knownFor || 'Occupier',
        card,
        'No occupier added yet',
        async () => {
          await this.verifyAndRepairOccupierCard(occupier, card, runId, effectiveConstructionType, {
            forceHealInvalid: true,
          });
        },
        runId
      );
    }
  }

  private collectCardValidationErrors(
    card: HTMLElement,
    preToasts: Set<HTMLElement>
  ): { invalidControls: string[]; messages: string[]; toastErrors: string[] } {
    const invalidControls = Array.from(card.querySelectorAll('[formcontrolname].ng-invalid'))
      .filter((el) => HiptPropertyRunner.isVisible(el))
      .map(
        (el) =>
          el.getAttribute('formcontrolname') ||
          el.getAttribute('formControlName') ||
          'unknown'
      );

    const feedbackNodes = Array.from(card.querySelectorAll('.invalid-feedback')) as HTMLElement[];
    const messages = Array.from(
      new Set(
        feedbackNodes
          .filter((el) => HiptPropertyRunner.isVisible(el))
          .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean)
      )
    );

    const toastErrors = this.getToastElements()
      .filter((t) => !preToasts.has(t))
      .filter((t) => t.classList.contains('toast-warning') || t.classList.contains('toast-error'))
      .map((t) => (t.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    return {
      invalidControls: Array.from(new Set(invalidControls)),
      messages,
      toastErrors: Array.from(new Set(toastErrors)),
    };
  }

  private async submitSectionAddWithRetry(
    section: 'owner' | 'occupier',
    entryLabel: string,
    card: HTMLElement,
    emptyPhrase: string,
    repairFn: () => Promise<void>,
    runId?: number
  ): Promise<void> {
    const sectionTitle = section === 'owner' ? 'Owner' : 'Occupier';
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (runId !== undefined) this.checkRunActive(runId);
      const addBtn = this.findSectionAddButton(card);
      if (!addBtn) {
        throw new Error(`${sectionTitle} "Add" button not found.`);
      }

      const preToasts = new Set<HTMLElement>(this.getToastElements());
      const prevCount = this.countFilledTableRows(card, emptyPhrase);
      HiptPropertyRunner.realClick(addBtn);

      const added = await this.waitForCondition(
        () =>
          this.countFilledTableRows(card, emptyPhrase) > prevCount &&
          !this.hasEmptyTablePlaceholder(card, emptyPhrase),
        2500,
        120,
        runId
      );
      if (added) {
        const newCount = this.countFilledTableRows(card, emptyPhrase);
        this.addLog(`${sectionTitle} "${entryLabel}" added to table (rows: ${newCount}).`, 'success');
        await this.sleep(Math.min(this.config.settleMs, 350));
        return;
      }

      const errs = this.collectCardValidationErrors(card, preToasts);
      if (errs.toastErrors.length > 0) {
        const toastMsg = errs.toastErrors.join(' | ');
        this.addLog(`[${sectionTitle} Add Rejected] ${entryLabel}: ${toastMsg}`, 'error');
        throw new Error(`${sectionTitle} "${entryLabel}" rejected by HIPT: ${toastMsg}`);
      }

      const parts: string[] = [];
      if (errs.invalidControls.length > 0) parts.push(`invalid: ${errs.invalidControls.join(', ')}`);
      if (errs.messages.length > 0) parts.push(`errors: ${errs.messages.join(' | ')}`);
      const detail = parts.length > 0 ? parts.join('; ') : 'row was not added to table';

      this.addLog(
        `[${sectionTitle} Add Attempt ${attempt + 1}/${maxAttempts} Failed] ${entryLabel} (${detail})`,
        'warn'
      );

      if (attempt < maxAttempts - 1) {
        await repairFn();
        await this.sleep(Math.max(Math.min(this.config.settleMs, 300), 100));
      } else {
        throw new Error(`${sectionTitle} "${entryLabel}" was NOT added to table after ${maxAttempts} tries: ${detail}`);
      }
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

  public findAddNewPropertyButton(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const isAddLink = (el: Element | null | undefined): el is HTMLElement => {
      if (!el || !HiptPropertyRunner.isVisible(el)) return false;
      return /\badd\s+new\s+property\b/i.test(normalizeCompareText(el.textContent || ''));
    };

    const headerLinks = Array.from(document.querySelectorAll('.page-title-right a, .page-title-right button'));
    const inHeader = headerLinks.find(isAddLink);
    if (inHeader) return inHeader;

    const allLinks = Array.from(document.querySelectorAll('a, button'));
    const byText = allLinks.find(isAddLink);
    if (byText) return byText;

    const fallback = document.querySelector('div:nth-of-type(1) > div > a:nth-of-type(2)');
    return isAddLink(fallback) ? fallback : null;
  }

  private async navigateToNewPropertyFromSearch(runId: number): Promise<void> {
    const addBtn = await this.waitForCondition(
      () => this.findAddNewPropertyButton(),
      this.config.waitTimeoutMs,
      150,
      runId
    );
    if (!addBtn) {
      throw new Error('"+ Add New Property" button was not found on the Property Search page.');
    }
    this.addLog('Clicking "+ Add New Property" to open a blank property form.', 'info');
    HiptPropertyRunner.realClick(addBtn);

    const formReady = await this.waitForCondition(
      () =>
        typeof window !== 'undefined' &&
        isHiptAddEditPropertyUrl(window.location.href) &&
        Boolean(HiptPropertyRunner.findFormControl('divisionId')),
      this.config.waitTimeoutMs,
      150,
      runId
    );
    if (!formReady) {
      throw new Error('Add Property form did not load after clicking "+ Add New Property".');
    }
    await this.sleep(Math.max(Math.min(this.config.settleMs, 400), 10));
  }

  private getToastElements(): HTMLElement[] {
    if (typeof document === 'undefined') return [];
    return Array.from(document.querySelectorAll('.toast, .toast-success, .toast-warning, .toast-error')) as HTMLElement[];
  }

  private isFormResetToBlank(): boolean {
    const serialEl = HiptPropertyRunner.findFormControl('serialNo') as HTMLInputElement | null;
    const propEl = HiptPropertyRunner.findFormControl('propertyNo') as HTMLInputElement | null;
    const ownerCard = HiptPropertyRunner.getSectionCard('owner');
    const occCard = HiptPropertyRunner.getSectionCard('occupier');
    const ownerCount = ownerCard ? this.countFilledTableRows(ownerCard, 'No owner added yet') : 0;
    const occCount = occCard ? this.countFilledTableRows(occCard, 'No occupier added yet') : 0;
    const serialEmpty = !serialEl || String(serialEl.value || '').trim() === '';
    const propEmpty = !propEl || String(propEl.value || '').trim() === '';
    return serialEmpty && propEmpty && ownerCount === 0 && occCount === 0;
  }

  private async clickSaveAndWaitForOutcome(
    saveBtn: HTMLButtonElement,
    runId: number
  ): Promise<{
    ok: boolean;
    reason:
      | 'toast-success'
      | 'navigated-search'
      | 'form-reset'
      | 'duplicate-pin'
      | 'toast-error'
      | 'validation-blocked'
      | 'timeout';
    message: string;
  }> {
    const preToasts = new Set<HTMLElement>(this.getToastElements());
    const serialBefore = String((HiptPropertyRunner.findFormControl('serialNo') as HTMLInputElement | null)?.value || '').trim();
    const propBefore = String((HiptPropertyRunner.findFormControl('propertyNo') as HTMLInputElement | null)?.value || '').trim();
    const hadIdentifyingData = Boolean(serialBefore || propBefore);

    HiptPropertyRunner.realClick(saveBtn);

    const timeoutMs = Math.max(this.config.waitTimeoutMs, 20000);
    const startMs = Date.now();
    let sawSubmitting = false;

    while (Date.now() - startMs < timeoutMs) {
      this.checkRunActive(runId);

      // 1. Check newly appeared ngx-toastr toast notifications
      const freshToasts = this.getToastElements().filter((t) => !preToasts.has(t));
      for (const toast of freshToasts) {
        const text = normalizeCompareText(toast.textContent || '');
        if (toast.classList.contains('toast-success') || /property\s+(added|updated)\s+successfully/i.test(text)) {
          // Wait briefly for resetProperty() / router navigation triggered inside next()
          await this.waitForCondition(
            () =>
              (typeof window !== 'undefined' && isHiptPropertySearchUrl(window.location.href)) ||
              this.isFormResetToBlank(),
            3500,
            100,
            runId
          );
          await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 300));
          return { ok: true, reason: 'toast-success', message: (toast.textContent || 'Property added successfully').trim() };
        }
        if (/pin\s+already\s+exist/i.test(text)) {
          return { ok: false, reason: 'duplicate-pin', message: 'PIN Already Exists (HTTP 409)' };
        }
        if (toast.classList.contains('toast-error') || toast.classList.contains('toast-warning')) {
          return { ok: false, reason: 'toast-error', message: (toast.textContent || 'Save rejected by HIPT server').trim() };
        }
      }

      // 2. Check redirect to Property Search
      if (typeof window !== 'undefined' && isHiptPropertySearchUrl(window.location.href)) {
        return { ok: true, reason: 'navigated-search', message: 'Saved and navigated to Property Search' };
      }

      // 3. Observe Saving... spinner state & post-save resetProperty()
      const btnText = normalizeCompareText(saveBtn.textContent || '');
      const currentlySubmitting = btnText.includes('saving') || Boolean(saveBtn.querySelector('.spinner-border'));
      if (currentlySubmitting) sawSubmitting = true;

      if (hadIdentifyingData && !currentlySubmitting && this.isFormResetToBlank()) {
        await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 300));
        return { ok: true, reason: 'form-reset', message: 'Saved and form reset for next property' };
      }

      // 4. If Save was blocked purely client-side without submitting
      if (Date.now() - startMs > 1500 && !sawSubmitting && this.countMainFormInvalidControls() > 0) {
        return {
          ok: false,
          reason: 'validation-blocked',
          message: 'HIPT Angular validation blocked Save (check required fields).',
        };
      }

      await this.sleep(120);
    }

    return {
      ok: false,
      reason: 'timeout',
      message: 'Timed out waiting for Save confirmation toast or form reset.',
    };
  }

  private countFilledTableRows(card: HTMLElement, emptyPhrase: string): number {
    const rows = Array.from(card.querySelectorAll('table tbody tr')) as HTMLTableRowElement[];
    return rows.filter((tr) => !(tr.textContent || '').toLowerCase().includes(emptyPhrase.toLowerCase())).length;
  }

  private hasEmptyTablePlaceholder(card: HTMLElement, emptyPhrase: string): boolean {
    const phrase = emptyPhrase.toLowerCase();
    const nodes = Array.from(card.querySelectorAll('table tbody tr, table tbody td')) as HTMLElement[];
    return nodes.some(
      (n) => HiptPropertyRunner.isVisible(n) && (n.textContent || '').toLowerCase().includes(phrase)
    );
  }

  private async clearNgSelectSelection(el: HTMLElement): Promise<void> {
    const clearWrapper = el.querySelector('.ng-clear-wrapper') as HTMLElement | null;
    if (clearWrapper) {
      HiptPropertyRunner.realClick(clearWrapper);
    } else {
      const icons = Array.from(el.querySelectorAll('.ng-value .ng-value-icon')) as HTMLElement[];
      for (const icon of icons) {
        HiptPropertyRunner.realClick(icon);
        await this.sleep(60);
      }
    }
    await this.sleep(250);
  }

  private inspectDcRateTableSquares(
    dcCard: ParentNode,
    wantedSquareExpr: string
  ): { rowCount: number; squares: string[]; foreignSquares: string[]; ok: boolean } {
    const wanted = new Set(splitPipeValues(wantedSquareExpr).map((s) => normalizeCollapsedText(s)).filter(Boolean));
    const rows = Array.from(dcCard.querySelectorAll('table tbody tr')) as HTMLElement[];
    const dataRows = rows.filter((tr) => {
      const txt = normalizeCompareText(tr.textContent || '');
      return txt !== '' && !/^no\s+.*found/i.test(txt);
    });

    const squares: string[] = [];
    const foreignSquares: string[] = [];
    for (const tr of dataRows) {
      const firstCell = tr.querySelector('td') as HTMLElement | null;
      const rawSq = firstCell
        ? (firstCell.textContent || '').trim()
        : (tr.textContent || '').split('|')[0].trim();
      if (rawSq) squares.push(rawSq);
      if (wanted.size > 0 && !wanted.has(normalizeCollapsedText(rawSq))) {
        foreignSquares.push(rawSq || 'empty');
      }
    }

    return {
      rowCount: dataRows.length,
      squares: Array.from(new Set(squares)),
      foreignSquares: Array.from(new Set(foreignSquares)),
      ok: dataRows.length > 0 && foreignSquares.length === 0,
    };
  }

  private async ensureDcRateSquareFiltered(
    dcCard: ParentNode,
    squareEl: HTMLElement,
    wantedSquareExpr: string,
    runId?: number
  ): Promise<void> {
    if (!String(wantedSquareExpr || '').trim()) return;
    const maxPasses = 3;

    for (let pass = 0; pass < maxPasses; pass++) {
      await this.waitForCondition(
        () => this.inspectDcRateTableSquares(dcCard, wantedSquareExpr).ok,
        3000,
        120,
        runId
      );
      // Settle briefly so any delayed Mauza XHR overwrite is caught immediately
      await this.sleep(Math.max(Math.min(this.config.dropdownReadyDelayMs, 500), 20));

      const info = this.inspectDcRateTableSquares(dcCard, wantedSquareExpr);
      if (info.ok) {
        this.addLog(
          `[DC Rate] Verified ${info.rowCount} rate row(s) strictly for Square ${wantedSquareExpr}.`,
          'success'
        );
        return;
      }

      if (pass < maxPasses - 1) {
        this.addLog(
          `[DC Rate] Detected unfiltered/extra squares (${info.squares.join(', ') || 'none'}); clearing and re-selecting Square "${wantedSquareExpr}"...`,
          'warn'
        );
        await this.clearNgSelectSelection(squareEl);
        await this.sleep(Math.max(Math.min(this.config.settleMs, 350), 20));
        await this.selectNgSelect(squareEl, wantedSquareExpr, {
          label: 'Square No',
          multiple: true,
          allowEmptySkip: true,
          runId,
        });
      }
    }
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
        const normLand = normalizePositiveAreaValue(values.totalLandArea);
        if (normLand.coercedFromZero) {
          this.addLog(
            `[Area] Total Land Area "${values.totalLandArea}" normalized to "1" (HIPT requires >= 1).`,
            'warn'
          );
        }
        await this.setInputValue(areaEl, normLand.value, { label: 'Total Land Area', runId });
      }
    }

    if (values.propertyAddress) {
      const addrEl = HiptPropertyRunner.findFormControl('propertyAddress') as HTMLInputElement | null;
      if (addrEl) {
        await this.setInputValue(addrEl, values.propertyAddress, { label: 'Property Address', runId });
      }
    }

    if (values.constructionType) {
      const occCard = HiptPropertyRunner.getSectionCard('occupier');
      const constEl = HiptPropertyRunner.findFormControl('constructionTypeId');
      // Only fill Construction Type here if it lives in the legacy top Property form (not inside Occupier card)
      if (constEl && !HiptPropertyRunner.nodeContains(occCard, constEl)) {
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
      if (runId !== undefined) this.checkRunActive(runId);
      if (!val) continue;
      const el = await this.waitForControl(ctrlName, dcCard, label, runId);
      await this.selectNgSelect(el, val, { label, runId });
      await this.sleep(this.config.gapMs);
      if (ctrlName === 'dcRatePropertyAreaLocation') {
        // Let slow Mauza getDcRateValueForProperty response settle before picking Square No
        await this.sleep(Math.max(Math.min(this.config.dropdownReadyDelayMs, 500), 20));
      }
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
      ['dcRateSquareNo', dc.dcRateSquareNo, 'Square No', true],
      ['dcRateKillaNo', dc.dcRateKillaNo, 'Killa No', true],
      ['dcRateKhasraNo', dc.dcRateKhasraNo, 'Khasra No', true],
    ];

    let squareApplied = false;
    for (const [ctrlName, val, label, allowEmptySkip] of dynFields) {
      if (runId !== undefined) this.checkRunActive(runId);
      if (!val) continue;
      const el = HiptPropertyRunner.findFormControl(ctrlName, dcCard);
      if (!el) continue;
      const res = await this.selectNgSelect(el, val, {
        label,
        multiple: true,
        allowEmptySkip,
        runId,
      });
      if (res.skipped) {
        this.addLog(`[DC Rate] ${label} has no options for this Mauza; skipped.`, 'info');
        continue;
      }
      if (ctrlName === 'dcRateSquareNo') {
        squareApplied = true;
        await this.ensureDcRateSquareFiltered(dcCard, el, val, runId);
      }
      await this.sleep(this.config.gapMs);
    }

    if (dc.dcRateMauza && !dc.dcRateSquareNo) {
      await this.waitForCondition(
        () => Boolean(HiptPropertyRunner.findFormControl('dcRateSquareNo', dcCard)),
        2000,
        120,
        runId
      );
      const sqEl = HiptPropertyRunner.findFormControl('dcRateSquareNo', dcCard);
      if (sqEl) {
        await this.selectBlankOptionIfOnlyBlank(sqEl, 'Square No', runId);
      }
    }

    if (dc.dcRateMauza && !squareApplied && dcCard.querySelector('table')) {
      await this.waitForCondition(
        () => this.inspectDcRateTableSquares(dcCard, '').rowCount > 0,
        Math.min(this.config.waitTimeoutMs, 6000),
        120,
        runId
      );
      const loadedInfo = this.inspectDcRateTableSquares(dcCard, '');
      if (loadedInfo.rowCount > 0) {
        this.addLog(
          `[DC Rate] Verified ${loadedInfo.rowCount} rate row(s) loaded for Mauza (no square filter required).`,
          'info'
        );
      }
    }

    const cardEl = HiptPropertyRunner.getSectionCard('dcRate');
    return cardEl ? cardEl.querySelectorAll('table tbody tr').length : 0;
  }

  public async fillStaticOnly(runId?: number): Promise<void> {
    const id = runId ?? this.beginRun();
    this.skippedControls.clear();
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
            constructionType: this.config.constructionType,
            occupancyStatus: this.config.occupancyStatus,
          },
          false,
          id,
          this.config.constructionType
        );
      }

      const dcRows = await this.fillDcRateSection(this.config, id);

      const staticUnit: HiptPropertyUnit = {
        division: this.config.division,
        district: this.config.district,
        tehsil: this.config.tehsil,
        circle: this.config.circle,
        serialNo: '',
        highway: this.config.highway,
        propertyNo: '',
        propertyType: this.config.propertyType,
        totalLandAreaUnit: this.config.totalLandAreaUnit,
        totalLandArea: '',
        propertyAddress: '',
        constructionType: this.config.constructionType,
        owners: this.config.singleIncludeOwnerOccupier
          ? [
              {
                isOrganization: this.config.ownerIsOrg,
                name: '',
                ownerType: this.config.ownerType,
                gender: this.config.ownerGender,
              },
            ]
          : [],
        occupiers: this.config.singleIncludeOwnerOccupier
          ? [
              {
                portionPrefix: this.config.portionPrefix,
                portionNo: this.config.portionNo,
                name: '',
                coverAreaUnit: this.config.coverAreaUnit,
                classification: this.config.classification,
                buildingType: this.config.buildingType,
                constructionType: this.config.constructionType,
                occupancyStatus: this.config.occupancyStatus,
              },
            ]
          : [],
        dcRateTehsil: this.config.dcRateTehsil,
        dcRateTown: this.config.dcRateTown,
        dcRateCircle: this.config.dcRateCircle,
        dcRateMauza: this.config.dcRateMauza,
        dcRateSquareNo: this.config.dcRateSquareNo,
        dcRateKillaNo: this.config.dcRateKillaNo,
        dcRateKhasraNo: this.config.dcRateKhasraNo,
      };

      await this.sleep(Math.max(Math.min(this.config.settleMs, 500), 10));
      let audit = this.verifyFilledUnit(staticUnit, { checkTables: false });
      if (!audit.passed) {
        this.addLog(
          `[Verify] Found ${audit.mismatches.length} mismatch(es) after static fill; repairing...`,
          'warn'
        );
        await this.repairMismatchedFields(staticUnit, audit.mismatches, id);
        await this.sleep(Math.max(Math.min(this.config.settleMs, 500), 10));
        audit = this.verifyFilledUnit(staticUnit, { checkTables: false });
      }
      if (!audit.passed) {
        const summary = audit.mismatches
          .map((m) => `${m.section} -> ${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`)
          .join('; ');
        this.endRun('error', `Verification failed (${audit.mismatches.length} mismatch(es)): ${summary}`, 'error');
        return;
      }

      this.addLog(`[Verify PASS] ${audit.passedCount}/${audit.totalChecked} static fields verified.`, 'success');
      this.endRun(
        'done',
        `Static defaults filled & verified (${audit.passedCount}/${audit.totalChecked} checks, ${dcRows} DC row${dcRows === 1 ? '' : 's'}). Enter property-specific fields and press Save.`,
        'ok'
      );
    } catch (err: any) {
      this.handleRunError(id, err);
    }
  }

  public async fillBulkUnit(
    record: HiptBulkUnitRecord,
    runId?: number,
    options?: { forceAutoSave?: boolean; keepRunOpen?: boolean; blockAutoSave?: boolean }
  ): Promise<'saved' | 'filled' | 'error' | 'stopped'> {
    const id = runId ?? this.beginRun();
    this.skippedControls.clear();
    const shouldAutoSave = options?.blockAutoSave
      ? false
      : Boolean(options?.forceAutoSave ?? this.config.autoSaveInBulk);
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
        await this.addOccupierEntry(u.occupiers[i], this.config.clickAddOccupier, id, u.constructionType);
      }

      const dcRows = await this.fillDcRateSection(u, id);

      // Safeguard 2: Full mathematical post-fill cross-check before Save
      this.setStatus(`Cross-checking ${unitLabel} against row data...`, 'neutral');
      await this.sleep(Math.max(Math.min(this.config.settleMs, 600), 10));

      let audit = this.verifyFilledUnit(u);
      if (!audit.passed) {
        const initialList = audit.mismatches
          .map((m) => `${m.field} ("${m.actual || 'empty'}" != "${m.expected}")`)
          .join(', ');
        this.addLog(`[Verify] ${unitLabel} had ${audit.mismatches.length} mismatch(es): ${initialList}. Repairing...`, 'warn');
        await this.repairMismatchedFields(u, audit.mismatches, id);
        await this.sleep(Math.max(Math.min(this.config.settleMs, 600), 10));
        audit = this.verifyFilledUnit(u);
      }

      if (!audit.passed) {
        const mismatchSummary = audit.mismatches
          .map((m) => `${m.section} -> ${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`)
          .join('; ');
        for (const m of audit.mismatches) {
          this.addLog(
            `[Verify FAIL] ${m.section} -> ${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`,
            'error'
          );
        }
        record.status = 'error';
        record.error = mismatchSummary;
        record.updatedAt = Date.now();
        this.saveBulkState();
        this.renderBulkQueue();
        if (!options?.keepRunOpen) {
          this.setAutonomousActive(false);
          this.setOpen(true);
          this.endRun(
            'error',
            `${unitLabel} verification failed (${audit.mismatches.length} mismatch${audit.mismatches.length === 1 ? '' : 'es'}) — Save blocked: ${mismatchSummary}`,
            'error'
          );
        } else {
          this.addLog(`[Error] ${unitLabel}: ${mismatchSummary}`, 'error');
        }
        return 'error';
      }

      this.addLog(
        `[Verify PASS] ${unitLabel}: ${audit.passedCount}/${audit.totalChecked} fields mathematically matched.`,
        'success'
      );
      record.notes = `${u.owners.length}O, ${u.occupiers.length}Occ, ${dcRows} DC, Verified ${audit.passedCount}/${audit.totalChecked}`;
      record.error = '';
      record.updatedAt = Date.now();

      if (shouldAutoSave) {
        const invalidCount = this.countMainFormInvalidControls();
        if (invalidCount > 0) {
          record.status = 'error';
          record.error = `${invalidCount} required field(s) invalid before Save.`;
          record.updatedAt = Date.now();
          this.saveBulkState();
          this.renderBulkQueue();
          if (!options?.keepRunOpen) {
            this.setAutonomousActive(false);
            this.endRun(
              'error',
              `${unitLabel} verified (${audit.passedCount}/${audit.totalChecked}), but ${invalidCount} required field(s) look incomplete. Auto-Save paused.`,
              'error'
            );
          } else {
            this.addLog(`[Error] ${unitLabel}: ${record.error}`, 'error');
          }
          return 'error';
        }
        const saveBtn = this.findGlobalSaveButton();
        if (!saveBtn) {
          record.status = 'error';
          record.error = 'Global Save button not found.';
          record.updatedAt = Date.now();
          this.saveBulkState();
          this.renderBulkQueue();
          if (!options?.keepRunOpen) {
            this.setAutonomousActive(false);
            this.endRun('error', `${unitLabel}: Global Save button not found.`, 'error');
          } else {
            this.addLog(`[Error] ${unitLabel}: Global Save button not found.`, 'error');
          }
          return 'error';
        }

        this.setStatus(`Saving ${unitLabel} and waiting for HIPT confirmation...`, 'neutral');
        const outcome = await this.clickSaveAndWaitForOutcome(saveBtn, id);
        if (!outcome.ok) {
          record.status = 'error';
          record.error = outcome.message;
          record.updatedAt = Date.now();
          this.saveBulkState();
          this.renderBulkQueue();
          if (!options?.keepRunOpen) {
            this.setAutonomousActive(false);
            this.setOpen(true);
            this.endRun('error', `${unitLabel} Save failed: ${outcome.message}`, 'error');
          } else {
            this.addLog(`[Error] ${unitLabel} Save failed: ${outcome.message}`, 'error');
          }
          return 'error';
        }

        this.markRecordDone(record, outcome.message);
        this.advanceToNextPending();
        this.saveBulkState();
        this.renderBulkQueue();
        if (!options?.keepRunOpen) {
          this.endRun(
            'done',
            `${unitLabel} verified (${audit.passedCount}/${audit.totalChecked}) & saved (${outcome.message}).`,
            'ok'
          );
        }
        return 'saved';
      }

      record.status = 'filled';
      this.saveBulkState();
      this.renderBulkQueue();
      if (!options?.keepRunOpen) {
        this.endRun(
          'done',
          `${unitLabel} filled & verified (${audit.passedCount}/${audit.totalChecked} matched). Safe to Save!`,
          'ok'
        );
      }
      return 'filled';
    } catch (err: any) {
      if (err instanceof HiptAbortedError || this.activeRunId !== id) {
        return 'stopped';
      }
      record.status = 'error';
      record.error = err?.message || String(err);
      record.updatedAt = Date.now();
      this.saveBulkState();
      this.renderBulkQueue();
      if (!options?.keepRunOpen) {
        this.setAutonomousActive(false);
        this.handleRunError(id, err);
      } else {
        this.addLog(`[Error] ${record.unitKey || `Row #${record.rowNumbers.join(',')}`}: ${record.error}`, 'error');
      }
      return 'error';
    }
  }

  // =========================================================================
  // MATHEMATICAL FIELD VERIFICATION & AUTO-REPAIR
  // =========================================================================

  public static valuesMatchMathematically(
    expected: string,
    actual: string,
    kind: HiptFieldAuditItem['kind']
  ): boolean {
    const expStr = String(expected ?? '').trim();
    const actStr = String(actual ?? '').trim();
    if (!expStr) return true;
    if (!actStr) return false;

    if (kind === 'number') {
      const n1 = Number(expStr.replace(/,/g, ''));
      const n2 = Number(actStr.replace(/,/g, ''));
      if (Number.isFinite(n1) && Number.isFinite(n2)) {
        return Math.abs(n1 - n2) < 1e-6;
      }
      return normalizeCompareText(expStr) === normalizeCompareText(actStr);
    }

    if (kind === 'cnic') {
      const d1 = normalizeCnicDigits(expStr);
      const d2 = normalizeCnicDigits(actStr);
      if (d1) return d1 === d2;
      return normalizeCompareText(expStr) === normalizeCompareText(actStr);
    }

    if (kind === 'dropdown') {
      if (expStr.includes('|')) {
        const expParts = splitPipeValues(expStr).filter(Boolean);
        const actParts = splitPipeValues(actStr).map((p) => normalizeCollapsedText(p));
        return expParts.every((p) => actParts.includes(normalizeCollapsedText(p)));
      }
      return normalizeCollapsedText(expStr) === normalizeCollapsedText(actStr);
    }

    return normalizeCompareText(expStr) === normalizeCompareText(actStr);
  }

  private readControlValue(
    controlName: string,
    kind: HiptFieldAuditItem['kind'],
    scope: ParentNode = document
  ): string {
    const el = HiptPropertyRunner.findFormControl(controlName, scope);
    if (!el) return '';
    if (kind === 'dropdown') {
      return HiptPropertyRunner.readNgSelectDisplayText(el);
    }
    return String((el as HTMLInputElement | HTMLTextAreaElement).value ?? '').trim();
  }

  private collectCardChecks(
    section: HiptFieldAuditItem['section'],
    specs: Array<{ controlName: string; field: string; expected: string; kind: HiptFieldAuditItem['kind'] }>,
    scope: ParentNode
  ): HiptFieldAuditItem[] {
    const out: HiptFieldAuditItem[] = [];
    for (const s of specs) {
      if (!String(s.expected || '').trim()) continue;
      if (this.skippedControls.has(s.controlName.toLowerCase())) continue;
      const actual = this.readControlValue(s.controlName, s.kind, scope);
      out.push({
        section,
        field: s.field,
        controlName: s.controlName,
        expected: String(s.expected).trim(),
        actual,
        matched: HiptPropertyRunner.valuesMatchMathematically(s.expected, actual, s.kind),
        kind: s.kind,
      });
    }
    return out;
  }

  private buildOwnerCardSpecs(owner: HiptOwnerEntry): Array<{
    controlName: string;
    field: string;
    expected: string;
    kind: HiptFieldAuditItem['kind'];
  }> {
    const isOrg = Boolean(owner.isOrganization);
    const [h1, h2] = !isOrg && owner.share ? parseShareFraction(owner.share) : ['', ''];
    return [
      { controlName: 'ownerName', field: isOrg ? 'Organization Name' : 'Owner Name', expected: owner.name || '', kind: 'input' },
      { controlName: 'fatherHusbandName', field: 'Owner Father/Husband', expected: !isOrg ? owner.fatherHusbandName || '' : '', kind: 'input' },
      { controlName: 'cnic', field: isOrg ? 'NTN Number' : 'Owner CNIC', expected: owner.cnic || '', kind: isOrg ? 'input' : 'cnic' },
      { controlName: 'ownerTypeId', field: 'Owner Type', expected: owner.ownerType || '', kind: 'dropdown' },
      { controlName: 'email', field: 'Owner Email', expected: owner.email || '', kind: 'input' },
      { controlName: 'cellNo', field: 'Owner Phone', expected: owner.phone || '', kind: 'input' },
      { controlName: 'gender', field: 'Gender', expected: !isOrg ? owner.gender || '' : '', kind: 'dropdown' },
      { controlName: 'holding1', field: 'Share Numerator', expected: h1, kind: 'number' },
      { controlName: 'holding2', field: 'Share Denominator', expected: h2, kind: 'number' },
    ];
  }

  private buildOccupierCardSpecs(
    occ: HiptOccupierEntry,
    fallbackConstructionType = ''
  ): Array<{
    controlName: string;
    field: string;
    expected: string;
    kind: HiptFieldAuditItem['kind'];
  }> {
    const constructionExpected = (
      occ.constructionType ||
      fallbackConstructionType ||
      this.config.constructionType ||
      ''
    ).trim();
    return [
      { controlName: 'portionPrefix', field: 'Portion Prefix', expected: occ.portionPrefix || '', kind: 'dropdown' },
      { controlName: 'portionId', field: 'Portion No', expected: occ.portionNo || '', kind: 'dropdown' },
      { controlName: 'occupierName', field: 'Occupier Name', expected: occ.name || '', kind: 'input' },
      { controlName: 'fatherHusbandName', field: 'Occupier Father/Husband', expected: occ.fatherHusbandName || '', kind: 'input' },
      { controlName: 'cnic', field: 'Occupier CNIC', expected: occ.cnic || '', kind: 'cnic' },
      { controlName: 'coverAreaUnit', field: 'Cover Area Unit', expected: occ.coverAreaUnit || '', kind: 'dropdown' },
      {
        controlName: 'coveredAreaInSqFt',
        field: 'Cover Area',
        expected: normalizePositiveAreaValue(occ.coverArea || '').value,
        kind: 'number',
      },
      { controlName: 'classificationOfPropertyId', field: 'Classification Of Property', expected: occ.classification || '', kind: 'dropdown' },
      { controlName: 'buildingTypeId', field: 'Type Of Building', expected: occ.buildingType || '', kind: 'dropdown' },
      { controlName: 'knownFor', field: 'Known For', expected: occ.knownFor || '', kind: 'input' },
      { controlName: 'constructionTypeId', field: 'Construction Type', expected: constructionExpected, kind: 'dropdown' },
      { controlName: 'selfRented', field: 'Occupancy Status', expected: occ.occupancyStatus || '', kind: 'dropdown' },
      { controlName: 'cellNo', field: 'Occupier Phone', expected: occ.phone || '', kind: 'input' },
    ];
  }

  private async verifyAndRepairOwnerCard(
    owner: HiptOwnerEntry,
    card: HTMLElement,
    runId?: number,
    options?: { forceHealInvalid?: boolean }
  ): Promise<HiptFieldAuditItem[]> {
    const specs = this.buildOwnerCardSpecs(owner);
    let items = this.collectCardChecks('Owners', specs, card);
    const itemsToRepair = items.filter((i) => {
      if (!i.matched) return true;
      if (options?.forceHealInvalid && i.controlName) {
        const el = HiptPropertyRunner.findFormControl(i.controlName, card);
        return Boolean(el && el.classList.contains('ng-invalid') && HiptPropertyRunner.isVisible(el));
      }
      return false;
    });
    if (itemsToRepair.length === 0) return [];

    for (const m of itemsToRepair) {
      if (!m.controlName) continue;
      const el = HiptPropertyRunner.findFormControl(m.controlName, card);
      if (!el) continue;
      if (m.kind === 'dropdown') {
        const wanted = m.expected || (m.controlName === 'ownerTypeId' && options?.forceHealInvalid ? 'Regular' : '');
        if (!wanted) continue;
        try {
          await this.selectNgSelect(el, wanted, { label: m.field, runId });
        } catch (err) {
          if (m.controlName === 'ownerTypeId' && wanted !== 'Regular') {
            this.addLog(`[Auto-Heal] Owner Type "${wanted}" unavailable; falling back to "Regular".`, 'warn');
            await this.selectNgSelect(el, 'Regular', { label: m.field, runId });
          } else {
            throw err;
          }
        }
      } else {
        await this.setInputValue(el as HTMLInputElement, m.expected, {
          isCnic: m.kind === 'cnic',
          label: m.field,
          runId,
        });
      }
    }
    items = this.collectCardChecks('Owners', specs, card);
    return items.filter((i) => !i.matched);
  }

  private async verifyAndRepairOccupierCard(
    occ: HiptOccupierEntry,
    card: HTMLElement,
    runId?: number,
    fallbackConstructionType?: string,
    options?: { forceHealInvalid?: boolean }
  ): Promise<HiptFieldAuditItem[]> {
    // Auto-coerce blank/0/comma-formatted Cover Area directly on DOM input
    const areaEl = HiptPropertyRunner.findFormControl('coveredAreaInSqFt', card) as HTMLInputElement | null;
    if (areaEl) {
      const rawDomArea = String(areaEl.value ?? '').trim();
      const numDomArea = Number(rawDomArea.replace(/,/g, ''));
      const expectedArea = normalizePositiveAreaValue(occ.coverArea || '').value;
      if (
        (rawDomArea !== '' && Number.isFinite(numDomArea) && numDomArea <= 0) ||
        (rawDomArea === '' && expectedArea !== '') ||
        (options?.forceHealInvalid && rawDomArea === '' && areaEl.classList.contains('ng-invalid'))
      ) {
        const healVal = expectedArea || '1';
        this.addLog(`[Auto-Heal] Cover Area "${rawDomArea || 'empty'}" set to "${healVal}".`, 'warn');
        await this.setInputValue(areaEl, healVal, { label: 'Cover Area', runId });
      }
    }

    const specs = this.buildOccupierCardSpecs(occ, fallbackConstructionType);
    let items = this.collectCardChecks('Occupiers', specs, card);
    const itemsToRepair = items.filter((i) => {
      if (!i.matched) return true;
      if (options?.forceHealInvalid && i.controlName) {
        const el = HiptPropertyRunner.findFormControl(i.controlName, card);
        return Boolean(el && el.classList.contains('ng-invalid') && HiptPropertyRunner.isVisible(el));
      }
      return false;
    });
    if (itemsToRepair.length === 0) return [];

    const fallbacks: Record<string, string> = {
      coveredAreaInSqFt: normalizePositiveAreaValue(occ.coverArea || '').value || '1',
      constructionTypeId: fallbackConstructionType || this.config.constructionType || 'RCC',
      coverAreaUnit: occ.coverAreaUnit || this.config.coverAreaUnit || 'Sq.ft',
      portionPrefix: occ.portionPrefix || 'GF',
      portionId: occ.portionNo || 'GF',
      classificationOfPropertyId: occ.classification || 'Commercial',
      selfRented: occ.occupancyStatus || 'Self',
      occupierName: occ.name || 'Self',
    };

    for (const m of itemsToRepair) {
      if (!m.controlName) continue;
      const el = HiptPropertyRunner.findFormControl(m.controlName, card);
      if (!el) continue;
      const targetVal = m.expected || (options?.forceHealInvalid ? fallbacks[m.controlName] || '' : '');
      if (!targetVal && m.expected === '') continue;
      if (m.kind === 'dropdown') {
        await this.selectNgSelect(el, targetVal, { label: m.field, runId });
      } else {
        await this.setInputValue(el as HTMLInputElement, targetVal, {
          isCnic: m.kind === 'cnic',
          label: m.field,
          runId,
        });
      }
    }
    items = this.collectCardChecks('Occupiers', specs, card);
    return items.filter((i) => !i.matched);
  }

  public verifyFilledUnit(
    unit: HiptPropertyUnit,
    options?: { checkTables?: boolean }
  ): HiptUnitAuditReport {
    if (typeof document === 'undefined') {
      return { passed: true, totalChecked: 0, passedCount: 0, mismatches: [], items: [] };
    }

    const items: HiptFieldAuditItem[] = [];

    items.push(
      ...this.collectCardChecks(
        'Location',
        [
          { controlName: 'divisionId', field: 'Division', expected: unit.division, kind: 'dropdown' },
          { controlName: 'districtId', field: 'District', expected: unit.district, kind: 'dropdown' },
          { controlName: 'tehsilId', field: 'Tehsil', expected: unit.tehsil, kind: 'dropdown' },
          { controlName: 'circleId', field: 'Circle', expected: unit.circle, kind: 'dropdown' },
          { controlName: 'serialNo', field: 'Serial No', expected: unit.serialNo, kind: 'number' },
          { controlName: 'highwayId', field: 'Highway / Landmark', expected: unit.highway, kind: 'dropdown' },
        ],
        document
      )
    );

    const occCard = HiptPropertyRunner.getSectionCard('occupier');
    const propConstEl = HiptPropertyRunner.findFormControl('constructionTypeId', document);
    const hasLegacyTopConstruction = Boolean(propConstEl && !HiptPropertyRunner.nodeContains(occCard, propConstEl));

    items.push(
      ...this.collectCardChecks(
        'Property',
        [
          { controlName: 'propertyNo', field: 'Property Number', expected: unit.propertyNo, kind: 'number' },
          { controlName: 'propertyTypeId', field: 'Property Type', expected: unit.propertyType, kind: 'dropdown' },
          { controlName: 'totalLandAreaUnit', field: 'Land Area Unit', expected: unit.totalLandAreaUnit, kind: 'dropdown' },
          {
            controlName: 'totalLandArea',
            field: 'Total Land Area',
            expected: normalizePositiveAreaValue(unit.totalLandArea).value,
            kind: 'number',
          },
          { controlName: 'propertyAddress', field: 'Property Address', expected: unit.propertyAddress, kind: 'input' },
          ...(hasLegacyTopConstruction
            ? [{ controlName: 'constructionTypeId', field: 'Construction Type', expected: unit.constructionType, kind: 'dropdown' as const }]
            : []),
        ],
        document
      )
    );

    // Owners verification
    const checkOwnerTable = Boolean(options?.checkTables ?? this.config.clickAddOwner);
    const ownerCard = HiptPropertyRunner.getSectionCard('owner');
    if (unit.owners.length > 0) {
      if (checkOwnerTable && ownerCard) {
        const filledCount = this.countFilledTableRows(ownerCard, 'No owner added yet');
        const hasPlaceholder = this.hasEmptyTablePlaceholder(ownerCard, 'No owner added yet');
        items.push({
          section: 'Owners',
          field: 'Owner Table Placeholder',
          expected: 'Absent ("No owner added yet.")',
          actual: hasPlaceholder ? 'No owner added yet.' : 'Cleared',
          matched: !hasPlaceholder,
          kind: 'table',
        });
        items.push({
          section: 'Owners',
          field: 'Owner Table Rows',
          expected: `>= ${unit.owners.length}`,
          actual: String(filledCount),
          matched: filledCount >= unit.owners.length,
          kind: 'table',
        });
        const rowTexts = Array.from(ownerCard.querySelectorAll('table tbody tr'))
          .map((tr) => normalizeCompareText(tr.textContent || ''))
          .filter((t) => t && !t.includes('no owner added yet'));
        for (const own of unit.owners) {
          if (!own.name) continue;
          const target = normalizeCompareText(own.name);
          const found = rowTexts.some((rt) => rt.includes(target));
          items.push({
            section: 'Owners',
            field: `Owner Row (${own.name})`,
            expected: own.name,
            actual: found ? own.name : rowTexts.join(' | '),
            matched: found,
            kind: 'table',
          });
        }
      } else if (ownerCard) {
        items.push(
          ...this.collectCardChecks(
            'Owners',
            this.buildOwnerCardSpecs(unit.owners[unit.owners.length - 1]),
            ownerCard
          )
        );
      }
    }

    // Occupiers verification
    const checkOccTable = Boolean(options?.checkTables ?? this.config.clickAddOccupier);
    if (unit.occupiers.length > 0) {
      if (checkOccTable && occCard) {
        const filledCount = this.countFilledTableRows(occCard, 'No occupier added yet');
        const hasPlaceholder = this.hasEmptyTablePlaceholder(occCard, 'No occupier added yet');
        items.push({
          section: 'Occupiers',
          field: 'Occupier Table Placeholder',
          expected: 'Absent ("No occupier added yet.")',
          actual: hasPlaceholder ? 'No occupier added yet.' : 'Cleared',
          matched: !hasPlaceholder,
          kind: 'table',
        });
        items.push({
          section: 'Occupiers',
          field: 'Occupier Table Rows',
          expected: `>= ${unit.occupiers.length}`,
          actual: String(filledCount),
          matched: filledCount >= unit.occupiers.length,
          kind: 'table',
        });
        const rowTexts = Array.from(occCard.querySelectorAll('table tbody tr'))
          .map((tr) => normalizeCompareText(tr.textContent || ''))
          .filter((t) => t && !t.includes('no occupier added yet'));
        for (const occ of unit.occupiers) {
          if (!occ.name) continue;
          const target = normalizeCompareText(occ.name);
          const found = rowTexts.some((rt) => rt.includes(target));
          items.push({
            section: 'Occupiers',
            field: `Occupier Row (${occ.name})`,
            expected: occ.name,
            actual: found ? occ.name : rowTexts.join(' | '),
            matched: found,
            kind: 'table',
          });
        }
      } else if (occCard) {
        items.push(
          ...this.collectCardChecks(
            'Occupiers',
            this.buildOccupierCardSpecs(unit.occupiers[unit.occupiers.length - 1], unit.constructionType),
            occCard
          )
        );
      }
    }

    const dcCard = HiptPropertyRunner.getSectionCard('dcRate') || document;
    items.push(
      ...this.collectCardChecks(
        'DC Rate',
        [
          { controlName: 'dcRateTehsil', field: 'DC Tehsil', expected: unit.dcRateTehsil, kind: 'dropdown' },
          { controlName: 'dcRateTown', field: 'DC Town', expected: unit.dcRateTown, kind: 'dropdown' },
          { controlName: 'dcRateCircle', field: 'DC Revenue Circle', expected: unit.dcRateCircle, kind: 'dropdown' },
          { controlName: 'dcRatePropertyAreaLocation', field: 'DC Mauza', expected: unit.dcRateMauza, kind: 'dropdown' },
          { controlName: 'dcRateSquareNo', field: 'Square No', expected: unit.dcRateSquareNo, kind: 'dropdown' },
          { controlName: 'dcRateKillaNo', field: 'Killa No', expected: unit.dcRateKillaNo, kind: 'dropdown' },
          { controlName: 'dcRateKhasraNo', field: 'Khasra No', expected: unit.dcRateKhasraNo, kind: 'dropdown' },
        ],
        dcCard
      )
    );

    if (String(unit.dcRateSquareNo || '').trim() && !this.skippedControls.has('dcratesquareno')) {
      const sqInfo = this.inspectDcRateTableSquares(dcCard, unit.dcRateSquareNo);
      items.push({
        section: 'DC Rate',
        field: 'DC Rate Table (Square Filter)',
        controlName: 'dcRateSquareNo',
        expected: `Square ${unit.dcRateSquareNo} only`,
        actual: sqInfo.rowCount > 0 ? sqInfo.squares.join(', ') : 'empty',
        matched: sqInfo.ok,
        kind: 'table',
      });
    }

    const mismatches = items.filter((i) => !i.matched);
    return {
      passed: mismatches.length === 0,
      totalChecked: items.length,
      passedCount: items.length - mismatches.length,
      mismatches,
      items,
    };
  }

  private async repairMismatchedFields(
    unit: HiptPropertyUnit,
    mismatches: HiptFieldAuditItem[],
    runId: number
  ): Promise<void> {
    const badNames = new Set(mismatches.map((m) => (m.controlName || '').toLowerCase()).filter(Boolean));
    const hasLocationOrPropMismatch = mismatches.some(
      (m) => m.section === 'Location' || m.section === 'Property'
    );
    const cascadeLoc = ['divisionid', 'districtid', 'tehsilid', 'circleid', 'highwayid'];
    const cascadeLocTriggered = cascadeLoc.some((k) => badNames.has(k));

    if (hasLocationOrPropMismatch) {
      if (cascadeLocTriggered) {
        await this.fillLocationAndPropertySection(
          {
            division: unit.division,
            district: unit.district,
            tehsil: unit.tehsil,
            circle: unit.circle,
            serialNo: unit.serialNo,
            highway: unit.highway,
            propertyNo: unit.propertyNo,
            propertyType: unit.propertyType,
            totalLandAreaUnit: unit.totalLandAreaUnit,
            totalLandArea: unit.totalLandArea,
            propertyAddress: unit.propertyAddress,
            constructionType: unit.constructionType,
          },
          runId
        );
      } else {
        const occCard = HiptPropertyRunner.getSectionCard('occupier');
        for (const m of mismatches) {
          if ((m.section !== 'Location' && m.section !== 'Property') || !m.controlName) continue;
          const el = HiptPropertyRunner.findFormControl(m.controlName, document);
          if (!el || HiptPropertyRunner.nodeContains(occCard, el)) continue;
          if (m.kind === 'dropdown') {
            await this.selectNgSelect(el, m.expected, { label: m.field, runId });
          } else {
            await this.setInputValue(el as HTMLInputElement, m.expected, { label: m.field, runId });
          }
        }
      }
    }

    const dcMismatches = mismatches.filter((m) => m.section === 'DC Rate');
    if (dcMismatches.length > 0) {
      const dcCard = HiptPropertyRunner.getSectionCard('dcRate') || document;
      const dcCascade = ['dcratetehsil', 'dcratetown', 'dcratecircle', 'dcratepropertyarealocation'];
      if (dcCascade.some((k) => badNames.has(k))) {
        await this.fillDcRateSection(unit, runId);
      } else {
        for (const m of dcMismatches) {
          if (m.field === 'DC Rate Table (Square Filter)' && unit.dcRateSquareNo) {
            const sqEl = HiptPropertyRunner.findFormControl('dcRateSquareNo', dcCard);
            if (sqEl) {
              await this.clearNgSelectSelection(sqEl);
              await this.selectNgSelect(sqEl, unit.dcRateSquareNo, {
                label: 'Square No',
                multiple: true,
                allowEmptySkip: true,
                runId,
              });
              await this.ensureDcRateSquareFiltered(dcCard, sqEl, unit.dcRateSquareNo, runId);
              if (unit.dcRateKillaNo) {
                const kEl = HiptPropertyRunner.findFormControl('dcRateKillaNo', dcCard);
                if (kEl) {
                  await this.selectNgSelect(kEl, unit.dcRateKillaNo, {
                    label: 'Killa No',
                    multiple: true,
                    allowEmptySkip: true,
                    runId,
                  });
                }
              }
            }
            continue;
          }
          if (!m.controlName) continue;
          const el = HiptPropertyRunner.findFormControl(m.controlName, dcCard);
          if (!el) continue;
          await this.selectNgSelect(el, m.expected, {
            label: m.field,
            multiple: el.classList.contains('ng-select-multiple'),
            allowEmptySkip: ['dcratesquareno', 'dcratekillano', 'dcratekhasrano'].includes(m.controlName.toLowerCase()),
            runId,
          });
        }
      }
    }
  }

  private countMainFormInvalidControls(): number {
    if (typeof document === 'undefined') return 0;
    const ownerCard = HiptPropertyRunner.getSectionCard('owner');
    const occupierCard = HiptPropertyRunner.getSectionCard('occupier');
    const invalids = Array.from(document.querySelectorAll('[formcontrolname].ng-invalid')) as HTMLElement[];
    return invalids.filter((el) => {
      if (HiptPropertyRunner.nodeContains(ownerCard, el)) return false;
      if (HiptPropertyRunner.nodeContains(occupierCard, el)) return false;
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

  private isRecordStrictlyPending(rec: HiptBulkUnitRecord | null | undefined): boolean {
    if (!rec || rec.status !== 'pending') return false;
    const ledgerKey = normalizeUnitKey(rec.unitKey);
    if (ledgerKey && Boolean(this.completedLedger[ledgerKey])) return false;
    return true;
  }

  private findNextPendingIndex(): number {
    const { records, activeIndex } = this.bulkState;
    for (let i = activeIndex; i < records.length; i++) {
      if (this.isRecordStrictlyPending(records[i])) return i;
    }
    for (let i = 0; i < records.length; i++) {
      if (this.isRecordStrictlyPending(records[i])) return i;
    }
    return -1;
  }

  private advanceToNextPending(): void {
    const next = this.findNextPendingIndex();
    if (next >= 0) {
      this.bulkState.activeIndex = next;
    }
  }

  public async fillSingleByManualPin(rawPin: string): Promise<'filled' | 'error' | 'stopped'> {
    if (this.activeRunId) return 'stopped';
    const trimmed = String(rawPin || '').trim();
    const key = normalizeUnitKey(trimmed);
    if (!key) {
      const msg = 'Enter a Manual PIN (e.g. V-8-5) to fill from the uploaded Excel/CSV sheet.';
      this.setStatus(msg, 'error');
      this.addLog(msg, 'error');
      return 'error';
    }
    if (this.bulkState.records.length === 0) {
      const msg = 'No Excel/CSV uploaded — upload a sheet first to fill by Manual PIN.';
      this.setStatus(msg, 'error');
      this.addLog(msg, 'error');
      return 'error';
    }
    const idx = this.bulkState.records.findIndex((r) => normalizeUnitKey(r.unitKey) === key);
    if (idx < 0) {
      const msg = `Manual PIN "${trimmed}" was not found in "${this.bulkState.fileName || 'loaded sheet'}".`;
      this.setStatus(msg, 'error');
      this.addLog(msg, 'error');
      return 'error';
    }

    const rec = this.bulkState.records[idx];
    this.bulkState.activeIndex = idx;
    this.saveBulkState();
    this.renderBulkQueue();

    this.addLog(
      `Single-mode Manual PIN fill for ${rec.unitKey} (Row #${rec.rowNumbers.join(',')}) — Auto-Save strictly disabled.`,
      'info'
    );

    const curUrl = typeof window !== 'undefined' ? window.location.href : '';
    let finalRes: 'saved' | 'filled' | 'error' | 'stopped';
    if (isHiptPropertySearchUrl(curUrl)) {
      const id = this.beginRun();
      try {
        await this.navigateToNewPropertyFromSearch(id);
        finalRes = await this.fillBulkUnit(rec, id, { forceAutoSave: false, blockAutoSave: true });
      } catch (err: any) {
        this.handleRunError(id, err);
        return 'error';
      }
    } else {
      finalRes = await this.fillBulkUnit(rec, undefined, { forceAutoSave: false, blockAutoSave: true });
    }

    const mapped = finalRes === 'saved' ? 'filled' : finalRes;
    if (mapped === 'filled') {
      // Clear PIN input after successful fill so the next property starts clean
      this.config.singleManualPin = '';
      this.saveConfig();
      this.syncInputsFromConfig();
      this.renderMode();
      this.addLog(`Cleared Manual PIN field after filling ${rec.unitKey}.`, 'info');
    }
    return mapped;
  }

  private async startSingleFill(): Promise<void> {
    if (this.activeRunId) return;
    this.readStaticInputsIntoConfig();
    this.saveConfig();
    const manualPin = String(this.config.singleManualPin || '').trim();
    if (manualPin) {
      await this.fillSingleByManualPin(manualPin);
      return;
    }
    await this.fillStaticOnly();
  }

  private async startBulkFillCurrent(): Promise<void> {
    if (this.activeRunId) return;
    if (this.config.autonomousBulkMode) {
      await this.startAutonomousBulkRun();
      return;
    }
    const rec = this.getActiveRecord();
    if (!rec) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    const ledgerKey = normalizeUnitKey(rec.unitKey);
    const alreadyDone = rec.status === 'saved' || (ledgerKey !== '' && Boolean(this.completedLedger[ledgerKey]));
    if (!this.isRecordStrictlyPending(rec)) {
      if (rec.status === 'error' && !(ledgerKey && this.completedLedger[ledgerKey])) {
        rec.error = undefined;
        this.addLog(`Retrying Feed Error unit ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`}...`, 'info');
      } else {
        const unitDesc = `${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`} (Prop ${rec.unit.propertyNo || '—'})`;
        const reasonMsg = alreadyDone
          ? `Unit ${unitDesc} is already marked DONE. Fill it again anyway?`
          : `Unit ${unitDesc} has status "${formatStatusForSheet(rec.status)}" (only Pending rows are processed by default). Fill it anyway?`;
        const confirmed =
          typeof window !== 'undefined' && typeof window.confirm === 'function'
            ? window.confirm(reasonMsg)
            : false;
        if (!confirmed) {
          const statusLabel = alreadyDone ? 'already-done' : formatStatusForSheet(rec.status).toLowerCase();
          this.setStatus(`Skipped ${statusLabel} unit ${rec.unitKey || ''}. Only Pending rows run by default.`.trim(), 'warn');
          this.addLog(`Skipped non-pending unit ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`} (${statusLabel}).`, 'warn');
          return;
        }
      }
    }
    this.readStaticInputsIntoConfig();
    this.saveConfig();

    const curUrl = typeof window !== 'undefined' ? window.location.href : '';
    if (isHiptPropertySearchUrl(curUrl)) {
      const id = this.beginRun();
      try {
        await this.navigateToNewPropertyFromSearch(id);
        await this.fillBulkUnit(rec, id, { forceAutoSave: false, blockAutoSave: true });
      } catch (err: any) {
        this.handleRunError(id, err);
      }
      return;
    }

    await this.fillBulkUnit(rec, undefined, { forceAutoSave: false, blockAutoSave: true });
  }

  public async startAutonomousBulkRun(): Promise<void> {
    if (this.activeRunId) return;
    if (this.bulkState.records.length === 0) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    this.readStaticInputsIntoConfig();
    if (this.findNextPendingIndex() < 0) {
      this.setAutonomousActive(false);
      this.setStatus('All units in this spreadsheet are already marked Done.', 'ok');
      return;
    }

    // Autonomous batch mode requires Owner/Occupier Add clicks and Auto-Save enabled
    this.config.clickAddOwner = true;
    this.config.clickAddOccupier = true;
    this.config.autoSaveInBulk = true;
    this.syncInputsFromConfig();
    this.saveConfig();

    this.setAutonomousActive(true);
    const id = this.beginRun();
    let processedCount = 0;
    let errorCount = 0;

    try {
      while (this.activeRunId === id && this.autonomousActive) {
        this.checkRunActive(id);
        const nextIdx = this.findNextPendingIndex();
        if (nextIdx < 0) {
          break;
        }

        this.bulkState.activeIndex = nextIdx;
        const rec = this.bulkState.records[nextIdx];
        if (!this.isRecordStrictlyPending(rec)) {
          const ledgerKey = normalizeUnitKey(rec.unitKey);
          if (ledgerKey && this.completedLedger[ledgerKey] && rec.status === 'pending') {
            rec.status = 'saved';
            rec.updatedAt = this.completedLedger[ledgerKey].savedAt;
            this.saveBulkState();
            this.renderBulkQueue();
          }
          continue;
        }

        this.saveBulkState();
        this.renderBulkQueue();

        const curUrl = typeof window !== 'undefined' ? window.location.href : '';
        if (isHiptPropertySearchUrl(curUrl)) {
          this.setStatus(`On Property Search — opening form for ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`}...`, 'neutral');
          await this.navigateToNewPropertyFromSearch(id);
        } else if (!isHiptAddEditPropertyUrl(curUrl)) {
          this.setAutonomousActive(false);
          this.endRun('error', 'Open HIPT Property Search or Add Property page to run Autonomous mode.', 'error');
          return;
        }

        const result = await this.fillBulkUnit(rec, id, { forceAutoSave: true, keepRunOpen: true });
        if (result === 'stopped') {
          this.setAutonomousActive(false);
          return;
        }
        if (result === 'error') {
          errorCount++;
          const nextAfterErr = this.findNextPendingIndex();
          if (nextAfterErr >= 0) {
            this.bulkState.activeIndex = nextAfterErr;
            this.saveBulkState();
            this.renderBulkQueue();
            this.addLog(
              `[Autonomous] ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`} failed (${rec.error || 'error'}) — marked Error. Reloading page fresh to continue with next pending unit...`,
              'warn'
            );
            this.reloadFreshForNextUnit();
            const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
            await this.sleep(delayMs);
            continue;
          }
          break;
        }

        processedCount++;
        if (this.findNextPendingIndex() >= 0) {
          const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
          this.setStatus(`Saved ${rec.unitKey || `unit #${processedCount}`}. Preparing next unit...`, 'ok');
          await this.sleep(delayMs);
          this.checkRunActive(id);
        }
      }

      if (this.activeRunId === id) {
        this.setAutonomousActive(false);
        this.endRun(
          processedCount > 0 || errorCount === 0 ? 'done' : 'error',
          `Autonomous batch finished (${processedCount} saved, ${errorCount} error${errorCount === 1 ? '' : 's'}).`,
          errorCount > 0 ? 'warn' : 'ok'
        );
      }
    } catch (err: any) {
      if (err instanceof HiptAbortedError || this.activeRunId !== id) return;
      this.setAutonomousActive(false);
      this.handleRunError(id, err);
    }
  }

  // =========================================================================
  // PROPERTY SEARCH — ARREARS & SUBMIT AUTOMATION (VERIFIED LIVE SELECTORS)
  // =========================================================================

  private findVisibleSearchDrawer(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const drawers = Array.from(document.querySelectorAll('div.offcanvas.offcanvas-bottom.show')) as HTMLElement[];
    return drawers.find((d) => HiptPropertyRunner.isVisible(d)) || drawers[0] || null;
  }

  private async openPropertySearchOptions(runId: number): Promise<HTMLElement> {
    const existing = this.findVisibleSearchDrawer();
    if (existing) return existing;

    const toggle = (Array.from(document.querySelectorAll('a, button')) as HTMLElement[]).find((el) => {
      const t = normalizeCompareText(el.textContent || '');
      return t.includes('show search options');
    });
    if (!toggle) {
      throw new Error('"Show Search Options" toggle was not found on the Property Search page.');
    }
    HiptPropertyRunner.realClick(toggle);

    const drawer = await this.waitForCondition(
      () => this.findVisibleSearchDrawer(),
      this.config.waitTimeoutMs,
      120,
      runId
    );
    if (!drawer) {
      throw new Error('Search Options drawer did not open on the Property Search page.');
    }
    await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 250));
    return drawer;
  }

  private findSearchStatusNgSelect(drawer: Element): HTMLElement | null {
    const groups = Array.from(
      drawer.querySelectorAll('.form-group, .mb-2, .mb-3, .col, [class*="col-"]')
    ) as HTMLElement[];

    for (const grp of groups) {
      const directLabel = Array.from(grp.querySelectorAll('label')).find((lbl) => {
        const txt = normalizeCompareText((lbl.textContent || '').replace(/\*/g, ''));
        return txt === 'status';
      });
      if (!directLabel) continue;
      // Ensure this container does not accidentally wrap "Pt10 Status" from a wider parent
      const hasNg = grp.querySelector('ng-select') as HTMLElement | null;
      if (hasNg) {
        const siblingLabels = Array.from(grp.querySelectorAll('label')).filter((l) => {
          const t = normalizeCompareText((l.textContent || '').replace(/\*/g, ''));
          return t === 'status' || t === 'pt10 status';
        });
        if (siblingLabels.length === 1 && siblingLabels[0] === directLabel) {
          return hasNg;
        }
      }
    }

    // Fallback: inspect every ng-select in drawer and match its nearest preceding label
    const allNg = Array.from(drawer.querySelectorAll('ng-select')) as HTMLElement[];
    for (const ng of allNg) {
      let cur: Element | null = ng.parentElement;
      while (cur && cur !== drawer) {
        const labels = Array.from(cur.querySelectorAll('label')).filter((l) =>
          Boolean(l.textContent && l.textContent.trim())
        );
        if (labels.length === 1) {
          const t = normalizeCompareText((labels[0].textContent || '').replace(/\*/g, ''));
          if (t === 'status') return ng;
          break;
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  private getSearchTotalRecordsCount(): number | null {
    if (typeof document === 'undefined') return null;
    const candidates = Array.from(document.querySelectorAll('a, span')) as HTMLElement[];
    for (const el of candidates) {
      const m = /total\s*records\s*:\s*(\d+)/i.exec(String(el.textContent || ''));
      if (m) return Number(m[1]);
    }
    return null;
  }

  private findMatchedSearchRow(unit: HiptPropertyUnit): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const wantPin = normalizeCompareText(unit.systemPin || '');
    if (!wantPin) return null;

    const totalRecords = this.getSearchTotalRecordsCount();
    if (totalRecords !== null && totalRecords !== 1) return null;

    const rows = Array.from(document.querySelectorAll('.ag-center-cols-container [role="row"]')) as HTMLElement[];
    if (rows.length !== 1) return null;

    const pinCell = rows[0].querySelector('[col-id="pin"]');
    return normalizeCompareText(pinCell?.textContent || '') === wantPin ? rows[0] : null;
  }

  public async searchPropertyOnSearchPage(
    unit: HiptPropertyUnit,
    runId: number,
    unitKey?: string
  ): Promise<HTMLElement> {
    const wantPin = String(unit.systemPin || '').trim();
    if (!isValidPortalSystemPin(wantPin, unitKey)) {
      throw new Error(
        `Unit ${unitKey || ''} has no valid HIPT System PIN mapped (manual PINs like V-9-1 cannot be searched in the portal).`.trim()
      );
    }
    const wantPinNorm = normalizeCompareText(wantPin);

    const drawer = await this.openPropertySearchOptions(runId);

    const clearBtn = (Array.from(drawer.querySelectorAll('button')) as HTMLButtonElement[]).find(
      (b) => normalizeCompareText(b.textContent || '') === 'clear filter'
    );
    if (clearBtn) {
      HiptPropertyRunner.realClick(clearBtn);
      await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 220));
    }

    const pinInput = drawer.querySelector('input[formcontrolname="pin"]') as HTMLInputElement | null;
    if (!pinInput) {
      throw new Error('Property Pin filter input ([formcontrolname="pin"]) not found in Search Options.');
    }
    await this.setInputValue(pinInput, wantPin, { label: 'Property Pin Filter', runId });

    const statusNg = this.findSearchStatusNgSelect(drawer);
    if (!statusNg) {
      throw new Error('Status dropdown (<ng-select>) not found in Search Options.');
    }
    await this.selectNgSelect(statusNg, 'Newly Added', { label: 'Search Status', runId });

    const searchBtn =
      (Array.from(drawer.querySelectorAll('button.btn-success, button')) as HTMLButtonElement[]).find(
        (b) => normalizeCompareText(b.textContent || '') === 'search'
      ) || null;
    if (!searchBtn) {
      throw new Error('"Search" button was not found in Search Options.');
    }
    HiptPropertyRunner.realClick(searchBtn);
    await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 250));

    let multiRowDetectedAt = 0;
    let lastMultiCount = 0;
    const deadline = Date.now() + this.config.waitTimeoutMs;
    let matchedRow: HTMLElement | null = null;

    while (Date.now() < deadline) {
      this.checkRunActive(runId);
      const exactSingle = this.findMatchedSearchRow(unit);
      if (exactSingle) {
        matchedRow = exactSingle;
        break;
      }

      const rows = Array.from(document.querySelectorAll('.ag-center-cols-container [role="row"]')) as HTMLElement[];
      const hasWantPin = rows.some(
        (row) => normalizeCompareText(row.querySelector('[col-id="pin"]')?.textContent || '') === wantPinNorm
      );
      if (rows.length > 1 && hasWantPin) {
        lastMultiCount = rows.length;
        if (!multiRowDetectedAt) {
          multiRowDetectedAt = Date.now();
        } else if (Date.now() - multiRowDetectedAt >= 1500) {
          throw new Error(
            `Search for System PIN "${wantPin}" returned ${lastMultiCount} rows instead of a single unit; refusing to add arrears.`
          );
        }
      } else {
        multiRowDetectedAt = 0;
      }

      await this.sleep(150);
    }

    if (!matchedRow) {
      if (multiRowDetectedAt) {
        throw new Error(
          `Search for System PIN "${wantPin}" returned ${lastMultiCount} rows instead of a single unit; refusing to add arrears.`
        );
      }
      throw new Error(`Could not find a unique "Newly Added" property row for System PIN "${wantPin}" on Property Search.`);
    }

    const openDrawer = this.findVisibleSearchDrawer();
    if (openDrawer) {
      const closeBtn = (Array.from(openDrawer.querySelectorAll('button')) as HTMLButtonElement[]).find(
        (b) => normalizeCompareText(b.textContent || '') === 'close'
      );
      if (closeBtn) {
        HiptPropertyRunner.realClick(closeBtn);
        await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 220));
      }
    }

    const verifiedRow = this.findMatchedSearchRow(unit);
    if (!verifiedRow) {
      throw new Error(`Result grid changed after searching System PIN "${wantPin}"; refusing to add arrears.`);
    }
    return verifiedRow;
  }

  private async openRowMenuAndClickItem(
    row: Element,
    itemLabel: 'Add Arrear' | 'Submit',
    runId: number
  ): Promise<void> {
    const menuBtn =
      (row.querySelector('[col-id="action"] button.menuBtn') as HTMLButtonElement | null) ||
      (row.querySelector('button.menuBtn') as HTMLButtonElement | null);
    if (!menuBtn) {
      throw new Error(`Row "Menu" button (button.menuBtn) not found for "${itemLabel}".`);
    }
    HiptPropertyRunner.realClick(menuBtn);

    const targetNorm = normalizeCompareText(itemLabel);
    const menuItem = await this.waitForCondition(
      () => {
        const menus = Array.from(
          document.querySelectorAll(
            'tippy-box[role="tooltip"] .tippy-content[data-state="visible"] .dropdown-menu, .tippy-content .dropdown-menu'
          )
        ) as HTMLElement[];
        for (const menu of menus) {
          if (!HiptPropertyRunner.isVisible(menu)) continue;
          const items = Array.from(menu.querySelectorAll('a.dropdown-item, button.dropdown-item')) as HTMLElement[];
          const hit = items.find((item) => normalizeCompareText(item.textContent || '') === targetNorm);
          if (hit) return hit;
        }
        return null;
      },
      5000,
      100,
      runId
    );
    if (!menuItem) {
      throw new Error(`Menu item "${itemLabel}" did not appear after clicking row Menu.`);
    }
    HiptPropertyRunner.realClick(menuItem);
  }

  private findOpenAddArrearDrawer(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const drawers = Array.from(document.querySelectorAll('div.offcanvas.offcanvas-end.show')) as HTMLElement[];
    return (
      drawers.find(
        (d) =>
          Boolean(d.querySelector('[formarrayname="arrears"]')) ||
          normalizeCompareText(d.querySelector('#offcanvasRightLabel, h5')?.textContent || '') === 'add arrear'
      ) || null
    );
  }

  private findArrearYearRow(drawer: Element, year: string): HTMLElement | null {
    const scope = drawer.querySelector('[formarrayname="arrears"]') || drawer;
    const rows = Array.from(scope.querySelectorAll('.row.align-items-center, .row')) as HTMLElement[];
    const want = normalizeCompareText(year);
    return (
      rows.find((row) => {
        if (!row.querySelector('input[formcontrolname="payableAmount"]')) return false;
        const txt = normalizeCompareText(row.textContent || '');
        return txt.includes(want);
      }) || null
    );
  }

  private getExpectedArrears(unit: HiptPropertyUnit) {
    const src = Array.isArray(unit.arrears) && unit.arrears.length > 0 ? unit.arrears : buildEmptyArrears();
    return HIPT_ARREAR_YEARS.map((year) => {
      const found = src.find((a) => a.year === year);
      return {
        year,
        demand: normalizeArrearAmount(found?.demand ?? '0'),
        recovery: normalizeArrearAmount(found?.recovery ?? '0'),
      };
    });
  }

  public verifyAddArrearDrawer(unit: HiptPropertyUnit, drawer: Element): HiptUnitAuditReport {
    const items: HiptFieldAuditItem[] = [];
    const expectedRows = this.getExpectedArrears(unit);

    for (const entry of expectedRows) {
      const row = this.findArrearYearRow(drawer, entry.year);
      const demandEl = row?.querySelector('input[formcontrolname="payableAmount"]') as HTMLInputElement | null;
      const recoveryEl = row?.querySelector('input[formcontrolname="paidAmount"]') as HTMLInputElement | null;
      const actualDemand = demandEl ? String(demandEl.value ?? '').trim() : '';
      const actualRecovery = recoveryEl ? String(recoveryEl.value ?? '').trim() : '';

      items.push({
        section: 'Property',
        field: `Arrear ${entry.year} Demand`,
        controlName: 'payableAmount',
        expected: entry.demand,
        actual: actualDemand,
        matched: Boolean(demandEl) && HiptPropertyRunner.valuesMatchMathematically(actualDemand, entry.demand, 'number'),
        kind: 'number',
      });
      items.push({
        section: 'Property',
        field: `Arrear ${entry.year} Recovery`,
        controlName: 'paidAmount',
        expected: entry.recovery,
        actual: actualRecovery,
        matched: Boolean(recoveryEl) && HiptPropertyRunner.valuesMatchMathematically(actualRecovery, entry.recovery, 'number'),
        kind: 'number',
      });
    }

    const mismatches = items.filter((i) => !i.matched);
    return {
      passed: mismatches.length === 0,
      totalChecked: items.length,
      passedCount: items.length - mismatches.length,
      mismatches,
      items,
    };
  }

  private async fillAndVerifyAddArrearDrawer(
    unit: HiptPropertyUnit,
    drawer: Element,
    runId: number
  ): Promise<HTMLButtonElement> {
    const expectedRows = this.getExpectedArrears(unit);

    const fillPass = async () => {
      for (const entry of expectedRows) {
        const row = this.findArrearYearRow(drawer, entry.year);
        if (!row) {
          throw new Error(`Add Arrear row for year "${entry.year}" not found.`);
        }
        const demandEl = row.querySelector('input[formcontrolname="payableAmount"]') as HTMLInputElement | null;
        const recoveryEl = row.querySelector('input[formcontrolname="paidAmount"]') as HTMLInputElement | null;
        if (!demandEl || !recoveryEl) {
          throw new Error(`Demand/Recovery inputs missing for year "${entry.year}".`);
        }
        await this.setInputValue(demandEl, entry.demand, { label: `${entry.year} Demand`, runId });
        await this.setInputValue(recoveryEl, entry.recovery, { label: `${entry.year} Recovery`, runId });
      }
    };

    await fillPass();
    await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 300));

    let report = this.verifyAddArrearDrawer(unit, drawer);
    if (!report.passed) {
      this.addLog(
        `[Arrear Verify] ${report.mismatches.length} mismatch(es) detected; running repair pass...`,
        'warn'
      );
      await fillPass();
      await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 250));
      report = this.verifyAddArrearDrawer(unit, drawer);
    }

    if (!report.passed) {
      const msg = report.mismatches
        .map((m) => `${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`)
        .join('; ');
      throw new Error(`Add Arrear verification failed: ${msg}`);
    }

    const submitBtn = (Array.from(
      drawer.querySelectorAll('button[type="submit"].btn-success, button[type="submit"]')
    ) as HTMLButtonElement[]).find((b) => /add\s*arrear/i.test(b.textContent || ''));

    if (!submitBtn) {
      throw new Error('"Add Arrear" submit button not found inside drawer.');
    }
    if (submitBtn.disabled) {
      throw new Error('"Add Arrear" submit button stayed disabled after filling all 12 yearly inputs.');
    }
    return submitBtn;
  }

  private findOpenSubmitSwal(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const popups = Array.from(document.querySelectorAll('div.swal2-popup.swal2-show')) as HTMLElement[];
    return popups.find((p) => Boolean(p.querySelector('#swal2-textarea, button.swal2-confirm'))) || popups[0] || null;
  }

  public async processUnitArrearsAndSubmit(
    rec: HiptBulkUnitRecord,
    existingRunId?: number,
    options?: { forceAutoSaveArrears?: boolean; keepRunOpen?: boolean; submitOnly?: boolean }
  ): Promise<'saved' | 'submitted' | 'filled' | 'error'> {
    const ownsRun = existingRunId === undefined;
    const runId = existingRunId ?? this.beginRun();

    try {
      const curUrl = typeof window !== 'undefined' ? window.location.href : '';
      if (!isHiptPropertySearchUrl(curUrl)) {
        throw new Error('Open HIPT Property Search page to run Arrears & Submit.');
      }

      this.setStatus(`Searching System PIN ${rec.unit.systemPin || 'missing'} (${rec.unitKey})...`, 'neutral');
      this.addLog(
        `Manual PIN ${rec.unitKey} [System PIN: ${rec.unit.systemPin || 'MISSING'}] — starting ${options?.submitOnly ? 'Submit' : 'Arrears & Submit'}.`,
        'info'
      );
      const matchedRow = await this.searchPropertyOnSearchPage(rec.unit, runId, rec.unitKey);

      let alreadyExists = false;
      const skipArrearDrawer = Boolean(
        options?.submitOnly ||
          ((rec.arrearStatus === 'filled' || rec.arrearStatus === 'saved') && this.config.autoSubmitAfterArrear)
      );

      if (!skipArrearDrawer) {
        // Step 2: Open Menu -> Add Arrear
        const existingToasts = new Set(this.getToastElements());
        await this.openRowMenuAndClickItem(matchedRow, 'Add Arrear', runId);

        // Step 3: Wait for Add Arrear drawer OR "already exist" / error toast
        let toastError = '';
        const drawerOrToast = await this.waitForCondition(
          () => {
            const openDrawer = this.findOpenAddArrearDrawer();
            if (openDrawer) return { kind: 'drawer' as const, drawer: openDrawer };
            const freshToasts = this.getToastElements().filter((t) => !existingToasts.has(t));
            for (const t of freshToasts) {
              const msg = String(t.textContent || '').trim();
              if (/already\s*exist/i.test(msg)) {
                return { kind: 'exists' as const, msg };
              }
              if (t.classList.contains('toast-error') || /error|failed|invalid/i.test(msg)) {
                return { kind: 'error' as const, msg: msg || 'Portal returned an error opening Add Arrear.' };
              }
            }
            return null;
          },
          Math.min(this.config.waitTimeoutMs, 10000),
          120,
          runId
        );

        if (!drawerOrToast) {
          throw new Error(`Add Arrear drawer did not open for ${rec.unitKey}.`);
        }
        if (drawerOrToast.kind === 'error') {
          toastError = drawerOrToast.msg;
          throw new Error(toastError);
        }

        if (drawerOrToast.kind === 'exists') {
          alreadyExists = true;
          this.addLog(`Manual arrears already exist for ${rec.unitKey}; proceeding to Submit step.`, 'warn');
        } else {
          const submitArrearBtn = await this.fillAndVerifyAddArrearDrawer(rec.unit, drawerOrToast.drawer, runId);
          this.addLog(`[Arrear Verify PASS] ${rec.unitKey}: 12/12 yearly fields matched.`, 'success');

          const shouldSaveArrears = Boolean(options?.forceAutoSaveArrears || this.config.autoSaveArrears);
          if (!shouldSaveArrears) {
            rec.arrearStatus = 'filled';
            rec.arrearError = undefined;
            rec.arrearNotes = 'Arrear drawer filled & verified (paused before Add Arrear)';
            rec.arrearUpdatedAt = Date.now();
            this.saveBulkState();
            this.renderBulkQueue();
            if (ownsRun && !options?.keepRunOpen) {
              this.endRun(
                'done',
                `Verified 12/12 arrear fields for ${rec.unitKey}. Review and click Add Arrear.`,
                'ok'
              );
            }
            return 'filled';
          }

          const beforeSaveToasts = new Set(this.getToastElements());
          HiptPropertyRunner.realClick(submitArrearBtn);

          const arrearOutcome = await this.waitForCondition(
            () => {
              const freshToasts = this.getToastElements().filter((t) => !beforeSaveToasts.has(t));
              for (const t of freshToasts) {
                const msg = String(t.textContent || '').trim();
                if (t.classList.contains('toast-error') || /error|failed|invalid/i.test(msg)) {
                  return { ok: false, msg: msg || 'Add Arrear failed.' };
                }
                if (t.classList.contains('toast-success') || /success|added|saved/i.test(msg)) {
                  return { ok: true, msg };
                }
              }
              if (!this.findOpenAddArrearDrawer()) {
                return { ok: true, msg: 'Add Arrear drawer closed' };
              }
              return null;
            },
            Math.min(this.config.waitTimeoutMs, 12000),
            120,
            runId
          );

          if (!arrearOutcome || !arrearOutcome.ok) {
            throw new Error(arrearOutcome?.msg || `Timed out waiting for Add Arrear confirmation on ${rec.unitKey}.`);
          }
          this.addLog(`Add Arrear saved for ${rec.unitKey}.`, 'success');
        }
      } else {
        this.addLog(`Skipping Add Arrear for ${rec.unitKey} (status: ${rec.arrearStatus}); proceeding directly to Submit.`, 'info');
      }

      // Step 4: Menu -> Submit
      await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 400));
      let rowForSubmit = this.findMatchedSearchRow(rec.unit);
      if (!rowForSubmit) {
        rowForSubmit = await this.searchPropertyOnSearchPage(rec.unit, runId, rec.unitKey);
      }

      const remarks = String(this.config.submitRemarks || 'Verified and submitted').trim() || 'Verified and submitted';

      if (!this.config.autoSubmitAfterArrear) {
        if (options?.keepRunOpen) {
          rec.arrearStatus = 'filled';
          rec.arrearError = undefined;
          rec.arrearNotes = alreadyExists ? 'Arrears exist; Submit pending' : 'Arrears added; Submit pending';
          rec.arrearUpdatedAt = Date.now();
          this.saveBulkState();
          this.renderBulkQueue();
          return 'filled';
        }

        await this.openRowMenuAndClickItem(rowForSubmit, 'Submit', runId);
        const popup = await this.waitForCondition(() => this.findOpenSubmitSwal(), 6000, 100, runId);
        if (!popup) {
          throw new Error(`Submit confirmation modal did not open for ${rec.unitKey}.`);
        }
        const remarksEl = popup.querySelector('textarea#swal2-textarea, textarea') as HTMLTextAreaElement | null;
        if (remarksEl) {
          this.writeNativeInputValue(remarksEl, remarks, false);
        }
        rec.arrearStatus = 'filled';
        rec.arrearError = undefined;
        rec.arrearNotes = 'Arrears saved; Submit modal opened for confirmation';
        rec.arrearUpdatedAt = Date.now();
        this.saveBulkState();
        this.renderBulkQueue();
        if (ownsRun) {
          this.endRun(
            'done',
            `Arrears saved & Submit confirmation opened for ${rec.unitKey}. Click Submit to confirm.`,
            'ok'
          );
        }
        return 'filled';
      }

      // Auto-Submit enabled: open modal, fill remarks, click Submit confirm, wait for closure/toast
      const beforeSubmitToasts = new Set(this.getToastElements());
      await this.openRowMenuAndClickItem(rowForSubmit, 'Submit', runId);
      const popup = await this.waitForCondition(() => this.findOpenSubmitSwal(), 6000, 100, runId);
      if (!popup) {
        throw new Error(`Submit confirmation modal did not open for ${rec.unitKey}.`);
      }
      const remarksEl = popup.querySelector('textarea#swal2-textarea, textarea') as HTMLTextAreaElement | null;
      if (remarksEl) {
        this.writeNativeInputValue(remarksEl, remarks, false);
      }
      const confirmBtn = popup.querySelector('button.swal2-confirm') as HTMLButtonElement | null;
      if (!confirmBtn) {
        throw new Error('Submit confirmation button (button.swal2-confirm) not found in modal.');
      }
      HiptPropertyRunner.realClick(confirmBtn);

      const submitOutcome = await this.waitForCondition(
        () => {
          const freshToasts = this.getToastElements().filter((t) => !beforeSubmitToasts.has(t));
          for (const t of freshToasts) {
            const msg = String(t.textContent || '').trim();
            if (t.classList.contains('toast-error') || /error|failed|invalid/i.test(msg)) {
              return { ok: false, msg: msg || 'Submit failed.' };
            }
            if (t.classList.contains('toast-success') || /success|submitted/i.test(msg)) {
              return { ok: true, msg };
            }
          }
          if (!this.findOpenSubmitSwal()) {
            return { ok: true, msg: 'Submit modal closed' };
          }
          return null;
        },
        Math.min(this.config.waitTimeoutMs, 12000),
        120,
        runId
      );

      if (!submitOutcome || !submitOutcome.ok) {
        throw new Error(submitOutcome?.msg || `Timed out waiting for Submit confirmation on ${rec.unitKey}.`);
      }

      this.markRecordArrearDone(
        rec,
        skipArrearDrawer
          ? 'Property submitted'
          : alreadyExists
          ? 'Arrears existed & Property submitted'
          : 'Arrear added & Property submitted',
        true
      );
      this.saveBulkState();
      this.renderBulkQueue();
      if (ownsRun && !options?.keepRunOpen) {
        this.endRun('done', `Property submitted for ${rec.unitKey}.`, 'ok');
      }
      return 'submitted';
    } catch (err: any) {
      if (err instanceof HiptAbortedError || this.activeRunId !== runId) {
        return 'error';
      }
      rec.arrearStatus = 'error';
      rec.arrearError = err?.message || String(err);
      rec.arrearUpdatedAt = Date.now();
      this.saveBulkState();
      this.renderBulkQueue();
      if (ownsRun && !options?.keepRunOpen) {
        this.handleRunError(runId, err);
      } else {
        this.addLog(`Arrear error on ${rec.unitKey}: ${rec.arrearError}`, 'error');
        this.setStatus(`Arrear error (${rec.unitKey}): ${rec.arrearError}`, 'error');
      }
      return 'error';
    }
  }

  public async startBulkArrearCurrent(): Promise<void> {
    if (this.activeRunId) return;
    if (this.config.autonomousBulkMode) {
      await this.startAutonomousArrearRun();
      return;
    }
    const rec = this.getActiveRecord();
    if (!rec) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    if (!isValidPortalSystemPin(rec.unit?.systemPin, rec.unitKey)) {
      const msg = `Unit ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`} has no valid HIPT System PIN mapped (manual PINs like V-9-1 cannot be searched in the portal).`;
      this.setStatus(msg, 'error');
      this.addLog(msg, 'error');
      return;
    }
    const ledgerKey = normalizeUnitKey(rec.unitKey);
    const alreadyDone =
      rec.arrearStatus === 'saved' || (ledgerKey !== '' && Boolean(this.arrearLedger[ledgerKey]));
    if (!this.isRecordPendingArrear(rec)) {
      const feedDone = rec.status === 'saved' || (ledgerKey !== '' && Boolean(this.completedLedger[ledgerKey]));
      const submittedDone = ledgerKey !== '' && Boolean(this.arrearLedger[ledgerKey]?.submitted);
      if (rec.arrearStatus === 'error' && feedDone && !submittedDone) {
        rec.arrearError = undefined;
        this.addLog(`Retrying Arrear Error unit ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`}...`, 'info');
      } else {
        const unitDesc = `${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`}`;
        const reasonMsg = alreadyDone
          ? `Unit ${unitDesc} already has Arrear & Submit marked DONE. Run it again anyway?`
          : rec.status !== 'saved'
          ? `Unit ${unitDesc} does not have Feed Status = Done yet. Run Arrears anyway?`
          : `Unit ${unitDesc} has Arrear status "${formatStatusForSheet(rec.arrearStatus || 'pending')}". Run it anyway?`;
        const confirmed =
          typeof window !== 'undefined' && typeof window.confirm === 'function'
            ? window.confirm(reasonMsg)
            : false;
        if (!confirmed) {
          this.setStatus(`Skipped ${unitDesc}. Select a Feed=Done / Arrear=Pending unit.`, 'warn');
          return;
        }
      }
    }
    this.readStaticInputsIntoConfig();
    this.saveConfig();
    await this.processUnitArrearsAndSubmit(rec);
  }

  public async startAutonomousArrearRun(): Promise<void> {
    if (this.activeRunId) return;
    if (this.bulkState.records.length === 0) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    const curUrl = typeof window !== 'undefined' ? window.location.href : '';
    if (!isHiptPropertySearchUrl(curUrl)) {
      this.setAutonomousActive(false);
      this.setStatus('Open HIPT Property Search page to run Arrears & Submit batch.', 'error');
      return;
    }

    this.readStaticInputsIntoConfig();
    if (this.findNextPendingArrearIndex() < 0) {
      this.setAutonomousActive(false);
      this.setStatus('No units ready for Arrears & Submit (requires Feed=Done, Arrear=Pending, and valid System PIN).', 'ok');
      return;
    }

    const readyCount = this.bulkState.records.filter((r) => this.isRecordPendingArrear(r)).length;
    const missingPinCount = this.bulkState.records.filter((r) => {
      const k = normalizeUnitKey(r.unitKey);
      const feedDone = r.status === 'saved' || (k !== '' && Boolean(this.completedLedger[k]));
      const arrPend = (r.arrearStatus || 'pending') === 'pending' && !(k !== '' && Boolean(this.arrearLedger[k]));
      return feedDone && arrPend && !isValidPortalSystemPin(r.unit?.systemPin, r.unitKey);
    }).length;
    this.addLog(
      `Starting 1-by-1 Arrears & Submit loop: ${readyCount} ready unit(s)${missingPinCount > 0 ? ` (${missingPinCount} Feed=Done skipped — missing HIPT System PIN)` : ''}.`,
      missingPinCount > 0 ? 'warn' : 'info'
    );

    this.setAutonomousActive(true);
    const id = this.beginRun();
    let processedCount = 0;
    let errorCount = 0;

    try {
      while (this.activeRunId === id && this.autonomousActive) {
        this.checkRunActive(id);
        const nextIdx = this.findNextPendingArrearIndex();
        if (nextIdx < 0) break;

        this.bulkState.activeIndex = nextIdx;
        const rec = this.bulkState.records[nextIdx];
        this.saveBulkState();
        this.renderBulkQueue();

        const outcome = await this.processUnitArrearsAndSubmit(rec, id, {
          forceAutoSaveArrears: true,
          keepRunOpen: true,
        });
        if (outcome === 'error') {
          errorCount++;
          if (this.findNextPendingArrearIndex() >= 0) {
            this.addLog(
              `[Arrears] ${rec.unitKey} failed (${rec.arrearError || 'error'}) — marked Error. Reloading page fresh to continue with next unit...`,
              'warn'
            );
            this.reloadFreshForNextUnit();
            const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
            await this.sleep(delayMs);
            continue;
          }
          break;
        }

        processedCount++;
        if (this.findNextPendingArrearIndex() >= 0) {
          const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
          await this.sleep(delayMs);
          this.checkRunActive(id);
        }
      }

      if (this.activeRunId === id) {
        this.setAutonomousActive(false);
        this.endRun(
          processedCount > 0 || errorCount === 0 ? 'done' : 'error',
          `Arrears batch finished (${processedCount} processed, ${errorCount} error${errorCount === 1 ? '' : 's'}).`,
          errorCount > 0 ? 'warn' : 'ok'
        );
      }
    } catch (err: any) {
      if (err instanceof HiptAbortedError || this.activeRunId !== id) return;
      this.setAutonomousActive(false);
      this.handleRunError(id, err);
    }
  }

  public async startAutonomousSubmitRun(): Promise<void> {
    if (this.activeRunId) return;
    if (this.bulkState.records.length === 0) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    const curUrl = typeof window !== 'undefined' ? window.location.href : '';
    if (!isHiptPropertySearchUrl(curUrl)) {
      this.setAutonomousActive(false);
      this.setStatus('Open HIPT Property Search page to submit Filled/Done units.', 'error');
      return;
    }

    this.readStaticInputsIntoConfig();
    if (this.findNextPendingSubmitIndex() < 0) {
      this.setAutonomousActive(false);
      this.setStatus('No Feed=Done & Arrear=Filled/Done units with valid System PIN are left to submit.', 'ok');
      return;
    }

    const readyCount = this.bulkState.records.filter((r) => this.isRecordPendingSubmit(r)).length;
    this.addLog(`Starting 1-by-1 Submit loop for ${readyCount} Feed=Done & Arrear=Filled/Done unit(s).`, 'info');
    this.config.autoSubmitAfterArrear = true;
    this.saveConfig();

    this.setAutonomousActive(true);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(STORAGE_KEYS.AUTO_SUBMIT_ONLY, '1');
      }
    } catch {}

    const id = this.beginRun();
    let submittedCount = 0;
    let errorCount = 0;

    try {
      while (this.activeRunId === id && this.autonomousActive) {
        this.checkRunActive(id);
        const nextIdx = this.findNextPendingSubmitIndex();
        if (nextIdx < 0) break;

        this.bulkState.activeIndex = nextIdx;
        const rec = this.bulkState.records[nextIdx];
        this.saveBulkState();
        this.renderBulkQueue();

        const outcome = await this.processUnitArrearsAndSubmit(rec, id, {
          submitOnly: true,
          keepRunOpen: true,
        });
        if (outcome === 'error') {
          errorCount++;
          if (this.findNextPendingSubmitIndex() >= 0) {
            this.addLog(
              `[Submit] ${rec.unitKey} failed (${rec.arrearError || 'error'}) — marked Error. Reloading page fresh to continue with next unit...`,
              'warn'
            );
            this.reloadFreshForNextUnit();
            const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
            await this.sleep(delayMs);
            continue;
          }
          break;
        }

        submittedCount++;
        if (this.findNextPendingSubmitIndex() >= 0) {
          const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
          await this.sleep(delayMs);
          this.checkRunActive(id);
        }
      }

      if (this.activeRunId === id) {
        this.setAutonomousActive(false);
        this.endRun(
          submittedCount > 0 || errorCount === 0 ? 'done' : 'error',
          `Submit batch finished (${submittedCount} submitted, ${errorCount} error${errorCount === 1 ? '' : 's'}).`,
          errorCount > 0 ? 'warn' : 'ok'
        );
      }
    } catch (err: any) {
      if (err instanceof HiptAbortedError || this.activeRunId !== id) return;
      this.setAutonomousActive(false);
      this.handleRunError(id, err);
    }
  }

  public async retryFeedErrors(): Promise<void> {
    if (this.activeRunId) return;
    let count = 0;
    let firstIdx = -1;
    this.bulkState.records.forEach((rec, idx) => {
      const k = normalizeUnitKey(rec.unitKey);
      if (rec.status === 'error' && !(k && this.completedLedger[k])) {
        rec.status = 'pending';
        rec.error = undefined;
        if (firstIdx < 0) firstIdx = idx;
        count++;
      }
    });
    if (count === 0) {
      this.setStatus('No Feed Error units to retry.', 'ok');
      return;
    }
    this.bulkState.activeIndex = firstIdx;
    this.saveBulkState();
    this.renderBulkQueue();
    this.addLog(`Retrying ${count} Feed Error unit(s)...`, 'info');
    this.setStatus(`Reset ${count} Feed Error unit(s) to Pending. Starting retry...`, 'ok');
    await this.startAutonomousBulkRun();
  }

  public async retryArrearErrors(): Promise<void> {
    if (this.activeRunId) return;
    let count = 0;
    let firstIdx = -1;
    this.bulkState.records.forEach((rec, idx) => {
      const k = normalizeUnitKey(rec.unitKey);
      const feedDone = rec.status === 'saved' || (k !== '' && Boolean(this.completedLedger[k]));
      const submittedDone = k !== '' && Boolean(this.arrearLedger[k]?.submitted);
      if (
        (rec.arrearStatus || 'pending') === 'error' &&
        feedDone &&
        !submittedDone &&
        isValidPortalSystemPin(rec.unit?.systemPin, rec.unitKey)
      ) {
        rec.arrearStatus = 'pending';
        rec.arrearError = undefined;
        if (firstIdx < 0) firstIdx = idx;
        count++;
      }
    });
    if (count === 0) {
      this.setStatus('No Arrear Error units to retry.', 'ok');
      return;
    }
    this.bulkState.activeIndex = firstIdx;
    this.saveBulkState();
    this.renderBulkQueue();
    this.addLog(`Retrying ${count} Arrear Error unit(s)...`, 'info');
    this.setStatus(`Reset ${count} Arrear Error unit(s) to Pending. Starting retry...`, 'ok');
    await this.startAutonomousArrearRun();
  }

  // =========================================================================
  // ARREAR SEARCH — EDIT ARREARS SUBMODULE (VERIFIED LIVE SELECTORS)
  // =========================================================================

  private async openArrearSearchOptions(runId: number): Promise<HTMLElement> {
    const existingPin =
      typeof document !== 'undefined'
        ? (document.querySelector('input[formcontrolname="pin"]') as HTMLInputElement | null)
        : null;
    if (existingPin && HiptPropertyRunner.isVisible(existingPin)) {
      return (existingPin.closest('form, .card, .offcanvas') as HTMLElement | null) || document.body;
    }

    const toggle = (Array.from(document.querySelectorAll('a, button')) as HTMLElement[]).find((el) =>
      /show\s+search\s+options/i.test(normalizeCompareText(el.textContent || ''))
    );
    if (!toggle) {
      throw new Error('"Show Search Options" toggle was not found on the Arrear Search page.');
    }
    HiptPropertyRunner.realClick(toggle);

    const pinInput = await this.waitForCondition(
      () => {
        const el = document.querySelector('input[formcontrolname="pin"]') as HTMLInputElement | null;
        return el && HiptPropertyRunner.isVisible(el) ? el : null;
      },
      this.config.waitTimeoutMs,
      120,
      runId
    );
    if (!pinInput) {
      throw new Error('Arrear Search Options panel did not open in time.');
    }
    await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 250));
    return (pinInput.closest('form, .card, .offcanvas') as HTMLElement | null) || document.body;
  }

  private getAgGridHorizontalViewport(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    return document.querySelector('.ag-body-horizontal-scroll-viewport') as HTMLElement | null;
  }

  private findMatchedArrearSearchRow(unit: HiptPropertyUnit): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const wantPin = normalizeCompareText(unit.systemPin || '');
    if (!wantPin) return null;

    const totalRecords = this.getSearchTotalRecordsCount();
    if (totalRecords !== null && totalRecords !== 1) return null;

    const rows = Array.from(document.querySelectorAll('.ag-center-cols-container [role="row"]')) as HTMLElement[];
    if (rows.length !== 1) return null;

    const pinCell = rows[0].querySelector('[col-id="pin"]');
    if (!pinCell) return null;
    return normalizeCompareText(pinCell.textContent || '').includes(wantPin) ? rows[0] : null;
  }

  public async searchArrearOnArrearSearchPage(
    unit: HiptPropertyUnit,
    runId: number,
    unitKey?: string
  ): Promise<HTMLElement> {
    const wantPin = String(unit.systemPin || '').trim();
    if (!isValidPortalSystemPin(wantPin, unitKey)) {
      throw new Error(
        `Unit ${unitKey || ''} has no valid HIPT System PIN mapped (manual PINs like V-9-1 cannot be searched in the portal).`.trim()
      );
    }
    const wantPinNorm = normalizeCompareText(wantPin);

    // CRITICAL: Do NOT click "Clear Filter" on /arrear/arrearSearch — it wipes default Division/District/Tehsil!
    await this.openArrearSearchOptions(runId);

    const serialInput = document.querySelector('input[formcontrolname="serialNo"]') as HTMLInputElement | null;
    if (serialInput && String(serialInput.value || '').trim() !== '') {
      await this.setInputValue(serialInput, '', { label: 'Serial No Filter', runId });
    }
    const propUnitInput = document.querySelector('input[formcontrolname="propertyUnit"]') as HTMLInputElement | null;
    if (propUnitInput && String(propUnitInput.value || '').trim() !== '') {
      await this.setInputValue(propUnitInput, '', { label: 'Property Unit Filter', runId });
    }

    const pinInput = document.querySelector('input[formcontrolname="pin"]') as HTMLInputElement | null;
    if (!pinInput) {
      throw new Error('Property Pin filter input ([formcontrolname="pin"]) not found on Arrear Search.');
    }
    await this.setInputValue(pinInput, wantPin, { label: 'Property Pin Filter', runId });

    const searchBtn =
      (Array.from(document.querySelectorAll('button.btn-success, button')) as HTMLButtonElement[]).find(
        (b) => normalizeCompareText(b.textContent || '') === 'search'
      ) || null;
    if (!searchBtn) {
      throw new Error('"Search" button was not found on Arrear Search.');
    }
    HiptPropertyRunner.realClick(searchBtn);
    await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 250));

    // Scroll horizontal viewport left so col-id="pin" is mounted
    const viewport = this.getAgGridHorizontalViewport();
    if (viewport && viewport.scrollLeft !== 0) {
      viewport.scrollLeft = 0;
      viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    }

    let multiRowDetectedAt = 0;
    let lastMultiCount = 0;
    const deadline = Date.now() + this.config.waitTimeoutMs;
    let matchedRow: HTMLElement | null = null;

    while (Date.now() < deadline) {
      this.checkRunActive(runId);
      const exactSingle = this.findMatchedArrearSearchRow(unit);
      if (exactSingle) {
        matchedRow = exactSingle;
        break;
      }

      const rows = Array.from(document.querySelectorAll('.ag-center-cols-container [role="row"]')) as HTMLElement[];
      const hasWantPin = rows.some((row) =>
        normalizeCompareText(row.querySelector('[col-id="pin"]')?.textContent || '').includes(wantPinNorm)
      );
      if (rows.length > 1 && hasWantPin) {
        lastMultiCount = rows.length;
        if (!multiRowDetectedAt) {
          multiRowDetectedAt = Date.now();
        } else if (Date.now() - multiRowDetectedAt >= 1500) {
          throw new Error(
            `Arrear Search for System PIN "${wantPin}" returned ${lastMultiCount} rows instead of a single unit; refusing to edit arrears.`
          );
        }
      } else {
        multiRowDetectedAt = 0;
      }

      await this.sleep(150);
    }

    if (!matchedRow) {
      if (multiRowDetectedAt) {
        throw new Error(
          `Arrear Search for System PIN "${wantPin}" returned ${lastMultiCount} rows instead of a single unit; refusing to edit arrears.`
        );
      }
      throw new Error(`Could not find a unique arrear record for System PIN "${wantPin}" on Arrear Search.`);
    }

    return matchedRow;
  }

  private findOpenEditArrearDrawer(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const panel = document.querySelector('div.offcanvas.offcanvas-end.show.arrear-edit-panel') as HTMLElement | null;
    if (panel) return panel;
    const drawers = Array.from(document.querySelectorAll('div.offcanvas.offcanvas-end.show')) as HTMLElement[];
    return (
      drawers.find(
        (d) =>
          Boolean(d.querySelector('#arrearEditTitle')) ||
          Boolean(d.querySelector('input[aria-label^="Payable for "]')) ||
          normalizeCompareText(d.querySelector('h5')?.textContent || '') === 'edit arrear'
      ) || null
    );
  }

  private async openArrearRowEditDrawer(row: HTMLElement, runId: number): Promise<HTMLElement> {
    const findToggleBtn = (): HTMLButtonElement | null => {
      const liveRow =
        row.isConnected
          ? row
          : (Array.from(document.querySelectorAll('.ag-center-cols-container [role="row"]')) as HTMLElement[])[0] || row;
      return (
        (liveRow.querySelector('[col-id="action"] button[data-action="toggle"]') as HTMLButtonElement | null) ||
        (liveRow.querySelector('button[data-action="toggle"]') as HTMLButtonElement | null) ||
        (liveRow.querySelector('[col-id="action"] button.dropdown-toggle') as HTMLButtonElement | null) ||
        null
      );
    };

    let toggleBtn = findToggleBtn();
    if (!toggleBtn) {
      // AG Grid horizontally virtualizes Paid & Action columns offscreen at <=1280px
      const viewport = this.getAgGridHorizontalViewport();
      if (viewport) {
        viewport.scrollLeft = viewport.scrollWidth || 2000;
        viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
      }
      toggleBtn = await this.waitForCondition(() => findToggleBtn(), 2500, 100, runId);
    }

    if (!toggleBtn) {
      throw new Error('Action "Menu" button (button[data-action="toggle"]) not found in Arrear Search row.');
    }

    HiptPropertyRunner.realClick(toggleBtn);

    const editItem = await this.waitForCondition(
      () => {
        const items = Array.from(
          document.querySelectorAll('button.dropdown-item, a.dropdown-item')
        ) as HTMLElement[];
        return (
          items.find(
            (item) =>
              HiptPropertyRunner.isVisible(item) &&
              normalizeCompareText(item.textContent || '') === 'edit arrear'
          ) || null
        );
      },
      5000,
      100,
      runId
    );
    if (!editItem) {
      throw new Error('"Edit Arrear" dropdown item did not appear after clicking row Menu.');
    }

    const existingToasts = new Set(this.getToastElements());
    HiptPropertyRunner.realClick(editItem);

    const drawerOrToast = await this.waitForCondition(
      () => {
        const openDrawer = this.findOpenEditArrearDrawer();
        if (openDrawer) return { kind: 'drawer' as const, drawer: openDrawer };
        const freshToasts = this.getToastElements().filter((t) => !existingToasts.has(t));
        for (const t of freshToasts) {
          const msg = String(t.textContent || '').trim();
          if (t.classList.contains('toast-error') || /error|failed|invalid/i.test(msg)) {
            return { kind: 'error' as const, msg: msg || 'Portal returned an error opening Edit Arrear.' };
          }
        }
        return null;
      },
      Math.min(this.config.waitTimeoutMs, 10000),
      120,
      runId
    );

    if (!drawerOrToast) {
      throw new Error('Edit Arrear drawer did not open in time.');
    }
    if (drawerOrToast.kind === 'error') {
      throw new Error(drawerOrToast.msg);
    }
    return drawerOrToast.drawer;
  }

  private findEditArrearYearInputs(
    drawer: Element,
    year: string
  ): { payableEl: HTMLInputElement | null; paidEl: HTMLInputElement | null } {
    const directPayable = drawer.querySelector(`input[aria-label="Payable for ${year}"]`) as HTMLInputElement | null;
    const directPaid = drawer.querySelector(`input[aria-label="Paid for ${year}"]`) as HTMLInputElement | null;
    if (directPayable || directPaid) {
      return { payableEl: directPayable, paidEl: directPaid };
    }

    const rows = Array.from(drawer.querySelectorAll('.row.align-items-center, .row')) as HTMLElement[];
    const want = normalizeCompareText(year);
    const matched = rows.find((r) => {
      if (!r.querySelector('input[placeholder="Payable"], input[placeholder="Paid"]')) return false;
      return normalizeCompareText(r.textContent || '').includes(want);
    });
    if (!matched) return { payableEl: null, paidEl: null };
    return {
      payableEl: matched.querySelector('input[placeholder="Payable"]') as HTMLInputElement | null,
      paidEl: matched.querySelector('input[placeholder="Paid"]') as HTMLInputElement | null,
    };
  }

  public verifyEditArrearDrawer(unit: HiptPropertyUnit, drawer: Element): HiptUnitAuditReport {
    const items: HiptFieldAuditItem[] = [];
    const expectedRows = this.getExpectedArrears(unit);

    for (const entry of expectedRows) {
      const { payableEl, paidEl } = this.findEditArrearYearInputs(drawer, entry.year);
      const actualPayable = payableEl ? String(payableEl.value ?? '').trim() : '';
      const actualPaid = paidEl ? String(paidEl.value ?? '').trim() : '';

      items.push({
        section: 'Property',
        field: `Edit Arrear ${entry.year} Payable`,
        controlName: `Payable for ${entry.year}`,
        expected: entry.demand,
        actual: actualPayable,
        matched: Boolean(payableEl) && HiptPropertyRunner.valuesMatchMathematically(actualPayable, entry.demand, 'number'),
        kind: 'number',
      });
      items.push({
        section: 'Property',
        field: `Edit Arrear ${entry.year} Paid`,
        controlName: `Paid for ${entry.year}`,
        expected: entry.recovery,
        actual: actualPaid,
        matched: Boolean(paidEl) && HiptPropertyRunner.valuesMatchMathematically(actualPaid, entry.recovery, 'number'),
        kind: 'number',
      });
    }

    const mismatches = items.filter((i) => !i.matched);
    return {
      passed: mismatches.length === 0,
      totalChecked: items.length,
      passedCount: items.length - mismatches.length,
      mismatches,
      items,
    };
  }

  private async fillAndVerifyEditArrearDrawer(
    unit: HiptPropertyUnit,
    drawer: Element,
    runId: number
  ): Promise<{ saveBtn: HTMLButtonElement; noChangesNeeded: boolean }> {
    const expectedRows = this.getExpectedArrears(unit);
    const preCheck = this.verifyEditArrearDrawer(unit, drawer);

    const fillMismatchedPass = async () => {
      for (const entry of expectedRows) {
        const { payableEl, paidEl } = this.findEditArrearYearInputs(drawer, entry.year);
        if (!payableEl || !paidEl) {
          throw new Error(`Edit Arrear Payable/Paid inputs missing for year "${entry.year}".`);
        }
        const curPayable = String(payableEl.value ?? '').trim();
        if (!HiptPropertyRunner.valuesMatchMathematically(curPayable, entry.demand, 'number')) {
          await this.setInputValue(payableEl, entry.demand, { label: `${entry.year} Payable`, runId });
        }
        const curPaid = String(paidEl.value ?? '').trim();
        if (!HiptPropertyRunner.valuesMatchMathematically(curPaid, entry.recovery, 'number')) {
          await this.setInputValue(paidEl, entry.recovery, { label: `${entry.year} Paid`, runId });
        }
      }
    };

    if (!preCheck.passed) {
      await fillMismatchedPass();
      await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 300));
    }

    let report = this.verifyEditArrearDrawer(unit, drawer);
    if (!report.passed) {
      this.addLog(
        `[Edit Arrear Verify] ${report.mismatches.length} mismatch(es) detected; running repair pass...`,
        'warn'
      );
      await fillMismatchedPass();
      await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 250));
      report = this.verifyEditArrearDrawer(unit, drawer);
    }

    if (!report.passed) {
      const msg = report.mismatches
        .map((m) => `${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`)
        .join('; ');
      throw new Error(`Edit Arrear verification failed: ${msg}`);
    }

    const saveBtn = (Array.from(
      drawer.querySelectorAll('button[type="submit"].btn-success, button[type="submit"]')
    ) as HTMLButtonElement[]).find((b) => /save|update/i.test(b.textContent || ''));

    if (!saveBtn) {
      throw new Error('"Save" button not found inside Edit Arrear drawer.');
    }

    if (preCheck.passed && saveBtn.disabled) {
      const closeBtn = drawer.querySelector('button.btn-close, button[aria-label="Close"]') as HTMLElement | null;
      if (closeBtn) {
        HiptPropertyRunner.realClick(closeBtn);
        await this.sleep(Math.min(Math.max(this.config.settleMs, 20), 220));
      }
      return { saveBtn, noChangesNeeded: true };
    }

    if (saveBtn.disabled) {
      throw new Error('Edit Arrear Save button stayed disabled after updating inputs.');
    }

    return { saveBtn, noChangesNeeded: false };
  }

  public async processUnitEditArrear(
    rec: HiptBulkUnitRecord,
    existingRunId?: number,
    options?: { forceAutoSave?: boolean; keepRunOpen?: boolean }
  ): Promise<'saved' | 'unchanged' | 'filled' | 'error'> {
    const ownsRun = existingRunId === undefined;
    const runId = existingRunId ?? this.beginRun();

    try {
      const curUrl = typeof window !== 'undefined' ? window.location.href : '';
      if (!isHiptArrearSearchUrl(curUrl)) {
        throw new Error('Open HIPT Arrear Search page (/main/arrear/arrearSearch) to edit arrears.');
      }

      this.setStatus(`Searching Arrear record for ${rec.unit.systemPin || 'missing'} (${rec.unitKey})...`, 'neutral');
      this.addLog(
        `Manual PIN ${rec.unitKey} [System PIN: ${rec.unit.systemPin || 'MISSING'}] — starting Edit Arrear.`,
        'info'
      );

      const matchedRow = await this.searchArrearOnArrearSearchPage(rec.unit, runId, rec.unitKey);
      const drawer = await this.openArrearRowEditDrawer(matchedRow, runId);
      const { saveBtn, noChangesNeeded } = await this.fillAndVerifyEditArrearDrawer(rec.unit, drawer, runId);

      if (noChangesNeeded) {
        this.addLog(`[Edit Arrear] ${rec.unitKey}: already matched CSV (12/12). Save skipped.`, 'success');
        rec.arrearError = undefined;
        rec.arrearNotes = 'Edit Arrear: already matched CSV (12/12)';
        if ((rec.arrearStatus || 'pending') === 'error' || (rec.arrearStatus || 'pending') === 'pending') {
          rec.arrearStatus = 'filled';
        }
        rec.arrearUpdatedAt = Date.now();
        this.saveBulkState();
        this.renderBulkQueue();
        if (ownsRun && !options?.keepRunOpen) {
          this.endRun('done', `Edit Arrear: ${rec.unitKey} already matches CSV (12/12).`, 'ok');
        }
        return 'unchanged';
      }

      this.addLog(`[Edit Arrear Verify PASS] ${rec.unitKey}: 12/12 yearly fields matched.`, 'success');
      const shouldSave = Boolean(options?.forceAutoSave || this.config.autoSaveEditArrears);
      if (!shouldSave) {
        rec.arrearError = undefined;
        rec.arrearNotes = 'Edit Arrear filled & verified (paused before Save)';
        if ((rec.arrearStatus || 'pending') === 'error' || (rec.arrearStatus || 'pending') === 'pending') {
          rec.arrearStatus = 'filled';
        }
        rec.arrearUpdatedAt = Date.now();
        this.saveBulkState();
        this.renderBulkQueue();
        if (ownsRun && !options?.keepRunOpen) {
          this.endRun(
            'done',
            `Verified 12/12 edited arrear fields for ${rec.unitKey}. Review and click Save.`,
            'ok'
          );
        }
        return 'filled';
      }

      const beforeSaveToasts = new Set(this.getToastElements());
      HiptPropertyRunner.realClick(saveBtn);

      const saveOutcome = await this.waitForCondition(
        () => {
          const freshToasts = this.getToastElements().filter((t) => !beforeSaveToasts.has(t));
          for (const t of freshToasts) {
            const msg = String(t.textContent || '').trim();
            if (t.classList.contains('toast-error') || /error|failed|invalid/i.test(msg)) {
              return { ok: false, msg: msg || 'Edit Arrear Save failed.' };
            }
            if (t.classList.contains('toast-success') || /success|updated|saved/i.test(msg)) {
              return { ok: true, msg };
            }
          }
          if (!this.findOpenEditArrearDrawer()) {
            return { ok: true, msg: 'Edit Arrear drawer closed' };
          }
          return null;
        },
        Math.min(this.config.waitTimeoutMs, 12000),
        120,
        runId
      );

      if (!saveOutcome || !saveOutcome.ok) {
        throw new Error(saveOutcome?.msg || `Timed out waiting for Edit Arrear Save confirmation on ${rec.unitKey}.`);
      }

      rec.arrearError = undefined;
      rec.arrearNotes = 'Arrears edited & saved (12/12)';
      if ((rec.arrearStatus || 'pending') === 'error' || (rec.arrearStatus || 'pending') === 'pending') {
        rec.arrearStatus = 'filled';
      }
      rec.arrearUpdatedAt = Date.now();
      this.saveBulkState();
      this.renderBulkQueue();
      if (this.linkedCsvHandle) {
        void this.writeUpdatedCsvToLinkedFile();
      }
      this.addLog(`Edit Arrear saved for ${rec.unitKey}.`, 'success');
      if (ownsRun && !options?.keepRunOpen) {
        this.endRun('done', `Arrears updated & saved for ${rec.unitKey}.`, 'ok');
      }
      return 'saved';
    } catch (err: any) {
      if (err instanceof HiptAbortedError || this.activeRunId !== runId) {
        return 'error';
      }
      rec.arrearStatus = 'error';
      rec.arrearError = err?.message || String(err);
      rec.arrearUpdatedAt = Date.now();
      this.saveBulkState();
      this.renderBulkQueue();
      if (ownsRun && !options?.keepRunOpen) {
        this.handleRunError(runId, err);
      } else {
        this.addLog(`Edit Arrear error on ${rec.unitKey}: ${rec.arrearError}`, 'error');
        this.setStatus(`Edit Arrear error (${rec.unitKey}): ${rec.arrearError}`, 'error');
      }
      return 'error';
    }
  }

  public async startBulkEditArrearCurrent(): Promise<void> {
    if (this.activeRunId) return;
    if (this.bulkState.records.length === 0) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    this.readStaticInputsIntoConfig();
    this.saveConfig();

    const typedPin = String(this.config.editArrearPin || '').trim();
    let rec: HiptBulkUnitRecord | null = null;
    if (typedPin) {
      const keyNorm = normalizeUnitKey(typedPin);
      const sysNorm = normalizeCompareText(typedPin);
      const idx = this.bulkState.records.findIndex(
        (r) =>
          normalizeUnitKey(r.unitKey) === keyNorm ||
          normalizeCompareText(r.unit?.systemPin || '') === sysNorm
      );
      if (idx < 0) {
        const msg = `PIN "${typedPin}" was not found in "${this.bulkState.fileName || 'loaded sheet'}".`;
        this.setStatus(msg, 'error');
        this.addLog(msg, 'error');
        return;
      }
      this.bulkState.activeIndex = idx;
      rec = this.bulkState.records[idx];
      this.saveBulkState();
      this.renderBulkQueue();
    } else {
      rec = this.getActiveRecord();
    }

    if (!rec) {
      this.setStatus('Select or upload a unit first.', 'warn');
      return;
    }
    if (!isValidPortalSystemPin(rec.unit?.systemPin, rec.unitKey)) {
      const msg = `Unit ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`} has no valid HIPT System PIN mapped.`;
      this.setStatus(msg, 'error');
      this.addLog(msg, 'error');
      return;
    }

    const res = await this.processUnitEditArrear(rec);
    if (typedPin && (res === 'saved' || res === 'unchanged' || res === 'filled')) {
      this.config.editArrearPin = '';
      this.saveConfig();
      this.syncInputsFromConfig();
    }
  }

  public async startAutonomousEditArrearRun(
    scope: 'errors' | 'all',
    isResume = false
  ): Promise<void> {
    if (this.activeRunId) return;
    if (this.bulkState.records.length === 0) {
      this.setStatus('Upload an Excel/CSV file first.', 'warn');
      return;
    }
    const curUrl = typeof window !== 'undefined' ? window.location.href : '';
    if (!isHiptArrearSearchUrl(curUrl)) {
      this.setAutonomousActive(false);
      this.setStatus('Open HIPT Arrear Search page (/main/arrear/arrearSearch) to edit arrears in bulk.', 'error');
      return;
    }

    this.readStaticInputsIntoConfig();
    if (!isResume) {
      this.clearEditArrearDoneSet();
    }

    if (this.findNextEditArrearIndex(scope) < 0) {
      this.setAutonomousActive(false);
      this.setStatus(
        scope === 'errors'
          ? 'No Arrear Error units with valid System PIN remain to edit.'
          : 'No eligible units with valid System PIN remain to edit.',
        'ok'
      );
      return;
    }

    this.setAutonomousActive(true);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(STORAGE_KEYS.AUTO_EDIT_ARREAR, scope);
      }
    } catch {}

    const id = this.beginRun();
    let updatedCount = 0;
    let unchangedCount = 0;
    let errorCount = 0;

    try {
      while (this.activeRunId === id && this.autonomousActive) {
        this.checkRunActive(id);
        const nextIdx = this.findNextEditArrearIndex(scope);
        if (nextIdx < 0) break;

        this.bulkState.activeIndex = nextIdx;
        const rec = this.bulkState.records[nextIdx];
        this.markEditArrearAttempted(rec.unitKey);
        this.saveBulkState();
        this.renderBulkQueue();

        const outcome = await this.processUnitEditArrear(rec, id, {
          forceAutoSave: true,
          keepRunOpen: true,
        });
        if (outcome === 'error') {
          errorCount++;
          if (this.findNextEditArrearIndex(scope) >= 0) {
            this.addLog(
              `[Edit Arrears] ${rec.unitKey} failed (${rec.arrearError || 'error'}) — marked Error. Reloading page fresh to continue...`,
              'warn'
            );
            this.reloadFreshForNextUnit();
            const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
            await this.sleep(delayMs);
            continue;
          }
          break;
        }

        if (outcome === 'unchanged') unchangedCount++;
        else updatedCount++;

        if (this.findNextEditArrearIndex(scope) >= 0) {
          const delayMs = Math.max(this.config.interUnitDelayMs ?? DEFAULT_HIPT_STATIC_CONFIG.interUnitDelayMs, 100);
          await this.sleep(delayMs);
          this.checkRunActive(id);
        }
      }

      if (this.activeRunId === id) {
        this.setAutonomousActive(false);
        this.endRun(
          updatedCount + unchangedCount > 0 || errorCount === 0 ? 'done' : 'error',
          `Edit Arrears batch finished (${updatedCount} updated, ${unchangedCount} unchanged, ${errorCount} error${errorCount === 1 ? '' : 's'}).`,
          errorCount > 0 ? 'warn' : 'ok'
        );
      }
    } catch (err: any) {
      if (err instanceof HiptAbortedError || this.activeRunId !== id) return;
      this.setAutonomousActive(false);
      this.handleRunError(id, err);
    }
  }

  private handleMarkArrearSavedAndNext(): void {
    const rec = this.getActiveRecord();
    if (!rec) return;
    this.markRecordArrearDone(rec, 'Marked Done manually');
    const next = this.findNextPendingArrearIndex();
    if (next >= 0) {
      this.bulkState.activeIndex = next;
      const nextRec = this.bulkState.records[next];
      this.setStatus(`Moved to ${nextRec.unitKey || `Row #${nextRec.rowNumbers.join(',')}`}.`, 'ok');
    } else {
      this.setStatus('All Feed=Done units have Arrear & Submit marked Done!', 'ok');
    }
    this.saveBulkState();
    this.renderBulkQueue();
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
      this.reconcileArrearsWithLedger(this.bulkState.records);
      const nextPending =
        this.bulkWorkflow === 'arrear' ? this.findNextPendingArrearIndex() : this.findNextPendingIndex();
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
    const grip = this.el('span', { text: '⋮⋮', title: 'Drag to move · Double-click to reset position' });
    grip.style.cssText = 'color: var(--mute); font-size: 12px; line-height: 1; letter-spacing: -1px; margin-right: -2px;';
    const dot = this.el('i');
    const pillText = this.el('span', { text: 'Idle' });
    this.pillTextEl = pillText;
    const pill = this.el('span', { className: 'pill' }, dot, pillText);
    const title = this.el('strong', { text: 'HIPT Property Fill' });
    const ttl = this.el('div', { className: 'ttl' }, grip, title, pill);

    const toggleBtn = this.el('button', {
      className: 'icon-btn chev',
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
    const head = this.el('div', { className: 'head', title: 'Drag to move · Click to expand · Double-click to reset position' }, ttl, icons);

    this.dragController?.destroy();
    this.dragController = makeElementDraggable({
      target: panel,
      handle: head,
      storageKey: 'autobrow_pos_hipt_hud',
      preferBottomAnchor: true,
    });

    head.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (this.dragController?.wasRecentlyDragged()) return;
      this.setOpen(!this.isOpen);
    });
    toggleBtn.addEventListener('click', () => this.setOpen(!this.isOpen));
    closeBtn.addEventListener('click', () => {
      this.closedForUrl = typeof window !== 'undefined' ? window.location.href : '';
      this.setAutonomousActive(false);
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
      } else if (this.bulkWorkflow === 'arrear') {
        this.startBulkArrearCurrent();
      } else if (this.bulkWorkflow === 'editArrear') {
        this.startBulkEditArrearCurrent();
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

    panel.append(head, topBar, this.el('div', { className: 'collapse' }, this.el('div', { className: 'collapse-in' }, body)), bar);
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
        text: 'Single mode fills static defaults or a specific Manual PIN row from your uploaded Excel/CSV. Single mode never auto-saves.',
      })
    );

    const singleFileInput = document.createElement('input');
    singleFileInput.type = 'file';
    singleFileInput.accept = '.xlsx,.xls,.csv';
    singleFileInput.hidden = true;
    singleFileInput.addEventListener('change', () => {
      const f = singleFileInput.files?.[0];
      if (f) this.handleWorkbookUpload(f);
      singleFileInput.value = '';
    });

    const pinSec = this.el('details', { className: 'sec' });
    pinSec.open = true;
    pinSec.appendChild(this.el('summary', { text: 'Fill Row by Manual PIN (No Auto-Save)' }));
    const pinFieldWrap = this.makeTextField('singleManualPin', 'Manual PIN (from uploaded Excel/CSV)', 'loadedPins');
    const pinInput = pinFieldWrap.querySelector('input') as HTMLInputElement | null;
    if (pinInput) {
      pinInput.placeholder = 'e.g. V-8-5 (blank = static defaults)';
      pinInput.addEventListener('input', () => this.renderMode());
    }
    this.singleSheetHintEl = this.el('div', { className: 'desc', text: 'No Excel/CSV loaded yet.' });
    const fillPinBtn = this.el('button', { className: 'btn primary sm', text: 'Fill PIN (No Save)', type: 'button' });
    const clearPinBtn = this.el('button', { className: 'btn secondary sm', text: 'Clear PIN', type: 'button' });
    const uploadSingleBtn = this.el('button', { className: 'btn secondary sm', text: 'Upload Excel / CSV', type: 'button' });
    fillPinBtn.addEventListener('click', () => {
      void this.startSingleFill();
    });
    clearPinBtn.addEventListener('click', () => {
      this.config.singleManualPin = '';
      this.saveConfig();
      this.syncInputsFromConfig();
      this.renderMode();
    });
    uploadSingleBtn.addEventListener('click', () => singleFileInput.click());
    pinSec.appendChild(
      this.el(
        'div',
        { className: 'stack' },
        singleFileInput,
        pinFieldWrap,
        this.singleSheetHintEl,
        this.el('div', { className: 'btn-row' }, fillPinBtn, clearPinBtn, uploadSingleBtn)
      )
    );
    pane.appendChild(pinSec);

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
        this.makeTextField('dropdownReadyDelayMs', 'Dropdown settle', undefined, 'number'),
        this.makeTextField('gapMs', 'Step gap', undefined, 'number'),
        this.makeTextField('interUnitDelayMs', 'Between units', undefined, 'number')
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
        this.reconcileArrearsWithLedger(this.bulkState.records);
        const nextPending =
          this.bulkWorkflow === 'arrear' ? this.findNextPendingArrearIndex() : this.findNextPendingIndex();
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
        this.reconcileArrearsWithLedger(this.bulkState.records);
        const nextPending =
          this.bulkWorkflow === 'arrear' ? this.findNextPendingArrearIndex() : this.findNextPendingIndex();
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

    const wfFeedBtn = this.el('button', { className: 'tab', text: 'Feed Units', type: 'button' });
    const wfArrearBtn = this.el('button', { className: 'tab', text: 'Arrears & Submit', type: 'button' });
    const wfEditArrearBtn = this.el('button', { className: 'tab', text: 'Edit Arrears', type: 'button' });
    this.wfFeedTabBtn = wfFeedBtn;
    this.wfArrearTabBtn = wfArrearBtn;
    this.wfEditArrearTabBtn = wfEditArrearBtn;
    wfFeedBtn.addEventListener('click', () => {
      if (this.phase === 'running') return;
      this.bulkWorkflow = 'feed';
      this.saveBulkWorkflow();
      this.renderMode();
      this.renderBulkQueue();
    });
    wfArrearBtn.addEventListener('click', () => {
      if (this.phase === 'running') return;
      this.bulkWorkflow = 'arrear';
      this.saveBulkWorkflow();
      this.renderMode();
      this.renderBulkQueue();
    });
    wfEditArrearBtn.addEventListener('click', () => {
      if (this.phase === 'running') return;
      this.bulkWorkflow = 'editArrear';
      this.saveBulkWorkflow();
      this.renderMode();
      this.renderBulkQueue();
    });
    const wfTabs = this.el('div', { className: 'tabs tabs-3' }, wfFeedBtn, wfArrearBtn, wfEditArrearBtn);

    const runAllBtn = this.el('button', { className: 'btn primary sm', text: 'Run All Pending', type: 'button' });
    const retryFeedErrorsBtn = this.el('button', { className: 'btn secondary sm', text: 'Retry Errors', type: 'button' });
    const verifyBtn = this.el('button', { className: 'btn secondary sm', text: 'Verify Row', type: 'button' });
    const markSavedBtn = this.el('button', { className: 'btn secondary sm', text: 'Mark Done & Next', type: 'button' });
    const runAllArrearsBtn = this.el('button', { className: 'btn primary sm', text: 'Run All Arrears', type: 'button' });
    const retryArrearErrorsBtn = this.el('button', { className: 'btn secondary sm', text: 'Retry Arrear Errors', type: 'button' });
    const submitFilledDoneBtn = this.el('button', { className: 'btn primary sm', text: 'Submit Filled/Done', type: 'button' });
    const markArrearDoneBtn = this.el('button', { className: 'btn secondary sm', text: 'Mark Arrear Done', type: 'button' });
    const editCurrentBtn = this.el('button', { className: 'btn primary sm', text: 'Edit Current / PIN', type: 'button' });
    const editErrorsBtn = this.el('button', { className: 'btn secondary sm', text: 'Edit Error Units', type: 'button' });
    const editAllBtn = this.el('button', { className: 'btn secondary sm', text: 'Edit All Units', type: 'button' });
    const exportCsvBtn = this.el('button', { className: 'btn secondary sm', text: 'Export CSV', type: 'button' });
    const exportBtn = this.el('button', { className: 'btn secondary sm', text: 'Export XLSX', type: 'button' });
    const clearBtn = this.el('button', { className: 'btn secondary sm', text: 'Clear Queue', type: 'button' });

    runAllBtn.addEventListener('click', () => {
      void this.startAutonomousBulkRun();
    });
    retryFeedErrorsBtn.addEventListener('click', () => {
      void this.retryFeedErrors();
    });
    runAllArrearsBtn.addEventListener('click', () => {
      void this.startAutonomousArrearRun();
    });
    retryArrearErrorsBtn.addEventListener('click', () => {
      void this.retryArrearErrors();
    });
    submitFilledDoneBtn.addEventListener('click', () => {
      void this.startAutonomousSubmitRun();
    });
    markArrearDoneBtn.addEventListener('click', () => this.handleMarkArrearSavedAndNext());
    editCurrentBtn.addEventListener('click', () => {
      void this.startBulkEditArrearCurrent();
    });
    editErrorsBtn.addEventListener('click', () => {
      void this.startAutonomousEditArrearRun('errors');
    });
    editAllBtn.addEventListener('click', () => {
      void this.startAutonomousEditArrearRun('all');
    });

    verifyBtn.addEventListener('click', () => {
      const rec = this.getActiveRecord();
      if (!rec) {
        this.setStatus('Select or upload a unit first.', 'warn');
        return;
      }
      const report = this.verifyFilledUnit(rec.unit);
      if (report.passed) {
        this.addLog(
          `[Verify PASS] ${rec.unitKey || `Row #${rec.rowNumbers.join(',')}`}: ${report.passedCount}/${report.totalChecked} matched.`,
          'success'
        );
        this.setStatus(`Verified ${report.passedCount}/${report.totalChecked} fields match ${rec.unitKey || 'row'}. Safe to Save!`, 'ok');
      } else {
        const msg = report.mismatches
          .map((m) => `${m.section} -> ${m.field}: expected "${m.expected}", got "${m.actual || 'empty'}"`)
          .join('; ');
        this.addLog(`[Verify FAIL] ${msg}`, 'error');
        this.setStatus(`Mismatch (${report.mismatches.length}): ${msg}`, 'error');
      }
    });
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

    const feedControls = this.el(
      'div',
      { className: 'stack' },
      groupCb,
      this.makeCheckboxField('clickAddOwner', 'Click Owner "Add" button automatically'),
      this.makeCheckboxField('clickAddOccupier', 'Click Occupier "Add" button automatically'),
      this.makeCheckboxField('autoSaveInBulk', 'Auto-click Save after filling (use with caution)'),
      (() => {
        const autoRow = this.makeCheckboxField(
          'autonomousBulkMode',
          'Autonomous batch mode (auto-save & continue all pending rows)'
        );
        const cb = autoRow.querySelector('input') as HTMLInputElement | null;
        cb?.addEventListener('change', () => {
          if (cb.checked) {
            this.config.autoSaveInBulk = true;
            this.config.clickAddOwner = true;
            this.config.clickAddOccupier = true;
            this.syncInputsFromConfig();
            this.saveConfig();
          }
          this.renderMode();
        });
        return autoRow;
      })(),
      this.el('div', { className: 'btn-row' }, runAllBtn, retryFeedErrorsBtn, verifyBtn, markSavedBtn)
    );
    this.feedControlsEl = feedControls;

    const arrearControls = this.el(
      'div',
      { className: 'stack' },
      this.el('p', {
        className: 'desc',
        text: 'Searches each unit 1-by-1 by HIPT System PIN (kept separate from Manual PIN), verifies a single row appears, fills 6-year arrears (2020-21..2025-26), and submits.',
      }),
      this.makeCheckboxField('autoSaveArrears', 'Auto-click "Add Arrear" after 12/12 verification'),
      this.makeCheckboxField('autoSubmitAfterArrear', 'Auto-Submit property after Add Arrear'),
      this.makeTextField('submitRemarks', 'Submit Remarks'),
      this.el('div', { className: 'btn-row' }, runAllArrearsBtn, retryArrearErrorsBtn, submitFilledDoneBtn, markArrearDoneBtn)
    );
    this.arrearControlsEl = arrearControls;

    const editPinFieldWrap = this.makeTextField('editArrearPin', 'Manual PIN or System PIN (blank = active row)', 'loadedPins');
    const editPinInput = editPinFieldWrap.querySelector('input') as HTMLInputElement | null;
    if (editPinInput) {
      editPinInput.placeholder = 'e.g. V-8-1 or PH-060230205010-1';
    }
    const editArrearControls = this.el(
      'div',
      { className: 'stack' },
      this.el('p', {
        className: 'desc',
        text: 'On /main/arrear/arrearSearch: edits existing 6-year arrears (2020-21..2025-26) against your CSV/Excel values. Preserves default Division/District/Tehsil filters and skips Save when already matching.',
      }),
      this.makeCheckboxField('autoSaveEditArrears', 'Auto-click "Save" after 12/12 verification'),
      editPinFieldWrap,
      this.el('div', { className: 'btn-row' }, editCurrentBtn, editErrorsBtn, editAllBtn)
    );
    this.editArrearControlsEl = editArrearControls;

    pane.append(
      fileInput,
      this.el('div', { className: 'btn-row' }, uploadBtn, linkCsvBtn, tplBtn),
      this.fileLabelEl,
      this.csvLinkLabelEl,
      this.sheetWrapEl,
      wfTabs,
      feedControls,
      arrearControls,
      editArrearControls,
      statsGrid,
      this.queueListEl,
      this.el('div', { className: 'btn-row' }, exportCsvBtn, exportBtn, clearBtn)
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
      loadedPins: Array.from(new Set(this.bulkState.records.map((r) => r.unitKey).filter(Boolean))),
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
    this.dragController?.syncBodyBudget();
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
    this.setAutonomousActive(false);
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
    const isFeed = this.bulkWorkflow === 'feed';
    const isArrear = this.bulkWorkflow === 'arrear';
    const isEditArrear = this.bulkWorkflow === 'editArrear';
    this.singleTabBtn?.classList.toggle('active', isSingle);
    this.bulkTabBtn?.classList.toggle('active', !isSingle);
    this.wfFeedTabBtn?.classList.toggle('active', isFeed);
    this.wfArrearTabBtn?.classList.toggle('active', isArrear);
    this.wfEditArrearTabBtn?.classList.toggle('active', isEditArrear);
    if (this.singlePaneEl) this.singlePaneEl.hidden = !isSingle;
    if (this.bulkPaneEl) this.bulkPaneEl.hidden = isSingle;
    if (this.feedControlsEl) this.feedControlsEl.hidden = !isFeed;
    if (this.arrearControlsEl) this.arrearControlsEl.hidden = !isArrear;
    if (this.editArrearControlsEl) this.editArrearControlsEl.hidden = !isEditArrear;
    if (this.primaryActionBtn) {
      this.primaryActionBtn.textContent = isSingle
        ? String(this.config.singleManualPin || '').trim()
          ? 'Fill PIN (No Save)'
          : 'Fill Static'
        : isEditArrear
        ? 'Edit Current'
        : isArrear
        ? this.config.autonomousBulkMode
          ? 'Run All Arrears'
          : 'Run Current Arrear'
        : this.config.autonomousBulkMode
        ? 'Run All Pending'
        : 'Fill Current Row';
    }
  }

  private renderBulkQueue(): void {
    const { fileName, sheetNames, activeSheet, records, activeIndex } = this.bulkState;
    if (this.fileLabelEl) {
      this.fileLabelEl.textContent = fileName
        ? `File: ${fileName} (${records.length} property unit${records.length === 1 ? '' : 's'})`
        : 'No spreadsheet loaded.';
    }
    if (this.singleSheetHintEl) {
      this.singleSheetHintEl.textContent = fileName
        ? `Loaded sheet: ${fileName} (${records.length} PIN${records.length === 1 ? '' : 's'})`
        : 'No Excel/CSV loaded yet.';
    }
    const loadedDl = this.datalistEls.get('loadedPins');
    if (loadedDl) {
      clearElement(loadedDl);
      const uniquePins = Array.from(new Set(records.map((r) => r.unitKey).filter(Boolean)));
      for (const pinVal of uniquePins) {
        const opt = document.createElement('option');
        opt.value = pinVal;
        loadedDl.appendChild(opt);
      }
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

    const isArrear = this.bulkWorkflow === 'arrear' || this.bulkWorkflow === 'editArrear';
    const counts: Record<string, number> = { total: records.length, pending: 0, filled: 0, saved: 0, error: 0, skipped: 0 };
    for (const r of records) {
      const st = isArrear ? r.arrearStatus || 'pending' : r.status;
      if (isArrear && st === 'submitted') {
        counts.saved++;
      } else {
        counts[st] = (counts[st] || 0) + 1;
      }
    }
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
      const pinNote = rec.unit.systemPin ? ` · SysPIN: ${rec.unit.systemPin}` : ' · No SysPIN';
      const arrSt = rec.arrearStatus || 'pending';
      const badgeGroup = this.el(
        'div',
        { className: 'badge-group' },
        this.el('span', {
          className: `badge ${rec.status}`,
          text: `F:${rec.status === 'saved' ? 'Done' : rec.status === 'skipped' ? 'Skip' : rec.status}`,
        }),
        this.el('span', {
          className: `badge ${arrSt}`,
          text: `A:${arrSt === 'submitted' ? 'Submitted' : arrSt === 'saved' ? 'Done' : arrSt === 'skipped' ? 'Skip' : arrSt}`,
        })
      );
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
            text: `${ownerSummary} (${rec.unit.owners.length}O / ${rec.unit.occupiers.length}Occ)${pinNote}`,
          })
        ),
        badgeGroup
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
