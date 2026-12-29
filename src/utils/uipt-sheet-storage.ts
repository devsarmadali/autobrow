/**
 * Pure UIPT Shared Property Sheet model, CSV parser/exporter, status merge & eligibility helpers.
 * Intentionally ZERO SheetJS (xlsx) imports so background/content bundles remain lightweight.
 */

export const UIPT_SHARED_SHEET_STORAGE_KEY = 'autobrow_uipt_shared_sheet_v1';
export const UIPT_SHARED_SHEET_REMOVED_AT_KEY = 'autobrow_uipt_shared_sheet_removed_at_v1';
export const UIPT_AUTOSYNC_JOB_STORAGE_KEY = 'autobrow_uipt_autosync_job_v1';

export interface UiptPortalFilterScope {
  localityValue?: string;
  localityText?: string;
  deliveryValue?: string;
  deliveryText?: string;
  onlyUndelivered?: boolean;
  summary?: string;
}

export interface UiptAutoSyncJob {
  jobId: string;
  stage: 'sync_issued' | 'sync_properties' | 'done' | 'error' | 'cancelled';
  startedAt: number;
  updatedAt: number;
  expiresAt: number;
  targetMonth: string;
  originUrl: string;
  progressText?: string;
  propertiesCount?: number;
  issuedCount?: number;
  filterScope?: UiptPortalFilterScope;
  stats?: UiptIssuedReconcileStats;
  error?: string;
}

export const UIPT_COL_CHALLAN_ISSUED = 'Challan Issued Status';
export const UIPT_COL_CALC_TAX = 'Calculate Tax Status';
export const UIPT_COL_CHALLAN_PRINTED = 'Challan Printed Status';

export type UiptChallanIssueStatus = '' | 'Issued' | 'Skipped' | 'Error';
export type UiptCalcTaxStatus = '' | 'Done' | 'Skipped' | 'Error';
export type UiptPrintStatus = '' | 'Printed' | 'Skipped' | 'Error';
export type UiptStatusField =
  | 'challanIssuedStatus'
  | 'calculateTaxStatus'
  | 'challanPrintedStatus';

export interface UiptSharedSheetRow {
  rowIndex: number;
  pin: string;
  propertyId?: string;
  balance: number | null;
  ownerName?: string;
  streetAddress?: string;
  challanIssuedStatus: UiptChallanIssueStatus;
  calculateTaxStatus: UiptCalcTaxStatus;
  challanPrintedStatus: UiptPrintStatus;
  challanIssuedAt?: number;
  calculateTaxAt?: number;
  challanPrintedAt?: number;
  lastNote?: string;
}

export interface UiptSharedSheetState {
  sheetId: string;
  fileName: string;
  sheetName: string;
  uploadedAt: number;
  updatedAt: number;
  headers: string[];
  baseHeaders: string[];
  pinColumnName: string;
  balanceColumnName: string;
  hasBalanceColumn: boolean;
  issuedMonthTag?: string;
  issuedSyncFileName?: string;
  issuedSyncedAt?: number;
  issuedSyncMatchedCount?: number;
  issuedSyncResetCount?: number;
  issuedSyncExternalPinsCount?: number;
  filterScope?: UiptPortalFilterScope;
  rows: UiptSharedSheetRow[];
  rawRows?: Array<Array<string | number | boolean | null>>;
}

export interface UiptIssuedSheetParsed {
  fileName: string;
  sheetName: string;
  targetMonth: string;
  totalRows: number;
  activeIssuedPins: string[];
  serialByPin: Record<string, string>;
  ignoredStatusCount: number;
  ignoredOtherMonthCount: number;
}

export interface UiptIssuedReconcileStats {
  targetMonth: string;
  fileName: string;
  totalIssuedInFile: number;
  matchedIssuedInSheet: number;
  matchedPositiveBalanceIssued: number;
  resetToPendingCount: number;
  externalPinsCount: number;
  remainingToIssueCount: number;
  ignoredStatusCount: number;
  ignoredOtherMonthCount: number;
}

export type UiptSharedSheetClientView = Omit<UiptSharedSheetState, 'rawRows'>;

function normHeader(val: unknown): string {
  return String(val ?? '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normCell(val: unknown): string {
  return String(val ?? '').replace(/\s+/g, ' ').trim();
}

function toRawPrimitive(val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return val;
  }
  return String(val);
}

/**
 * Parses balance amounts from UIPT Excel/CSV exports:
 * plain integers (12634, -549, 0), comma strings ("12,634"),
 * accounting negatives ("(549)"), or currency-prefixed values ("Rs. 1,200").
 */
export function parseUiptBalance(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  const isParenNeg = /^\(.*\)$/.test(str);
  const cleaned = str
    .replace(/^\((.*)\)$/, '$1')
    .replace(/rs\.?|pkr|,|\s+/gi, '');
  if (!cleaned || cleaned === '-' || cleaned === '+') return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  if (isParenNeg && parsed > 0) return -parsed;
  return parsed;
}

/**
 * RFC-4180 CSV parser supporting UTF-8 BOM, CRLF/LF/CR, quoted fields, and escaped double quotes.
 */
export function parseCsvToTable(csvText: string): string[][] {
  const text = String(csvText || '').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = '';
    } else if (ch === '\n') {
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field);
    rows.push(currentRow);
  }

  // Drop trailing completely empty rows
  while (
    rows.length > 0 &&
    rows[rows.length - 1].every((cell) => String(cell ?? '').trim() === '')
  ) {
    rows.pop();
  }

  return rows;
}

function normalizeChallanStatus(val: unknown): UiptChallanIssueStatus {
  const s = normHeader(val);
  if (s === 'issued' || s === 'done' || s === 'yes' || s === 'generated' || s === 'saved') {
    return 'Issued';
  }
  if (s === 'skipped' || s === 'skip') return 'Skipped';
  if (s === 'error' || s === 'failed' || s === 'fail') return 'Error';
  return '';
}

function normalizeCalcTaxStatus(val: unknown): UiptCalcTaxStatus {
  const s = normHeader(val);
  if (s === 'done' || s === 'calculated' || s === 'completed' || s === 'yes' || s === 'saved') {
    return 'Done';
  }
  if (s === 'skipped' || s === 'skip') return 'Skipped';
  if (s === 'error' || s === 'failed' || s === 'fail') return 'Error';
  return '';
}

