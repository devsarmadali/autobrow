/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.18';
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
    version: '1.8.18',
    date: '2026-12-27',
    title: 'Type-Wise Bulk 50 Serial-Range Scanning & Printing',
    tag: 'Latest',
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
  {
    version: '1.8.16',
    date: '2026-12-27',
    title: 'Leave PT5 Print Due Date Untouched When Optional Date Is Blank',
    tag: 'Release',
    highlights: [
      'Fixed Print Issued PT5 (v1.4.4) so when the optional Due Date field is cleared/blank, #txtDueDate and its Kendo DatePicker inside #modal_DueDate are never touched — preventing the "Inalid Due date formate i-e [dd/mm/yyyy]" validation error and printing cleanly with the portal default due date.',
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
