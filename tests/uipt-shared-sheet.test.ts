import { describe, it, expect } from 'vitest';
// @ts-ignore Pre-minified SheetJS mini bundle
import * as XLSXMini from 'xlsx/dist/xlsx.mini.min.js';
import {
  applyUiptSheetRowStatus,
  buildCsvFromUiptSheet,
  buildTableFromPortalIssuedRecords,
  buildTableFromPortalPropertyRecords,
  buildUiptSharedSheetFromTable,
  computeUiptSerialRangeBatches,
  computeUiptTypeWiseSerialRangeBatches,
  getEligibleUiptCalcTaxRows,
  getEligibleUiptChallanRows,
  getEligibleUiptPrintRows,
  isIssuedPt10Table,
  mergeUiptSharedSheets,
  parseCsvToTable,
  parseUiptBalance,
  parseUiptIssuedTable,
  parseUiptPortalDateMonth,
  preserveUiptSheetProgressByPin,
  reconcileUiptSheetWithIssuedPins,
  UIPT_COL_CALC_TAX,
  UIPT_COL_CHALLAN_ISSUED,
  UIPT_COL_CHALLAN_PRINTED,
} from '../src/utils/uipt-sheet-storage';
import {
  buildUiptWorkbookBytes,
  parseUiptIssuedWorkbookBytes,
  parseUiptWorkbookBytes,
} from '../src/utils/uipt-sheet-xlsx';

const XLSX = (XLSXMini as any)?.default || XLSXMini;

