/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.20';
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
    version: '1.8.20',
    date: '2026-12-29',
    title: 'Auto Adjust 3-Way Mode, Retired Legacy Scripts, Mandatory Locality & Undelivered Filter',
    tag: 'Latest',
    highlights: [
      'Upgraded Auto Adjust PT5 (v3.0.0) with a persistent, Drive-synced 3-way challan type selector (Auto | Current | Combined), a persistent On/Off scroll-only switch (reveals balances without issuing when Off), and a prominent Stop button.',
      'Retired and removed the two legacy standalone PT10 scripts (pt10-combined-auto & pt10-current-auto), auto-tombstoning them on upgrade (12 built-in scripts remain).',
      'Enforced mandatory Locality selection in Print Issued PT5 Bulk 50 (v1.7.0), added a sleek All | Undelivered delivery status pill (#ddlbillDelivery), and propagated Delivery Status (Un Delivered via #ddldelivery) across SearchProperty Auto Sync (Issue PT5 v2.8.0 & Calc Tax v1.4.0).',
    ],
  },
  {
    version: '1.8.19',
    date: '2026-12-27',
    title: 'Respect Issue Date & Cover Suffixed / Special Serials in Bulk 50',
    tag: 'Release',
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
