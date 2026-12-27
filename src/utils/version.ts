/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.19';
export const MAX_VERSION_HISTORY_ENTRIES = 3;

export interface VersionReleaseEntry {
  version: string;
  date: string;
  title: string;
  tag: 'Latest' | 'Release' | 'Initial';
  highlights: string[];
}

export const VERSION_HISTORY: VersionReleaseEntry[] = [
  {
    version: '1.8.19',
    date: '2026-12-27',
    title: 'Respect Issue Date & Cover Suffixed / Special Serials in Bulk 50',
    tag: 'Latest',
    highlights: [
      'Print Issued PT5 (v1.6.1) now reads and preserves the portal Date of Issue filter (#txtPaymentDate, dd/MM/yyyy) during both scanning and batch printing — deriving the matching month automatically and leaving #txtPaymentDate untouched when empty.',
      'Buckets suffixed serials (such as 304/E, 288/1, 1926/2, 12-A) under their leading integer to match verified portal #txtStart/#txtEnd behavior, counting them toward the ≤50 cap so batches never silently overflow or miss units.',
      'Automatically collects purely non-numeric or blank serial rows with PINs into a Special PINs fallback batch (pin-fallback) inside Bulk 50 and prints them cleanly via PIN lookup with zero units missed.',
    ],
  },
  {
    version: '1.8.18',
    date: '2026-12-27',
    title: 'Type-Wise Bulk 50 Serial-Range Scanning & Printing',
    tag: 'Release',
    highlights: [
      'Upgraded Bulk 50 in Print Issued PT5 (v1.6.0) with a sleek multi-select pill bar (All / Current / Combined / Arrears) so challans are scanned and grouped separately per type — preventing missed challans when serial ranges overlap across types.',
      'Auto-switches #ddlType only when the next batch’s type changes, shows colored per-batch type badges (Current, Combined, Arrears) and a per-type breakdown summary, and safely avoids overlapping Kendo queries between type scans.',
      'Added computeUiptTypeWiseSerialRangeBatches and unit tests covering overlapping serials, empty types, and aggregate totals while strictly preserving the 50-challan cap and untouched blank Due Date behavior.',
    ],
  },
  {
    version: '1.8.17',
    date: '2026-12-27',
    title: 'Bulk 50 Serial-Range Auto-Splitter & Batch PDF Printer for Issued PT5',
    tag: 'Release',
    highlights: [
      'Replaced the By page mode in Print Issued PT5 (v1.5.0) with the new Bulk 50 serial-range bulk PDF mode (Bulk 50 on the left, By PIN on the right) using the portal’s sanctioned Range Of Serial (#txtStart / #txtEnd) + Print Grid Data in Bulk (#btnPrintData) workflow — strictly respecting the 50-challan cap.',
      'Auto-scans active Locality + Issued + This Month + Challan Type records via Kendo #grid.dataSource, groups numeric Existing_serial values, and packs consecutive serials into strictly disjoint ≤50 batches without splitting duplicates across batches.',
      'Supports 1-click Print / Reprint per batch or sequential Start across all pending batches, persists scanned batches locally, intercepts bulk PDF tabs in the background, and never touches #txtDueDateBulk when the optional Due Date is blank.',
    ],
  },
];

/**
 * Reads the live extension version from the browser manifest when available,
 * falling back to EXTENSION_VERSION in non-extension or test environments.
 */
export function getExtensionVersion(): string {
  try {
    if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getManifest === 'function') {
      const manifestVersion = chrome.runtime.getManifest()?.version;
      if (manifestVersion) return manifestVersion;
    }
  } catch {}
  return EXTENSION_VERSION;
}