function normalizePrintStatus(val: unknown): UiptPrintStatus {
  const s = normHeader(val);
  if (s === 'printed' || s === 'done' || s === 'yes' || s === 'completed') {
    return 'Printed';
  }
  if (s === 'skipped' || s === 'skip') return 'Skipped';
  if (s === 'error' || s === 'failed' || s === 'fail') return 'Error';
  return '';
}

function detectHeaderRowIndex(table: Array<Array<unknown>>): number {
  const limit = Math.min(table.length, 5);
  let firstNonEmpty = -1;
  for (let i = 0; i < limit; i++) {
    const row = table[i];
    if (!Array.isArray(row)) continue;
    const hasContent = row.some((c) => normCell(c) !== '');
    if (!hasContent) continue;
    if (firstNonEmpty === -1) firstNonEmpty = i;
    const hasPinLike = row.some((c) => {
      const h = normHeader(c);
      return h === 'pin' || h === 'property pin' || h === 'system pin' || h === 'unit pin';
    });
    if (hasPinLike) return i;
  }
  return firstNonEmpty;
}

function detectPinColumnIndex(
  headerRow: string[],
  dataRows: Array<Array<unknown>>
): number {
  const normHeaders = headerRow.map(normHeader);

  // 1. Exact "pin"
  let idx = normHeaders.findIndex((h) => h === 'pin');
  if (idx >= 0) return idx;

  // 2. Common PIN header variants
  idx = normHeaders.findIndex((h) =>
    ['property pin', 'system pin', 'unit pin', 'pin no', 'pin number'].includes(h)
  );
  if (idx >= 0) return idx;

  // 3. Value scan across top 20 data rows for full district-prefixed UIPT PIN pattern
  const pinPattern = /^\d{3,6}-\d{10,}/;
  const sampleLimit = Math.min(dataRows.length, 20);
  for (let col = 0; col < headerRow.length; col++) {
    let hits = 0;
    for (let r = 0; r < sampleLimit; r++) {
      const v = normCell(dataRows[r]?.[col]);
      if (pinPattern.test(v)) hits++;
    }
    if (hits >= 1 && (sampleLimit <= 2 || hits >= Math.ceil(sampleLimit * 0.4))) {
      return col;
    }
  }

  // 4. Fallback to Property ID only when no Pin column exists
  idx = normHeaders.findIndex((h) => h === 'property id' || h === 'propertyid');
  return idx;
}

function detectBalanceColumnIndex(headerRow: string[]): number {
  const normHeaders = headerRow.map(normHeader);
  const exact = normHeaders.findIndex((h) => h === 'balance');
  if (exact >= 0) return exact;
  return normHeaders.findIndex((h) =>
    [
      'net balance',
      'closing balance',
      'payable balance',
      'total balance',
      'amount due',
      'balance amount',
    ].includes(h)
  );
}

