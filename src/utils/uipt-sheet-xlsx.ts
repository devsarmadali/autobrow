import type * as XLSXTypes from 'xlsx';
// @ts-ignore Pre-minified SheetJS mini bundle avoids pulling legacy format writers & codepages
import * as XLSXMini from 'xlsx/dist/xlsx.mini.min.js';
import {
  buildExportMatrixFromUiptSheet,
  buildUiptSharedSheetFromTable,
  isIssuedPt10Table,
  parseUiptIssuedTable,
  UiptIssuedSheetParsed,
  UiptSharedSheetState,
} from './uipt-sheet-storage';

const XLSX: typeof XLSXTypes = ((XLSXMini as any)?.default || XLSXMini) as typeof XLSXTypes;

export function readUiptWorkbookTable(bytes: Uint8Array): {
  sheetName: string;
  table: Array<Array<unknown>>;
  isIssuedPt10: boolean;
} {
  const wb = XLSX.read(bytes, { type: 'array', cellDates: false });
  const firstSheetName = wb.SheetNames?.[0];
  if (!firstSheetName || !wb.Sheets[firstSheetName]) {
    throw new Error('The Excel workbook contains no sheets.');
  }
  const ws = wb.Sheets[firstSheetName];
  const table = XLSX.utils.sheet_to_json(ws, {
    header: 1,
    defval: '',
    raw: true,
  }) as Array<Array<unknown>>;
  return {
    sheetName: firstSheetName,
    table,
    isIssuedPt10: isIssuedPt10Table(table),
  };
}

/**
 * Parses an uploaded .xlsx / .xls workbook's first (single) sheet into a UiptSharedSheetState.
 */
export function parseUiptWorkbookBytes(
  bytes: Uint8Array,
  fileName: string,
  now?: number
): UiptSharedSheetState {
  const { sheetName, table } = readUiptWorkbookTable(bytes);
  return buildUiptSharedSheetFromTable({
    fileName,
    sheetName,
    table,
    now,
  });
}

/**
 * Parses an uploaded PT10_Issued_Search.xlsx / .xls workbook strictly keeping
 * Status === 'Issued' rows matching targetMonth ('YYYY-MM').
 */
export function parseUiptIssuedWorkbookBytes(
  bytes: Uint8Array,
  fileName: string,
  targetMonth?: string,
  now?: number
): UiptIssuedSheetParsed {
  const { sheetName, table } = readUiptWorkbookTable(bytes);
  return parseUiptIssuedTable({
    fileName,
    sheetName,
    table,
    targetMonth,
    now,
  });
}

/**
 * Builds an updated .xlsx workbook preserving all original columns and appending
 * Challan Issued Status, Calculate Tax Status, and Challan Printed Status at the end.
 */
export function buildUiptWorkbookBytes(sheet: UiptSharedSheetState): Uint8Array {
  const { sheetName, aoa } = buildExportMatrixFromUiptSheet(sheet);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const headerRow = aoa[0] || [];
  ws['!cols'] = headerRow.map((h) => {
    const label = String(h || '');
    if (/^pin$/i.test(label)) return { wch: 30 };
    if (/property id/i.test(label)) return { wch: 26 };
    if (/address|code|circle/i.test(label)) return { wch: 28 };
    if (/owner/i.test(label)) return { wch: 22 };
    if (/status/i.test(label)) return { wch: 20 };
    return { wch: Math.max(12, Math.min(24, label.length + 4)) };
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31) || 'Properties');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}