const SEARCH_PROPERTY_HEADERS = [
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

const SAMPLE_ROWS = [
  ['205002000201020302026-01', '06230-205002000201020302026-01', 'Circle A,B,H,S', 91, 1180, 'Ilam ul Din', 2026, ' Jinnah Road', 'P-104/SH/CH', 'Regular', 18626, 12576, 0, 12634],
  ['205002000201020302027-01', '06230-205002000201020302027-01', 'Circle A,B,H,S', 40, 400, 'Ali Raza', 2027, ' Jinnah Road', 'P-104/A', 'Regular', 5019, 5019, 0, '3,728'],
  ['205002000201020302028-01', '06230-205002000201020302028-01', 'Circle A,B,H,S', 27, 240, 'Muhammad Ismail', 2028, ' Jinnah Road', 'P-104/B/SH', 'Regular', 4738, 5280, 5017, -549],
  ['205002001201020402211-01', '06230-205002001201020402211-01', 'Circle A,B,H,S', 300, 1, 'Muhammad Shahid', 2211, 'Qauid Road', 'P-104/RH', 'Regular', 0, 0, 0, 0],
];

function makeSampleXlsxBytes(): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet([SEARCH_PROPERTY_HEADERS, ...SAMPLE_ROWS]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Properties');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

describe('UIPT Shared Property Sheet Engine (SearchPropertyRecords.xlsx schema)', () => {
  it('parses balance values across integer, comma, accounting negative, and currency formats', () => {
    expect(parseUiptBalance(12634)).toBe(12634);
    expect(parseUiptBalance(-549)).toBe(-549);
    expect(parseUiptBalance(0)).toBe(0);
    expect(parseUiptBalance('12,634')).toBe(12634);
    expect(parseUiptBalance('(549)')).toBe(-549);
    expect(parseUiptBalance('Rs. 1,250')).toBe(1250);
    expect(parseUiptBalance('')).toBeNull();
  });

  it('parses live SearchPropertyRecords.xlsx bytes, appends 3 status columns, and filters Balance > 0 strictly', () => {
    const sheet = parseUiptWorkbookBytes(makeSampleXlsxBytes(), 'SearchPropertyRecords.xlsx', 1000);
    expect(sheet.sheetName).toBe('Properties');
    expect(sheet.pinColumnName).toBe('Pin');
    expect(sheet.balanceColumnName).toBe('Balance');
    expect(sheet.hasBalanceColumn).toBe(true);
    expect(sheet.baseHeaders).toEqual(SEARCH_PROPERTY_HEADERS);
    expect(sheet.headers.slice(-3)).toEqual([
      UIPT_COL_CHALLAN_ISSUED,
      UIPT_COL_CALC_TAX,
      UIPT_COL_CHALLAN_PRINTED,
    ]);
    expect(sheet.rows).toHaveLength(4);
    expect(sheet.rows[0].pin).toBe('06230-205002000201020302026-01');
    expect(sheet.rows[1].balance).toBe(3728);
    expect(sheet.rows[2].balance).toBe(-549);
    expect(sheet.rows[3].balance).toBe(0);

    // Strictly Balance > 0 for challan issuance
    const eligibleChallan = getEligibleUiptChallanRows(sheet);
    expect(eligibleChallan.map((r) => r.pin)).toEqual([
      '06230-205002000201020302026-01',
      '06230-205002000201020302027-01',
    ]);

    // Calc Tax defaults to all rows, optionally filters Balance > 0
    expect(getEligibleUiptCalcTaxRows(sheet)).toHaveLength(4);
    expect(getEligibleUiptCalcTaxRows(sheet, { onlyPositiveBalance: true })).toHaveLength(2);

    // Print defaults to only Issued rows
    expect(getEligibleUiptPrintRows(sheet)).toHaveLength(0);
  });

  it('tracks Issued / Done / Printed statuses, prevents re-issuing, and round-trips .xlsx and .csv without duplicating columns', () => {
    let sheet = parseUiptWorkbookBytes(makeSampleXlsxBytes(), 'SearchPropertyRecords.xlsx', 1000);
    sheet = applyUiptSheetRowStatus(sheet, {
      sheetId: sheet.sheetId,
      rowIndex: 0,
      pin: '06230-205002000201020302026-01',
      field: 'challanIssuedStatus',
      status: 'Issued',
      now: 2000,
    });
    sheet = applyUiptSheetRowStatus(sheet, {
      sheetId: sheet.sheetId,
      rowIndex: 0,
      pin: '06230-205002000201020302026-01',
      field: 'calculateTaxStatus',
      status: 'Done',
      now: 2100,
    });

    // Only row 2 remains eligible for issuance
    expect(getEligibleUiptChallanRows(sheet).map((r) => r.pin)).toEqual([
      '06230-205002000201020302027-01',
    ]);

    // Row 1 is now eligible for printing
    expect(getEligibleUiptPrintRows(sheet).map((r) => r.pin)).toEqual([
      '06230-205002000201020302026-01',
    ]);

    sheet = applyUiptSheetRowStatus(sheet, {
      sheetId: sheet.sheetId,
      rowIndex: 0,
      pin: '06230-205002000201020302026-01',
      field: 'challanPrintedStatus',
      status: 'Printed',
      now: 2200,
    });
    expect(getEligibleUiptPrintRows(sheet)).toHaveLength(0);

    // Round-trip XLSX preserves all 14 base columns + exactly 3 status columns and preserves statuses
    const exportedXlsx = buildUiptWorkbookBytes(sheet);
    const reimportedXlsx = parseUiptWorkbookBytes(exportedXlsx, 'SearchPropertyRecords_updated.xlsx', 3000);
    expect(reimportedXlsx.baseHeaders).toEqual(SEARCH_PROPERTY_HEADERS);
    expect(reimportedXlsx.headers).toHaveLength(17);
    expect(reimportedXlsx.rows[0].challanIssuedStatus).toBe('Issued');
    expect(reimportedXlsx.rows[0].calculateTaxStatus).toBe('Done');
    expect(reimportedXlsx.rows[0].challanPrintedStatus).toBe('Printed');
    expect(reimportedXlsx.rows[1].challanIssuedStatus).toBe('');

    // Round-trip CSV with quoted fields & BOM
    const csv = buildCsvFromUiptSheet(sheet);
    const csvTable = parseCsvToTable(csv);
    const reimportedCsv = buildUiptSharedSheetFromTable({
      fileName: 'export.csv',
      table: csvTable,
      now: 4000,
    });
    expect(reimportedCsv.headers).toHaveLength(17);
    expect(reimportedCsv.rows[0].challanIssuedStatus).toBe('Issued');
    expect(reimportedCsv.rows[0].calculateTaxStatus).toBe('Done');
    expect(reimportedCsv.rows[0].challanPrintedStatus).toBe('Printed');
    expect(reimportedCsv.rows[1].balance).toBe(3728);
  });

  it('smart-merges same sheetId statuses, replaces on newer sheetId, and honors removal tombstones', () => {
    const local = parseUiptWorkbookBytes(makeSampleXlsxBytes(), 'SearchPropertyRecords.xlsx', 1000);
    const localUpdated = applyUiptSheetRowStatus(local, {
      pin: '06230-205002000201020302026-01',
      field: 'challanIssuedStatus',
      status: 'Issued',
      now: 1500,
    });
    const remoteUpdated = applyUiptSheetRowStatus(local, {
      pin: '06230-205002000201020302027-01',
      field: 'calculateTaxStatus',
      status: 'Done',
      now: 1600,
    });

    const merged = mergeUiptSharedSheets(localUpdated, remoteUpdated, 0, 0, 'smart_merge');
    expect(merged.sheet?.rows[0].challanIssuedStatus).toBe('Issued');
    expect(merged.sheet?.rows[1].calculateTaxStatus).toBe('Done');

    // Different sheetId with newer uploadedAt replaces old sheet cleanly
    const newerFile = parseUiptWorkbookBytes(makeSampleXlsxBytes(), 'NewFile.xlsx', 5000);
    const replaced = mergeUiptSharedSheets(localUpdated, newerFile, 0, 0, 'smart_merge');
    expect(replaced.sheet?.sheetId).toBe(newerFile.sheetId);
    expect(replaced.sheet?.fileName).toBe('NewFile.xlsx');

    // Removal tombstone clears sheet
    const cleared = mergeUiptSharedSheets(newerFile, newerFile, 9000, 0, 'smart_merge');
    expect(cleared.sheet).toBeNull();
  });

  it('parses PT10_Issued_Search.xlsx dates/statuses, reconciles current-month Issued vs expired, and supersedes stale merges', () => {
    expect(parseUiptPortalDateMonth('24-12-2026')).toBe('2026-12');
    expect(parseUiptPortalDateMonth('31/12/2026')).toBe('2026-12');
    expect(parseUiptPortalDateMonth('2026-11-15')).toBe('2026-11');
    // Excel serial for 2026-12-24 (46380)
    expect(parseUiptPortalDateMonth(46380)).toBe('2026-12');
    expect(parseUiptPortalDateMonth('')).toBeNull();

    const issuedHeaders = [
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
    const issuedRows = [
      // Valid current-month Issued (matches row 0, Balance 12634)
      ['06230-205002000201020302026-01', 'VHR-2026-61700-23', 'Vehari', 'C1', 'L1', 'P-104/SH', 2026, 'Ilam', 'Current', 'Issued', 'Undelivered', '2026-2027', '26-12-2026', '31/12/2026', 12702],
      // Canceled in current month -> MUST be ignored!
      ['06230-205002000201020302027-01', 'VHR-2026-61701-22', 'Vehari', 'C1', 'L1', 'P-104/A', 2027, 'Ali', 'Current', 'Canceled', 'Undelivered', '2026-2027', '26-12-2026', '31/12/2026', 3728],
      // Issued in previous month (expired) -> MUST be ignored!
      ['06230-205002000201020302028-01', 'VHR-2026-61000-01', 'Vehari', 'C1', 'L1', 'P-104/B', 2028, 'Ismail', 'Current', 'Issued', 'Undelivered', '2026-2027', '25-11-2026', '30/11/2026', 500],
      // External issued PIN not in master sheet
      ['06230-999999999999999999999-01', 'VHR-2026-99999-99', 'Vehari', 'C1', 'L1', 'P-999', 9999, 'Other', 'Combined', 'Issued', 'Delivered', '2026-2027', '24-12-2026', '31/12/2026', 381.78],
    ];

    expect(isIssuedPt10Table([SEARCH_PROPERTY_HEADERS, ...SAMPLE_ROWS])).toBe(false);
    expect(isIssuedPt10Table([issuedHeaders, ...issuedRows])).toBe(true);

    const ws = XLSX.utils.aoa_to_sheet([issuedHeaders, ...issuedRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PT10_Issued_List');
    const rawIssued = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const issuedBytes = rawIssued instanceof Uint8Array ? rawIssued : new Uint8Array(rawIssued);

    const parsedIssued = parseUiptIssuedWorkbookBytes(
      issuedBytes,
      'PT10_Issued_Search.xlsx',
      '2026-12',
      5000
    );
    expect(parsedIssued.activeIssuedPins).toEqual([
      '06230-205002000201020302026-01',
      '06230-999999999999999999999-01',
    ]);
    expect(parsedIssued.ignoredStatusCount).toBe(1);
    expect(parsedIssued.ignoredOtherMonthCount).toBe(1);

    // Master sheet initially has row 1 (027) marked Issued+Printed from last month -> must reset!
    let master = parseUiptWorkbookBytes(makeSampleXlsxBytes(), 'SearchPropertyRecords.xlsx', 1000);
    master = applyUiptSheetRowStatus(master, {
      pin: '06230-205002000201020302027-01',
      field: 'challanIssuedStatus',
      status: 'Issued',
      now: 2000,
    });
    master = applyUiptSheetRowStatus(master, {
      pin: '06230-205002000201020302027-01',
      field: 'challanPrintedStatus',
      status: 'Printed',
      now: 2100,
    });

    const { sheet: reconciled, stats } = reconcileUiptSheetWithIssuedPins(master, parsedIssued, 5000);
    expect(reconciled.issuedMonthTag).toBe('2026-12');
    expect(reconciled.rows[0].challanIssuedStatus).toBe('Issued');
    expect(reconciled.rows[1].challanIssuedStatus).toBe(''); // reset because Canceled in Dec
    expect(reconciled.rows[1].challanPrintedStatus).toBe(''); // reset print status too
    expect(stats.matchedIssuedInSheet).toBe(1);
    expect(stats.resetToPendingCount).toBe(1);
    expect(stats.externalPinsCount).toBe(1);
    // Remaining eligible = (Bal > 0: rows 0 & 1) - (current-month Issued: row 0) = [row 1]
    expect(stats.remainingToIssueCount).toBe(1);
    expect(getEligibleUiptChallanRows(reconciled).map((r) => r.pin)).toEqual([
      '06230-205002000201020302027-01',
    ]);

    // Stale remote sheet from before issuedSyncedAt=5000 MUST NOT resurrect row 1's old Issued mark
    const merged = mergeUiptSharedSheets(reconciled, master, 0, 0, 'smart_merge');
    expect(merged.sheet?.rows[0].challanIssuedStatus).toBe('Issued');
    expect(merged.sheet?.rows[1].challanIssuedStatus).toBe('');
    expect(merged.sheet?.rows[1].challanPrintedStatus).toBe('');

    // Fresh post-sync issuance (timestamp >= 5000) DOES merge cleanly
    const postSyncRemote = applyUiptSheetRowStatus(reconciled, {
      pin: '06230-205002000201020302027-01',
      field: 'challanIssuedStatus',
      status: 'Issued',
      now: 6000,
    });
    const mergedPost = mergeUiptSharedSheets(reconciled, postSyncRemote, 0, 0, 'smart_merge');
    expect(mergedPost.sheet?.rows[1].challanIssuedStatus).toBe('Issued');
  });

  it('converts live Kendo GetProperty & GetIssuedPT10 records, handles ASP.NET /Date()/ values, and preserves progress on re-sync', () => {
    const decDate = new Date(2026, 11, 24, 12, 0, 0);
    expect(parseUiptPortalDateMonth(decDate)).toBe('2026-12');
    expect(parseUiptPortalDateMonth(`/Date(${decDate.getTime()})/`)).toBe('2026-12');
    expect(parseUiptPortalDateMonth(`/Date(${decDate.getTime()}+0500)/`)).toBe('2026-12');
    expect(parseUiptPortalDateMonth('2026-12-24')).toBe('2026-12');

    const portalProps = [
      {
        Pro_id: '205002000201020302026-01',
        Pin: '06230-205002000201020302026-01',
        circlename: 'Circle A,B,H,S',
        Total_Land_Area: 91,
        Total_Covered_Area: 1180,
        OwnerName: 'Ilam ul Din',
        Existing_serial: 2026,
        Existing_code: 'Jinnah Road',
        Street_Address: 'P-104/SH/CH',
        PropertyType: 'Regular',
        CalculatedTax: 18626,
        Taxable: 12576,
        PaidAmount: 0,
        Balance: 12634,
      },
      {
        Pro_id: '205002000201020302027-01',
        Pin: '06230-205002000201020302027-01',
        circlename: 'Circle A,B,H,S',
        Total_Land_Area: 40,
        Total_Covered_Area: 400,
        OwnerName: 'Ali Raza',
        Existing_serial: 2027,
        Existing_code: 'Jinnah Road',
        Street_Address: 'P-104/A',
        PropertyType: 'Regular',
        CalculatedTax: 5019,
        Taxable: 5019,
        PaidAmount: 0,
        Balance: 3728,
      },
    ];
    const propTable = buildTableFromPortalPropertyRecords(portalProps);
    expect(propTable[0]).toEqual(SEARCH_PROPERTY_HEADERS);
    let syncedSheet = buildUiptSharedSheetFromTable({
      fileName: 'PortalAutoSync_SearchProperty.xlsx',
      sheetName: 'Properties',
      table: propTable,
      now: 1000,
    });
    expect(syncedSheet.rows).toHaveLength(2);
    expect(syncedSheet.rows[0].ownerName).toBe('Ilam ul Din');
    expect(syncedSheet.rows[0].balance).toBe(12634);

    // Mark prior progress on row 0, then re-sync fresh portal data and confirm progress preserved
    const prevWithProgress = applyUiptSheetRowStatus(
      applyUiptSheetRowStatus(syncedSheet, {
        pin: '06230-205002000201020302026-01',
        field: 'calculateTaxStatus',
        status: 'Done',
        now: 1200,
      }),
      {
        pin: '06230-205002000201020302026-01',
        field: 'challanPrintedStatus',
        status: 'Printed',
        now: 1300,
      }
    );
    const resynced = preserveUiptSheetProgressByPin(
      buildUiptSharedSheetFromTable({
        fileName: 'PortalAutoSync_SearchProperty.xlsx',
        sheetName: 'Properties',
        table: propTable,
        now: 2000,
      }),
      prevWithProgress
    );
    expect(resynced.rows[0].calculateTaxStatus).toBe('Done');
    expect(resynced.rows[0].challanPrintedStatus).toBe('Printed');

    // Issued PT5 Kendo records (including ASP.NET /Date()/)
    const issuedTable = buildTableFromPortalIssuedRecords([
      {
        pin: '06230-205002000201020302026-01',
        PT10Serial: 'VHR-2026-61700-23',
        rating_area: 'Vehari',
        circle_name: 'C1',
        locality: 'L1',
        Address: 'P-104/SH',
        Existing_serial: 2026,
        owner: 'Ilam ul Din',
        PaymentType: 'Current',
        Status: 'Issued',
        DStatus: 'Undelivered',
        Year: '2026-2027',
        IssueDate: `/Date(${decDate.getTime()})/`,
        DueDate: '31/12/2026',
        Tax: 12702,
      },
    ]);
    const parsedIssued = parseUiptIssuedTable({
      fileName: 'PortalAutoSync_IssuedPT5.xlsx',
      table: issuedTable,
      targetMonth: '2026-12',
      now: 2500,
    });
    const { sheet: reconciled, stats } = reconcileUiptSheetWithIssuedPins(
      resynced,
      parsedIssued,
      2500
    );
    expect(stats.matchedIssuedInSheet).toBe(1);
    expect(stats.remainingToIssueCount).toBe(1);
    expect(reconciled.rows[0].challanIssuedStatus).toBe('Issued');
    expect(reconciled.rows[1].challanIssuedStatus).toBe('');

    // Empty Issued PT5 list on the 1st of a new month cleanly resets all Issued marks to Pending
    const emptyIssued = parseUiptIssuedTable({
      fileName: 'PortalAutoSync_IssuedPT5.xlsx',
      table: buildTableFromPortalIssuedRecords([]),
      targetMonth: '2027-01',
      now: 5000,
    });
    const { sheet: newMonthSheet, stats: newMonthStats } = reconcileUiptSheetWithIssuedPins(
      reconciled,
      emptyIssued,
      5000
    );
    expect(newMonthStats.resetToPendingCount).toBe(1);
    expect(newMonthStats.remainingToIssueCount).toBe(2);
    expect(newMonthSheet.rows[0].challanIssuedStatus).toBe('');
    expect(newMonthSheet.rows[0].challanPrintedStatus).toBe('');
    expect(newMonthSheet.rows[0].calculateTaxStatus).toBe('Done');
  });

  it('splits numeric Existing_serial records into strictly disjoint <=50 batches without splitting duplicates', () => {
    // 1. Single batch when <= 50 rows
    const small = Array.from({ length: 12 }, (_, i) => ({ Existing_serial: 100 + i }));
    const smallPlan = computeUiptSerialRangeBatches(small, 50);
    expect(smallPlan.batches).toHaveLength(1);
    expect(smallPlan.batches[0]).toMatchObject({
      index: 1,
      startSerial: 100,
      endSerial: 111,
      count: 12,
      oversized: false,
      status: 'pending',
    });
    expect(smallPlan.totalRecords).toBe(12);
    expect(smallPlan.totalNumbered).toBe(12);
    expect(smallPlan.unnumberedCount).toBe(0);

    // 2. Multi-batch (>120 rows) unsorted input -> sorted & strictly disjoint
    const many = Array.from({ length: 125 }, (_, i) => ({
      Existing_serial: 2000 + (124 - i),
    }));
    const manyPlan = computeUiptSerialRangeBatches(many, 50);
    expect(manyPlan.batches).toHaveLength(3);
    expect(manyPlan.batches.map((b) => b.count)).toEqual([50, 50, 25]);
    for (let i = 0; i < manyPlan.batches.length - 1; i++) {
      expect(manyPlan.batches[i].endSerial).toBeLessThan(manyPlan.batches[i + 1].startSerial);
    }

    // 3. Duplicate serials at the 50-row boundary are kept together in the next batch
    const boundary: Array<Record<string, unknown>> = [];
    for (let s = 1; s <= 48; s++) boundary.push({ Existing_serial: s });
    // Serial 49 has 5 rows -> 48 + 5 = 53 > 50, so serial 49 must start batch 2
    for (let j = 0; j < 5; j++) boundary.push({ Existing_serial: 49 });
    boundary.push({ Existing_serial: 50 });
    const dupPlan = computeUiptSerialRangeBatches(boundary, 50);
    expect(dupPlan.batches).toHaveLength(2);
    expect(dupPlan.batches[0]).toMatchObject({ startSerial: 1, endSerial: 48, count: 48, oversized: false });
    expect(dupPlan.batches[1]).toMatchObject({ startSerial: 49, endSerial: 50, count: 6, oversized: false });

    // 4. Suffixed serials (304/E, 288/1, 1926/2, 12-A) bucket under leading integer;
    //    purely non-numeric / blank serials with PIN go into fallbackPins.
    const mixed: Array<Record<string, unknown>> = [
      { Existing_serial: '10', pin: 'P-10' },
      { ExistingSerial: '20', pin: 'P-20' },
      { 'Existing Serial': '30', pin: 'P-30' },
      { Existing_serial: '12-A', pin: 'P-12A' },
      { Existing_serial: '304/E', pin: 'P-304E' },
      { Existing_serial: '288/1', pin: 'P-288-1' },
      { Existing_serial: '1926', pin: 'P-1926' },
      { Existing_serial: '1926/2', pin: 'P-1926-2' },
      { Existing_serial: '', pin: 'P-BLANK' },
      { Existing_serial: 'N/A', pin: 'P-NA' },
      { Existing_serial: null },
    ];
    const mixedPlan = computeUiptSerialRangeBatches(mixed, 50);
    expect(mixedPlan.totalRecords).toBe(11);
    expect(mixedPlan.totalNumbered).toBe(8);
    expect(mixedPlan.suffixedCount).toBe(4);
    expect(mixedPlan.unnumberedCount).toBe(3);
    expect(mixedPlan.fallbackPins).toEqual([
      { pin: 'P-BLANK', serial: '' },
      { pin: 'P-NA', serial: 'N/A' },
    ]);
    expect(mixedPlan.batches).toHaveLength(1);
    expect(mixedPlan.batches[0]).toMatchObject({
      kind: 'range',
      startSerial: 10,
      endSerial: 1926,
      count: 8,
      suffixedCount: 4,
    });

    // 4b. Suffixed serials sharing a base integer stay together and count toward the 50 cap
    const sufBoundary: Array<Record<string, unknown>> = [];
    for (let s = 1; s <= 49; s++) sufBoundary.push({ Existing_serial: s });
    sufBoundary.push({ Existing_serial: '1926' });
    sufBoundary.push({ Existing_serial: '1926/2' });
    const sufBoundaryPlan = computeUiptSerialRangeBatches(sufBoundary, 50);
    expect(sufBoundaryPlan.batches).toHaveLength(2);
    expect(sufBoundaryPlan.batches[0]).toMatchObject({ startSerial: 1, endSerial: 49, count: 49 });
    expect(sufBoundaryPlan.batches[1]).toMatchObject({ startSerial: 1926, endSerial: 1926, count: 2, suffixedCount: 1 });

    // 5. Single serial exceeding cap sets oversized: true without splitting or looping
    const huge = Array.from({ length: 55 }, () => ({ Existing_serial: 777 }));
    huge.push({ Existing_serial: 778 });
    const hugePlan = computeUiptSerialRangeBatches(huge, 50);
    expect(hugePlan.batches).toHaveLength(2);
    expect(hugePlan.batches[0]).toMatchObject({ startSerial: 777, endSerial: 777, count: 55, oversized: true });
    expect(hugePlan.batches[1]).toMatchObject({ startSerial: 778, endSerial: 778, count: 1, oversized: false });

    // 6. Clamps maxBatchSize to 50
    const clamped = computeUiptSerialRangeBatches(many, 999);
    expect(clamped.maxBatchSize).toBe(50);
    expect(clamped.batches.every((b) => b.count <= 50)).toBe(true);
  });

  it('keeps overlapping serial ranges strictly separate per challan type with sequential global indices', () => {
    const currentRecords: Array<Record<string, unknown>> = Array.from({ length: 62 }, (_, i) => ({ Existing_serial: 100 + i }));
    currentRecords.push({ Existing_serial: 'N/A', pin: '06230-FALLBACK-1' });
    const combinedRecords: Array<Record<string, unknown>> = Array.from({ length: 30 }, (_, i) => ({ Existing_serial: 100 + i }));
    combinedRecords.push({ Existing_serial: '100/E', pin: '06230-SUF-1' });
    const arrearsRecords: Array<Record<string, unknown>> = [];

    const plan = computeUiptTypeWiseSerialRangeBatches(
      [
        { billType: 'Current Year Bill', records: currentRecords },
        { billType: 'Combined Bill', records: combinedRecords },
        { billType: 'Arrears Bill', records: arrearsRecords },
      ],
      50
    );

    expect(plan.totalRecords).toBe(94);
    expect(plan.totalNumbered).toBe(93);
    expect(plan.suffixedCount).toBe(1);
    expect(plan.unnumberedCount).toBe(1);
    expect(plan.fallbackPins).toEqual([
      { pin: '06230-FALLBACK-1', serial: 'N/A', billType: 'Current Year Bill', billTypeShort: 'Current' },
    ]);
    expect(plan.maxBatchSize).toBe(50);

    expect(plan.byType).toEqual([
      {
        billType: 'Current Year Bill',
        billTypeShort: 'Current',
        totalRecords: 63,
        totalNumbered: 62,
        suffixedCount: 0,
        unnumberedCount: 1,
        fallbackPinCount: 1,
        batchCount: 3,
      },
      {
        billType: 'Combined Bill',
        billTypeShort: 'Combined',
        totalRecords: 31,
        totalNumbered: 31,
        suffixedCount: 1,
        unnumberedCount: 0,
        fallbackPinCount: 0,
        batchCount: 1,
      },
      {
        billType: 'Arrears Bill',
        billTypeShort: 'Arrears',
        totalRecords: 0,
        totalNumbered: 0,
        suffixedCount: 0,
        unnumberedCount: 0,
        fallbackPinCount: 0,
        batchCount: 0,
      },
    ]);

    expect(plan.batches).toHaveLength(4);
    expect(plan.batches.map((b) => b.index)).toEqual([1, 2, 3, 4]);
    expect(plan.batches[0]).toMatchObject({
      kind: 'range',
      billType: 'Current Year Bill',
      billTypeShort: 'Current',
      startSerial: 100,
      endSerial: 149,
      count: 50,
    });
    expect(plan.batches[1]).toMatchObject({
      kind: 'range',
      billType: 'Current Year Bill',
      billTypeShort: 'Current',
      startSerial: 150,
      endSerial: 161,
      count: 12,
    });
    expect(plan.batches[2]).toMatchObject({
      kind: 'pin-fallback',
      billType: 'Current Year Bill',
      billTypeShort: 'Current',
      count: 1,
      fallbackPins: [
        { pin: '06230-FALLBACK-1', serial: 'N/A', billType: 'Current Year Bill', billTypeShort: 'Current' },
      ],
    });
    expect(plan.batches[3]).toMatchObject({
      kind: 'range',
      billType: 'Combined Bill',
      billTypeShort: 'Combined',
      startSerial: 100,
      endSerial: 129,
      count: 31,
      suffixedCount: 1,
    });
    expect(plan.batches.every((b) => b.count <= 50)).toBe(true);
  });
});