export function buildUiptSharedSheetFromTable(params: {
  fileName: string;
  sheetName?: string;
  table: Array<Array<unknown>>;
  now?: number;
}): UiptSharedSheetState {
  const now = params.now ?? Date.now();
  const table = Array.isArray(params.table) ? params.table : [];
  if (table.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  const headerRowIdx = detectHeaderRowIndex(table);
  if (headerRowIdx < 0) {
    throw new Error('No header row found in the uploaded file.');
  }

  const rawHeaderRow = (table[headerRowIdx] || []).map((c) => normCell(c));
  // Trim trailing empty header columns
  while (rawHeaderRow.length > 0 && rawHeaderRow[rawHeaderRow.length - 1] === '') {
    rawHeaderRow.pop();
  }
  if (rawHeaderRow.length === 0) {
    throw new Error('Header row contains no column names.');
  }

  const dataSlice = table.slice(headerRowIdx + 1);
  const pinIdx = detectPinColumnIndex(rawHeaderRow, dataSlice);
  if (pinIdx < 0) {
    throw new Error(
      'Could not find a "Pin" column in the uploaded sheet. Export from SearchPropertyETI (SearchPropertyRecords.xlsx) or include a "Pin" header.'
    );
  }

  const balanceIdx = detectBalanceColumnIndex(rawHeaderRow);
  const normHeaders = rawHeaderRow.map(normHeader);
  const propIdIdx = normHeaders.findIndex((h) => h === 'property id' || h === 'propertyid');
  const ownerIdx = normHeaders.findIndex((h) => h === 'owner name' || h === 'owner');
  const addressIdx = normHeaders.findIndex((h) => h === 'street address' || h === 'address');

  const issuedColIdx = normHeaders.findIndex(
    (h) => h === 'challan issued status' || h === 'challan status'
  );
  const calcColIdx = normHeaders.findIndex(
    (h) => h === 'calculate tax status' || h === 'calc tax status' || h === 'tax calculation status'
  );
  const printedColIdx = normHeaders.findIndex(
    (h) => h === 'challan printed status' || h === 'print status' || h === 'printed status'
  );

  const statusColIndices = new Set<number>(
    [issuedColIdx, calcColIdx, printedColIdx].filter((i) => i >= 0)
  );
  const keepIndices: number[] = [];
  const baseHeaders: string[] = [];
  for (let c = 0; c < rawHeaderRow.length; c++) {
    if (statusColIndices.has(c)) continue;
    keepIndices.push(c);
    baseHeaders.push(rawHeaderRow[c] || `Column ${c + 1}`);
  }

  const headers = [
    ...baseHeaders,
    UIPT_COL_CHALLAN_ISSUED,
    UIPT_COL_CALC_TAX,
    UIPT_COL_CHALLAN_PRINTED,
  ];

  const rows: UiptSharedSheetRow[] = [];
  const rawRows: Array<Array<string | number | boolean | null>> = [];

  for (let i = 0; i < dataSlice.length; i++) {
    const src = dataSlice[i];
    if (!Array.isArray(src)) continue;
    const pin = normCell(src[pinIdx]);
    if (!pin) continue;

    const balance = balanceIdx >= 0 ? parseUiptBalance(src[balanceIdx]) : null;
    const propertyId = propIdIdx >= 0 ? normCell(src[propIdIdx]) || undefined : undefined;
    const ownerName = ownerIdx >= 0 ? normCell(src[ownerIdx]) || undefined : undefined;
    const streetAddress = addressIdx >= 0 ? normCell(src[addressIdx]) || undefined : undefined;

    const challanIssuedStatus = issuedColIdx >= 0 ? normalizeChallanStatus(src[issuedColIdx]) : '';
    const calculateTaxStatus = calcColIdx >= 0 ? normalizeCalcTaxStatus(src[calcColIdx]) : '';
    const challanPrintedStatus = printedColIdx >= 0 ? normalizePrintStatus(src[printedColIdx]) : '';

    rows.push({
      rowIndex: rows.length,
      pin,
      ...(propertyId ? { propertyId } : {}),
      balance,
      ...(ownerName ? { ownerName } : {}),
      ...(streetAddress ? { streetAddress } : {}),
      challanIssuedStatus,
      calculateTaxStatus,
      challanPrintedStatus,
      ...(challanIssuedStatus === 'Issued' ? { challanIssuedAt: now } : {}),
      ...(calculateTaxStatus === 'Done' ? { calculateTaxAt: now } : {}),
      ...(challanPrintedStatus === 'Printed' ? { challanPrintedAt: now } : {}),
    });

    rawRows.push(keepIndices.map((colIdx) => toRawPrimitive(src[colIdx])));
  }

  if (rows.length === 0) {
    throw new Error('No valid PIN rows found in the uploaded sheet.');
  }

  const sheetId = `uipt_sheet_${now}_${Math.random().toString(36).slice(2, 8)}`;

  return {
    sheetId,
    fileName: String(params.fileName || 'SearchPropertyRecords.xlsx').trim(),
    sheetName: String(params.sheetName || 'Properties').trim() || 'Properties',
    uploadedAt: now,
    updatedAt: now,
    headers,
    baseHeaders,
    pinColumnName: rawHeaderRow[pinIdx] || 'Pin',
    balanceColumnName: balanceIdx >= 0 ? rawHeaderRow[balanceIdx] || 'Balance' : '',
    hasBalanceColumn: balanceIdx >= 0,
    rows,
    rawRows,
  };
}

export function toUiptSharedSheetClientView(
  sheet: UiptSharedSheetState | null | undefined
): UiptSharedSheetClientView | null {
  if (!sheet || typeof sheet !== 'object' || !Array.isArray(sheet.rows)) return null;
  const { rawRows: _ignored, ...view } = sheet;
  return view;
}

export function applyUiptSheetRowStatus(
  sheet: UiptSharedSheetState,
  update: {
    sheetId?: string;
    rowIndex?: number;
    pin: string;
    field: UiptStatusField;
    status: string;
    note?: string;
    now?: number;
  }
): UiptSharedSheetState {
  if (update.sheetId && update.sheetId !== sheet.sheetId) {
    return sheet;
  }
  const targetPin = normCell(update.pin);
  if (!targetPin) return sheet;
  const now = update.now ?? Date.now();
  let changed = false;

  const nextRows = sheet.rows.map((row) => {
    const matchesRowIndex =
      typeof update.rowIndex === 'number' &&
      row.rowIndex === update.rowIndex &&
      row.pin === targetPin;
    const matchesPin = row.pin === targetPin;
    if (!matchesRowIndex && !matchesPin) return row;

    changed = true;
    const next: UiptSharedSheetRow = { ...row };
    if (update.field === 'challanIssuedStatus') {
      next.challanIssuedStatus = normalizeChallanStatus(update.status);
      next.challanIssuedAt = now;
    } else if (update.field === 'calculateTaxStatus') {
      next.calculateTaxStatus = normalizeCalcTaxStatus(update.status);
      next.calculateTaxAt = now;
    } else if (update.field === 'challanPrintedStatus') {
      next.challanPrintedStatus = normalizePrintStatus(update.status);
      next.challanPrintedAt = now;
    }
    if (update.note !== undefined) {
      next.lastNote = String(update.note).slice(0, 300);
    }
    return next;
  });

  if (!changed) return sheet;
  return {
    ...sheet,
    rows: nextRows,
    updatedAt: now,
  };
}

export function buildExportMatrixFromUiptSheet(
  sheet: UiptSharedSheetState
): { sheetName: string; aoa: Array<Array<string | number | boolean>> } {
  const baseHeaders = Array.isArray(sheet.baseHeaders) && sheet.baseHeaders.length > 0
    ? sheet.baseHeaders
    : ['Pin', 'Property ID', 'Owner Name', 'Street Address', 'Balance'];

  const headers = [
    ...baseHeaders,
    UIPT_COL_CHALLAN_ISSUED,
    UIPT_COL_CALC_TAX,
    UIPT_COL_CHALLAN_PRINTED,
  ];

  const hasMatchingRaw =
    Array.isArray(sheet.rawRows) && sheet.rawRows.length === sheet.rows.length;

  const aoa: Array<Array<string | number | boolean>> = [headers];
  for (let i = 0; i < sheet.rows.length; i++) {
    const row = sheet.rows[i];
    let baseCells: Array<string | number | boolean>;
    if (hasMatchingRaw && Array.isArray(sheet.rawRows?.[i])) {
      const src = sheet.rawRows![i];
      baseCells = baseHeaders.map((_, colIdx) => {
        const val = src[colIdx];
        if (val === null || val === undefined) return '';
        return val;
      });
    } else {
      baseCells = baseHeaders.map((hdr) => {
        const h = normHeader(hdr);
        if (h === normHeader(sheet.pinColumnName) || h === 'pin') return row.pin;
        if (h === 'property id' || h === 'propertyid') return row.propertyId || '';
        if (h === 'owner name' || h === 'owner') return row.ownerName || '';
        if (h === 'street address' || h === 'address') return row.streetAddress || '';
        if (h === normHeader(sheet.balanceColumnName) || h === 'balance') {
          return row.balance === null ? '' : row.balance;
        }
        return '';
      });
    }

    aoa.push([
      ...baseCells,
      row.challanIssuedStatus || 'Pending',
      row.calculateTaxStatus || 'Pending',
      row.challanPrintedStatus || 'Pending',
    ]);
  }

  return {
    sheetName: sheet.sheetName || 'Properties',
    aoa,
  };
}

function escapeCsvCell(val: string | number | boolean): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvFromUiptSheet(sheet: UiptSharedSheetState): string {
  const { aoa } = buildExportMatrixFromUiptSheet(sheet);
  const lines = aoa.map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

function statusPrecedence(status: string, terminal: string): number {
  if (status === terminal) return 3;
  if (status === 'Skipped' || status === 'Error') return 2;
  return 0;
}

function pickMergedStatus<T extends string>(
  localStatus: T,
  localAt: number | undefined,
  remoteStatus: T,
  remoteAt: number | undefined,
  terminal: string
): { status: T; at?: number } {
  const lp = statusPrecedence(localStatus, terminal);
  const rp = statusPrecedence(remoteStatus, terminal);
  if (lp > rp) return { status: localStatus, at: localAt };
  if (rp > lp) return { status: remoteStatus, at: remoteAt };
  if ((remoteAt || 0) >= (localAt || 0)) return { status: remoteStatus, at: remoteAt };
  return { status: localStatus, at: localAt };
}

export function mergeUiptSharedSheets(
  local: UiptSharedSheetState | null,
  remote: UiptSharedSheetState | null,
  localRemovedAt: number = 0,
  remoteRemovedAt: number = 0,
  mergeMode: 'smart_merge' | 'replace' = 'smart_merge'
): { sheet: UiptSharedSheetState | null; removedAt: number } {
  const maxRemovedAt = Math.max(localRemovedAt || 0, remoteRemovedAt || 0);

  if (mergeMode === 'replace') {
    if (!remote || maxRemovedAt > (remote.uploadedAt || 0)) {
      return { sheet: null, removedAt: maxRemovedAt };
    }
    return { sheet: remote, removedAt: remoteRemovedAt || 0 };
  }

  const validLocal =
    local && (local.uploadedAt || 0) > maxRemovedAt ? local : null;
  const validRemote =
    remote && (remote.uploadedAt || 0) > maxRemovedAt ? remote : null;

  if (!validLocal && !validRemote) {
    return { sheet: null, removedAt: maxRemovedAt };
  }
  if (validLocal && !validRemote) {
    return { sheet: validLocal, removedAt: maxRemovedAt };
  }
  if (!validLocal && validRemote) {
    return { sheet: validRemote, removedAt: maxRemovedAt };
  }

  const lSheet = validLocal!;
  const rSheet = validRemote!;

  // Different uploaded files: newer upload cleanly replaces the older sheet.
  if (lSheet.sheetId !== rSheet.sheetId) {
    return (rSheet.uploadedAt || 0) >= (lSheet.uploadedAt || 0)
      ? { sheet: rSheet, removedAt: maxRemovedAt }
      : { sheet: lSheet, removedAt: maxRemovedAt };
  }

  // Same sheet: reconciliation-aware smart merge so a newer monthly Issued PT5 sync
  // supersedes stale previous-month 'Issued'/'Printed' marks without dropping post-sync progress.
  const lSyncAt = lSheet.issuedSyncedAt || 0;
  const rSyncAt = rSheet.issuedSyncedAt || 0;
  const newerSyncAt = Math.max(lSyncAt, rSyncAt);
  const olderSide = lSyncAt > rSyncAt ? 'remote' : rSyncAt > lSyncAt ? 'local' : null;

  const rByKey = new Map<string, UiptSharedSheetRow>();
  for (const r of rSheet.rows) {
    rByKey.set(`${r.rowIndex}::${r.pin}`, r);
  }
  const mergedRows = lSheet.rows.map((lRow) => {
    const rRow = rByKey.get(`${lRow.rowIndex}::${lRow.pin}`);
    if (!rRow) return lRow;

    const lIssuedStatus =
      olderSide === 'local' && (lRow.challanIssuedAt || 0) < newerSyncAt
        ? ('' as UiptChallanIssueStatus)
        : lRow.challanIssuedStatus;
    const lIssuedAt =
      olderSide === 'local' && (lRow.challanIssuedAt || 0) < newerSyncAt
        ? undefined
        : lRow.challanIssuedAt;
    const rIssuedStatus =
      olderSide === 'remote' && (rRow.challanIssuedAt || 0) < newerSyncAt
        ? ('' as UiptChallanIssueStatus)
        : rRow.challanIssuedStatus;
    const rIssuedAt =
      olderSide === 'remote' && (rRow.challanIssuedAt || 0) < newerSyncAt
        ? undefined
        : rRow.challanIssuedAt;

    const lPrintedStatus =
      olderSide === 'local' && (lRow.challanPrintedAt || 0) < newerSyncAt
        ? ('' as UiptPrintStatus)
        : lRow.challanPrintedStatus;
    const lPrintedAt =
      olderSide === 'local' && (lRow.challanPrintedAt || 0) < newerSyncAt
        ? undefined
        : lRow.challanPrintedAt;
    const rPrintedStatus =
      olderSide === 'remote' && (rRow.challanPrintedAt || 0) < newerSyncAt
        ? ('' as UiptPrintStatus)
        : rRow.challanPrintedStatus;
    const rPrintedAt =
      olderSide === 'remote' && (rRow.challanPrintedAt || 0) < newerSyncAt
        ? undefined
        : rRow.challanPrintedAt;

    const issued = pickMergedStatus(
      lIssuedStatus,
      lIssuedAt,
      rIssuedStatus,
      rIssuedAt,
      'Issued'
    );
    const calc = pickMergedStatus(
      lRow.calculateTaxStatus,
      lRow.calculateTaxAt,
      rRow.calculateTaxStatus,
      rRow.calculateTaxAt,
      'Done'
    );
    const printed = pickMergedStatus(
      lPrintedStatus,
      lPrintedAt,
      rPrintedStatus,
      rPrintedAt,
      'Printed'
    );

    return {
      ...lRow,
      challanIssuedStatus: issued.status,
      challanIssuedAt: issued.at,
      calculateTaxStatus: calc.status,
      calculateTaxAt: calc.at,
      challanPrintedStatus: printed.status,
      challanPrintedAt: printed.at,
      lastNote:
        (rRow.challanIssuedAt || rRow.calculateTaxAt || rRow.challanPrintedAt || 0) >=
        (lRow.challanIssuedAt || lRow.calculateTaxAt || lRow.challanPrintedAt || 0)
          ? rRow.lastNote || lRow.lastNote
          : lRow.lastNote || rRow.lastNote,
    };
  });

  const baseMeta =
    newerSyncAt > 0
      ? rSyncAt >= lSyncAt
        ? rSheet
        : lSheet
      : rSheet.updatedAt >= lSheet.updatedAt
      ? rSheet
      : lSheet;

  const rawRows =
    Array.isArray(lSheet.rawRows) && lSheet.rawRows.length === mergedRows.length
      ? lSheet.rawRows
      : Array.isArray(rSheet.rawRows) && rSheet.rawRows.length === mergedRows.length
      ? rSheet.rawRows
      : undefined;

  return {
    sheet: {
      ...baseMeta,
      rows: mergedRows,
      updatedAt: Math.max(lSheet.updatedAt || 0, rSheet.updatedAt || 0),
      ...(rawRows ? { rawRows } : {}),
    },
    removedAt: maxRemovedAt,
  };
}

export function getEligibleUiptChallanRows(
  sheet: UiptSharedSheetState | UiptSharedSheetClientView,
  opts?: { includeSkippedOrError?: boolean }
): UiptSharedSheetRow[] {
  const includeRetry = Boolean(opts?.includeSkippedOrError);
  return sheet.rows.filter((row) => {
    const balanceOk = !sheet.hasBalanceColumn || (row.balance !== null && row.balance > 0);
    if (!balanceOk) return false;
    if (row.challanIssuedStatus === 'Issued') return false;
    if (!includeRetry && row.challanIssuedStatus !== '') return false;
    return true;
  });
}

export function getEligibleUiptCalcTaxRows(
  sheet: UiptSharedSheetState | UiptSharedSheetClientView,
  opts?: { onlyPositiveBalance?: boolean; includeSkippedOrError?: boolean }
): UiptSharedSheetRow[] {
  const onlyPos = Boolean(opts?.onlyPositiveBalance);
  const includeRetry = Boolean(opts?.includeSkippedOrError);
  return sheet.rows.filter((row) => {
    if (onlyPos && sheet.hasBalanceColumn && !(row.balance !== null && row.balance > 0)) {
      return false;
    }
    if (row.calculateTaxStatus === 'Done') return false;
    if (!includeRetry && row.calculateTaxStatus !== '') return false;
    return true;
  });
}

export function getEligibleUiptPrintRows(
  sheet: UiptSharedSheetState | UiptSharedSheetClientView,
  opts?: { onlyIssued?: boolean; includeSkippedOrError?: boolean }
): UiptSharedSheetRow[] {
  const onlyIssued = opts?.onlyIssued !== false;
  const includeRetry = Boolean(opts?.includeSkippedOrError);
  return sheet.rows.filter((row) => {
    if (onlyIssued && row.challanIssuedStatus !== 'Issued') return false;
    if (row.challanPrintedStatus === 'Printed') return false;
    if (!includeRetry && row.challanPrintedStatus !== '') return false;
    return true;
  });
}

export function getCurrentYearMonth(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Parses UIPT portal/Excel date values into 'YYYY-MM':
 * - dd-MM-yyyy (PT10_Issued_Search.xlsx Issue Date, e.g. "24-12-2026")
 * - dd/MM/yyyy (Due Date / grid display, e.g. "31/12/2026")
 * - yyyy-MM-dd / yyyy/MM/dd
 * - Excel serial date numbers (epoch 1899-12-30 UTC)
 */
export function parseUiptPortalDateMonth(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) {
    if (!isNaN(raw.getTime())) {
      return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}`;
    }
    return null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const excelEpochMs = Date.UTC(1899, 11, 30);
    const dt = new Date(excelEpochMs + Math.round(raw) * 86_400_000);
    if (!isNaN(dt.getTime())) {
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    }
    return null;
  }
  const s = String(raw).trim();
  if (!s) return null;

  // ASP.NET MVC JSON date: /Date(1798070400000)/ or /Date(1798070400000+0500)/
  let m = s.match(/^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/i);
  if (m) {
    const ms = Number(m[1]);
    if (Number.isFinite(ms)) {
      const dt = new Date(ms);
      if (!isNaN(dt.getTime())) {
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      }
    }
    return null;
  }

  // dd-MM-yyyy or dd/MM/yyyy (optionally with trailing time)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\b|\s|$)/);
  if (m) {
    const month = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  // yyyy-MM-dd or yyyy/MM/dd
  m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b|\s|T|$)/);
  if (m) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

/**
 * Detects a PT10_Issued_Search.xlsx / .csv table (has PT5Serial or Issue Date + Status, no Balance column).
 */
export function isIssuedPt10Table(table: Array<Array<unknown>>): boolean {
  const limit = Math.min(Array.isArray(table) ? table.length : 0, 5);
  for (let i = 0; i < limit; i++) {
    const row = table[i];
    if (!Array.isArray(row)) continue;
    const headers = row.map(normHeader);
    const hasBalance = headers.some((h) => h === 'balance');
    if (hasBalance) return false;
    const hasPt5Serial = headers.some(
      (h) => h === 'pt5serial' || h === 'pt5 serial' || h === 'pt10serial' || h === 'pt10 serial'
    );
    const hasIssueDate = headers.some((h) => h === 'issue date' || h === 'issuedate');
    const hasStatus = headers.some((h) => h === 'status');
    if (hasPt5Serial || (hasIssueDate && hasStatus)) return true;
  }
  return false;
}

export function parseUiptIssuedTable(params: {
  fileName: string;
  sheetName?: string;
  table: Array<Array<unknown>>;
  targetMonth?: string;
  ignoreMonthFilter?: boolean;
  now?: number;
}): UiptIssuedSheetParsed {
  const now = params.now ?? Date.now();
  const targetMonth = (params.targetMonth || getCurrentYearMonth(new Date(now))).trim();
  const table = Array.isArray(params.table) ? params.table : [];
  if (table.length === 0) {
    throw new Error('The uploaded Issued PT5 file is empty.');
  }

  const headerRowIdx = detectHeaderRowIndex(table);
  if (headerRowIdx < 0) {
    throw new Error('No header row found in the Issued PT5 file.');
  }

  const rawHeaderRow = (table[headerRowIdx] || []).map((c) => normCell(c));
  const dataSlice = table.slice(headerRowIdx + 1);
  const pinIdx = detectPinColumnIndex(rawHeaderRow, dataSlice);
  if (pinIdx < 0) {
    throw new Error(
      'Could not find a "PIN" column in the Issued PT5 file. Export from SearchIssuedPT10 (PT10_Issued_Search.xlsx).'
    );
  }

  const normHeaders = rawHeaderRow.map(normHeader);
  const statusIdx = normHeaders.findIndex((h) => h === 'status');
  const issueDateIdx = normHeaders.findIndex((h) => h === 'issue date' || h === 'issuedate');
  const serialIdx = normHeaders.findIndex(
    (h) => h === 'pt5serial' || h === 'pt5 serial' || h === 'pt10serial' || h === 'pt10 serial'
  );

  const pinSet = new Set<string>();
  const serialByPin: Record<string, string> = {};
  let totalRows = 0;
  let ignoredStatusCount = 0;
  let ignoredOtherMonthCount = 0;

  for (let i = 0; i < dataSlice.length; i++) {
    const src = dataSlice[i];
    if (!Array.isArray(src)) continue;
    const pin = normCell(src[pinIdx]);
    if (!pin) continue;
    totalRows++;

    if (statusIdx >= 0) {
      const st = normHeader(src[statusIdx]);
      if (st !== 'issued' && st !== 'pmti') {
        ignoredStatusCount++;
        continue;
      }
    }

    if (issueDateIdx >= 0 && !params.ignoreMonthFilter) {
      const rowMonth = parseUiptPortalDateMonth(src[issueDateIdx]);
      if (rowMonth && rowMonth !== targetMonth) {
        ignoredOtherMonthCount++;
        continue;
      }
    }

    pinSet.add(pin);
    if (serialIdx >= 0) {
      const ser = normCell(src[serialIdx]);
      if (ser) serialByPin[pin] = ser;
    }
  }

  return {
    fileName: String(params.fileName || 'PT10_Issued_Search.xlsx').trim(),
    sheetName: String(params.sheetName || 'PT10_Issued_List').trim() || 'PT10_Issued_List',
    targetMonth,
    totalRows,
    activeIssuedPins: Array.from(pinSet),
    serialByPin,
    ignoredStatusCount,
    ignoredOtherMonthCount,
  };
}

/**
 * Reconciles the master SearchPropertyRecords sheet against the active current-month Issued PT5 list:
 * - PINs present in activeIssuedPins are marked 'Issued'
 * - PINs absent from activeIssuedPins have expired/cancelled/unissued challans reset to Pending ('')
 *   (and their stale Challan Printed Status is cleared so newly issued challans print fresh).
 */
export function reconcileUiptSheetWithIssuedPins(
  sheet: UiptSharedSheetState,
  issued: UiptIssuedSheetParsed,
  now: number = Date.now()
): { sheet: UiptSharedSheetState; stats: UiptIssuedReconcileStats } {
  const issuedSet = new Set(issued.activeIssuedPins);
  const sheetPinSet = new Set<string>();
  let matchedIssuedInSheet = 0;
  let matchedPositiveBalanceIssued = 0;
  let resetToPendingCount = 0;

  const nextRows: UiptSharedSheetRow[] = sheet.rows.map((row) => {
    sheetPinSet.add(row.pin);
    if (issuedSet.has(row.pin)) {
      matchedIssuedInSheet++;
      if (!sheet.hasBalanceColumn || (row.balance !== null && row.balance > 0)) {
        matchedPositiveBalanceIssued++;
      }
      const serial = issued.serialByPin[row.pin];
      return {
        ...row,
        challanIssuedStatus: 'Issued',
        challanIssuedAt: now,
        lastNote: serial
          ? `Issued (${issued.targetMonth} · ${serial})`
          : `Issued (${issued.targetMonth})`,
      };
    }

    if (row.challanIssuedStatus === 'Issued') {
      resetToPendingCount++;
    }
    return {
      ...row,
      challanIssuedStatus: '',
      challanIssuedAt: undefined,
      challanPrintedStatus: '',
      challanPrintedAt: undefined,
    };
  });

  let externalPinsCount = 0;
  for (const pin of issuedSet) {
    if (!sheetPinSet.has(pin)) externalPinsCount++;
  }

  const nextSheet: UiptSharedSheetState = {
    ...sheet,
    issuedMonthTag: issued.targetMonth,
    issuedSyncFileName: issued.fileName,
    issuedSyncedAt: now,
    issuedSyncMatchedCount: matchedIssuedInSheet,
    issuedSyncResetCount: resetToPendingCount,
    issuedSyncExternalPinsCount: externalPinsCount,
    rows: nextRows,
    updatedAt: now,
  };

  const remainingToIssueCount = getEligibleUiptChallanRows(nextSheet, {
    includeSkippedOrError: false,
  }).length;

  return {
    sheet: nextSheet,
    stats: {
      targetMonth: issued.targetMonth,
      fileName: issued.fileName,
      totalIssuedInFile: issued.activeIssuedPins.length,
      matchedIssuedInSheet,
      matchedPositiveBalanceIssued,
      resetToPendingCount,
      externalPinsCount,
      remainingToIssueCount,
      ignoredStatusCount: issued.ignoredStatusCount,
      ignoredOtherMonthCount: issued.ignoredOtherMonthCount,
    },
  };
}

function toPortalCell(val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(
      val.getDate()
    ).padStart(2, '0')}`;
  }
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return val;
  }
  return String(val);
}

/**
 * Converts live Kendo #grid.dataSource records from POST /Property/GetProperty
 * into the exact 14-column SearchPropertyRecords.xlsx table format.
 */
export function buildTableFromPortalPropertyRecords(
  records: Array<Record<string, unknown>>
): Array<Array<string | number | boolean | null>> {
  const headers: Array<string | number | boolean | null> = [
    'Property ID',
    'Pin',
    'Circle Name',
    'Total Land Area',
    'Total Covered Area',
    'Owner Name',
    'Existing Serial',
    'Existing Code',
    'Street Address',
    'Property Type',
    'Calculated Tax',
    'Taxable',
    'Paid Amount',
    'Balance',
  ];
  const rows: Array<Array<string | number | boolean | null>> = [headers];
  const list = Array.isArray(records) ? records : [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r || typeof r !== 'object') continue;
    rows.push([
      toPortalCell(r.Pro_id ?? r.PropertyId ?? r.Id ?? ''),
      toPortalCell(r.Pin ?? r.pin ?? ''),
      toPortalCell(r.circlename ?? r.CircleName ?? ''),
      toPortalCell(r.Total_Land_Area ?? r.TotalLandArea ?? ''),
      toPortalCell(r.Total_Covered_Area ?? r.TotalCoveredArea ?? ''),
      toPortalCell(r.OwnerName ?? r.Name ?? r.owner ?? ''),
      toPortalCell(r.Existing_serial ?? r.ExistingSerial ?? ''),
      toPortalCell(r.Existing_code ?? r.ExistingCode ?? ''),
      toPortalCell(r.Street_Address ?? r.StreetAddress ?? r.Address ?? ''),
      toPortalCell(r.PropertyType ?? ''),
      toPortalCell(r.CalculatedTax ?? r.Calculated_Total_Tax ?? ''),
      toPortalCell(r.Taxable ?? ''),
      toPortalCell(r.PaidAmount ?? ''),
      toPortalCell(r.Balance ?? ''),
    ]);
  }
  return rows;
}

