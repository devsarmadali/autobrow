/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.17';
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
    version: '1.8.17',
    date: '2026-12-27',
    title: 'Bulk 50 Serial-Range Auto-Splitter & Batch PDF Printer for Issued PT5',
    tag: 'Latest',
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
  {
    version: '1.8.15',
    date: '2026-12-27',
    title: 'Full Multi-Page Kendo Capture, Locality Filter Sync & Collapsed Stop Button',
    tag: 'Release',
    highlights: [
      'Fixed loadKendoGridPage across Issue PT5 (v2.7.3), Calc Tax (v1.3.3), and Print Issued PT5 (v1.4.3) to wait strictly for the server HTTP response (requestEnd) first, read e.response.Data.slice() directly (eliminating the 250/500 page-1 cap), and only fall back to change/dataBound fired strictly after requestEnd.',
      'Added a clean Locality badge inside the expanded Shared Sheet card and automatic cross-tab Locality filter sync (#ddllocalityeto) so your selected locality stays applied across both SearchProperty and Issued PT5.',
      'Added a compact Stop button (#miniStopBtn) right inside the collapsed panel header of Issue PT5, Calc Tax, and Print Issued PT5 so running jobs can be stopped in 1 click without expanding the panel.',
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
