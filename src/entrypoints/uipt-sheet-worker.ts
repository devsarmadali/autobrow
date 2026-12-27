import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import {
  buildUiptWorkbookBytes,
  parseUiptIssuedWorkbookBytes,
  parseUiptWorkbookBytes,
  readUiptWorkbookTable,
} from '../utils/uipt-sheet-xlsx';
import type {
  UiptIssuedSheetParsed,
  UiptSharedSheetState,
} from '../utils/uipt-sheet-storage';

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/i, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Lazy-loaded isolated-world SheetJS worker for UIPT shared Excel sheet parsing & export.
 * Keeps background/content bundles lightweight and avoids any remote code or eval().
 */
export default defineUnlistedScript(() => {
  const w = window as any;
  if (w.__autobrowUiptSheetWorker) return;
  w.__autobrowUiptSheetWorker = {
    inspectXlsxBase64(base64: string): { isIssuedPt10: boolean; sheetName: string } {
      const { isIssuedPt10, sheetName } = readUiptWorkbookTable(base64ToUint8Array(base64));
      return { isIssuedPt10, sheetName };
    },
    parseXlsxBase64(base64: string, fileName: string): UiptSharedSheetState {
      return parseUiptWorkbookBytes(base64ToUint8Array(base64), fileName);
    },
    parseIssuedXlsxBase64(
      base64: string,
      fileName: string,
      targetMonth?: string
    ): UiptIssuedSheetParsed {
      return parseUiptIssuedWorkbookBytes(base64ToUint8Array(base64), fileName, targetMonth);
    },
    buildXlsxUint8Array(sheet: UiptSharedSheetState): Uint8Array {
      return buildUiptWorkbookBytes(sheet);
    },
  };
});