/**
 * Converts live Kendo #grid.dataSource records from POST /PT10/GetIssuedPT10
 * into the exact 15-column PT10_Issued_Search.xlsx table format.
 */
export function buildTableFromPortalIssuedRecords(
  records: Array<Record<string, unknown>>
): Array<Array<string | number | boolean | null>> {
  const headers: Array<string | number | boolean | null> = [
    'PIN',
    'PT5Serial',
    'Rating Area Name',
    'Circle Name',
    'Locality Name',
    'Address',
    'Existing Serial',
    'Owner Name',
    'Report Type',
    'Status',
    'Delivery Status',
    'Year',
    'Issue Date',
    'Due Date',
    'Amount',
  ];
  const rows: Array<Array<string | number | boolean | null>> = [headers];
  const list = Array.isArray(records) ? records : [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r || typeof r !== 'object') continue;
    rows.push([
      toPortalCell(r.pin ?? r.Pin ?? r.PIN ?? ''),
      toPortalCell(r.PT10Serial ?? r.PT5Serial ?? ''),
      toPortalCell(r.rating_area ?? ''),
      toPortalCell(r.circle_name ?? ''),
      toPortalCell(r.locality ?? ''),
      toPortalCell(r.Address ?? ''),
      toPortalCell(r.Existing_serial ?? ''),
      toPortalCell(r.owner ?? ''),
      toPortalCell(r.PaymentType ?? ''),
      toPortalCell(r.Status ?? 'Issued'),
      toPortalCell(r.DStatus ?? ''),
      toPortalCell(r.Year ?? ''),
      toPortalCell(r.IssueDate ?? r.Date ?? ''),
      toPortalCell(r.DueDate ?? ''),
      toPortalCell(r.Tax ?? ''),
    ]);
  }
  return rows;
}

/**
 * Preserves per-PIN progress (Calc Tax, Issued, Printed, notes) when re-syncing
 * fresh SearchProperty rows mid-month from the live portal.
 */
export function preserveUiptSheetProgressByPin(
  nextSheet: UiptSharedSheetState,
  previousSheet: UiptSharedSheetState | null | undefined
): UiptSharedSheetState {
  if (!previousSheet || !Array.isArray(previousSheet.rows) || previousSheet.rows.length === 0) {
    return nextSheet;
  }
  const prevByPin = new Map<string, UiptSharedSheetRow>();
  for (const r of previousSheet.rows) {
    if (r && r.pin) prevByPin.set(r.pin, r);
  }
  const mergedRows = nextSheet.rows.map((row) => {
    const prev = prevByPin.get(row.pin);
    if (!prev) return row;
    return {
      ...row,
      challanIssuedStatus: row.challanIssuedStatus || prev.challanIssuedStatus,
      challanIssuedAt: row.challanIssuedAt ?? prev.challanIssuedAt,
      calculateTaxStatus: row.calculateTaxStatus || prev.calculateTaxStatus,
      calculateTaxAt: row.calculateTaxAt ?? prev.calculateTaxAt,
      challanPrintedStatus: row.challanPrintedStatus || prev.challanPrintedStatus,
      challanPrintedAt: row.challanPrintedAt ?? prev.challanPrintedAt,
      ...(row.lastNote || prev.lastNote ? { lastNote: row.lastNote || prev.lastNote } : {}),
    };
  });
  return {
    ...nextSheet,
    ...(previousSheet.issuedMonthTag ? { issuedMonthTag: previousSheet.issuedMonthTag } : {}),
    ...(previousSheet.issuedSyncFileName
      ? { issuedSyncFileName: previousSheet.issuedSyncFileName }
      : {}),
    ...(previousSheet.issuedSyncedAt ? { issuedSyncedAt: previousSheet.issuedSyncedAt } : {}),
    ...(typeof previousSheet.issuedSyncMatchedCount === 'number'
      ? { issuedSyncMatchedCount: previousSheet.issuedSyncMatchedCount }
      : {}),
    ...(typeof previousSheet.issuedSyncResetCount === 'number'
      ? { issuedSyncResetCount: previousSheet.issuedSyncResetCount }
      : {}),
    ...(typeof previousSheet.issuedSyncExternalPinsCount === 'number'
      ? { issuedSyncExternalPinsCount: previousSheet.issuedSyncExternalPinsCount }
      : {}),
    rows: mergedRows,
  };
}

export interface UiptSerialFallbackPin {
  pin: string;
  serial: string;
  billType?: string;
  billTypeShort?: string;
}

export interface UiptSerialRangeBatch {
  index: number;
  kind?: 'range' | 'pin-fallback';
  startSerial: number;
  endSerial: number;
  count: number;
  oversized: boolean;
  status: 'pending' | 'done' | 'error';
  billType?: string;
  billTypeShort?: string;
  suffixedCount?: number;
  fallbackPins?: UiptSerialFallbackPin[];
  note?: string;
}

export interface UiptSerialRangePlanResult {
  batches: UiptSerialRangeBatch[];
  totalRecords: number;
  totalNumbered: number;
  suffixedCount: number;
  unnumberedCount: number;
  fallbackPins: UiptSerialFallbackPin[];
  maxBatchSize: number;
}

export interface UiptTypeWiseSerialRangeSummary {
  billType: string;
  billTypeShort: string;
  totalRecords: number;
  totalNumbered: number;
  suffixedCount: number;
  unnumberedCount: number;
  fallbackPinCount: number;
  batchCount: number;
}

export interface UiptTypeWiseSerialRangePlanResult {
  batches: UiptSerialRangeBatch[];
  byType: UiptTypeWiseSerialRangeSummary[];
  totalRecords: number;
  totalNumbered: number;
  suffixedCount: number;
  unnumberedCount: number;
  fallbackPins: UiptSerialFallbackPin[];
  maxBatchSize: number;
}

export function getUiptBillTypeShortLabel(billType: string): string {
  const s = String(billType || '').trim().toLowerCase();
  if (s.includes('combined')) return 'Combined';
  if (s.includes('arrear')) return 'Arrears';
  return 'Current';
}

/**
 * Extracts the leading integer serial bucket used by the portal's #txtStart / #txtEnd
 * range filter (verified live: 1926..1926 includes suffixed serials like "1926/2").
 */
export function parseUiptSerialBucket(
  rawValue: unknown
): { serial: number; isSuffixed: boolean; raw: string } | null {
  const raw = String(rawValue ?? '').trim();
  const match = raw.match(/^(\d+)(.*)$/);
  if (!match) return null;
  const serial = parseInt(match[1], 10);
  if (!Number.isSafeInteger(serial)) return null;
  return { serial, isSuffixed: match[2].trim().length > 0, raw };
}

/**
 * Groups records by leading integer Existing_serial (including suffixed serials like
 * 304/E, 288/1, 1926/2), sorts ascending, and greedily packs consecutive buckets into
 * strictly disjoint <= maxBatchSize (clamped 1..50) ranges. Purely non-numeric / blank
 * serials with a PIN are collected in fallbackPins so zero units are missed.
 */
export function computeUiptSerialRangeBatches(
  records: Array<Record<string, unknown>>,
  maxBatchSize = 50
): UiptSerialRangePlanResult {
  const limit = Math.max(1, Math.min(50, Math.floor(Number(maxBatchSize) || 50)));
  const list = Array.isArray(records) ? records : [];
  const countsBySerial = new Map<number, number>();
  const suffixedBySerial = new Map<number, number>();
  const fallbackPins: UiptSerialFallbackPin[] = [];
  const seenFallbackKeys = new Set<string>();
  let totalNumbered = 0;
  let suffixedCount = 0;
  let unnumberedCount = 0;

  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const rawVal = r?.Existing_serial ?? r?.ExistingSerial ?? r?.['Existing Serial'] ?? '';
    const parsed = parseUiptSerialBucket(rawVal);
    if (!parsed) {
      unnumberedCount++;
      const pin = String(r?.pin ?? r?.Pin ?? r?.PIN ?? '').trim();
      const rawSerial = String(rawVal ?? '').trim();
      if (pin) {
        const key = `${pin}::${rawSerial}`;
        if (!seenFallbackKeys.has(key)) {
          seenFallbackKeys.add(key);
          fallbackPins.push({ pin, serial: rawSerial });
        }
      }
      continue;
    }
    countsBySerial.set(parsed.serial, (countsBySerial.get(parsed.serial) || 0) + 1);
    totalNumbered++;
    if (parsed.isSuffixed) {
      suffixedBySerial.set(parsed.serial, (suffixedBySerial.get(parsed.serial) || 0) + 1);
      suffixedCount++;
    }
  }

  const sortedSerials = Array.from(countsBySerial.keys()).sort((a, b) => a - b);
  const batches: UiptSerialRangeBatch[] = [];
  let current: UiptSerialRangeBatch | null = null;

  for (let i = 0; i < sortedSerials.length; i++) {
    const serial = sortedSerials[i];
    const cnt = countsBySerial.get(serial) || 0;
    const suf = suffixedBySerial.get(serial) || 0;
    if (current && !current.oversized && current.count + cnt <= limit) {
      current.endSerial = serial;
      current.count += cnt;
      current.suffixedCount = (current.suffixedCount || 0) + suf;
    } else {
      current = {
        index: batches.length + 1,
        kind: 'range',
        startSerial: serial,
        endSerial: serial,
        count: cnt,
        oversized: cnt > limit,
        suffixedCount: suf,
        status: 'pending',
      };
      batches.push(current);
    }
  }

  return {
    batches,
    totalRecords: list.length,
    totalNumbered,
    suffixedCount,
    unnumberedCount,
    fallbackPins,
    maxBatchSize: limit,
  };
}

/**
 * Computes strictly disjoint <= maxBatchSize serial ranges separately for each challan type
 * so overlapping Existing_serial numbers across Current / Combined / Arrears never mix.
 * Appends a pin-fallback batch per type whenever non-numeric/blank serial rows have PINs.
 */
export function computeUiptTypeWiseSerialRangeBatches(
  groups: Array<{ billType: string; records: Array<Record<string, unknown>> }>,
  maxBatchSize = 50
): UiptTypeWiseSerialRangePlanResult {
  const limit = Math.max(1, Math.min(50, Math.floor(Number(maxBatchSize) || 50)));
  const list = Array.isArray(groups) ? groups : [];
  const batches: UiptSerialRangeBatch[] = [];
  const byType: UiptTypeWiseSerialRangeSummary[] = [];
  const fallbackPins: UiptSerialFallbackPin[] = [];
  let totalRecords = 0;
  let totalNumbered = 0;
  let suffixedCount = 0;
  let unnumberedCount = 0;

  for (let i = 0; i < list.length; i++) {
    const group = list[i];
    if (!group || !group.billType) continue;
    const billTypeShort = getUiptBillTypeShortLabel(group.billType);
    const res = computeUiptSerialRangeBatches(group.records, limit);
    totalRecords += res.totalRecords;
    totalNumbered += res.totalNumbered;
    suffixedCount += res.suffixedCount;
    unnumberedCount += res.unnumberedCount;

    let typeBatchCount = 0;
    for (let j = 0; j < res.batches.length; j++) {
      batches.push({
        ...res.batches[j],
        index: batches.length + 1,
        billType: group.billType,
        billTypeShort,
      });
      typeBatchCount++;
    }

    if (res.fallbackPins.length > 0) {
      const taggedFallback = res.fallbackPins.map((fp) => ({
        ...fp,
        billType: group.billType,
        billTypeShort,
      }));
      fallbackPins.push(...taggedFallback);
      batches.push({
        index: batches.length + 1,
        kind: 'pin-fallback',
        startSerial: 0,
        endSerial: 0,
        count: taggedFallback.length,
        oversized: false,
        status: 'pending',
        billType: group.billType,
        billTypeShort,
        fallbackPins: taggedFallback,
      });
      typeBatchCount++;
    }

    byType.push({
      billType: group.billType,
      billTypeShort,
      totalRecords: res.totalRecords,
      totalNumbered: res.totalNumbered,
      suffixedCount: res.suffixedCount,
      unnumberedCount: res.unnumberedCount,
      fallbackPinCount: res.fallbackPins.length,
      batchCount: typeBatchCount,
    });
  }

  return {
    batches,
    byType,
    totalRecords,
    totalNumbered,
    suffixedCount,
    unnumberedCount,
    fallbackPins,
    maxBatchSize: limit,
  };
}
