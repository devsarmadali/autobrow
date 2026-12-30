/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.21';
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
    version: '1.8.21',
    date: '2026-12-30',
    title: 'Minimal Auto Adjust Panel & Full Multi-Batch Auto Sync Portal',
    tag: 'Latest',
    highlights: [
      'Compacted Auto Adjust PT5 (v3.0.1) to a minimal 168px × ~84px floating panel — removed the descriptive label row (moved details to the hover tooltip), shortened type buttons to Auto / C / C+A, and slimmed the On/Off and Stop controls.',
      'Fixed the 250-row Auto Sync Portal stall across Issue PT5 (v2.9.0), Calc Tax (v1.5.0), and Print Issued PT5 (v1.7.1) by sending explicit skip/take parameters, guarding Kendo _requestInProgress, binding requestEnd on recreated grids, and automatically stepping down batch sizes (250 → 100 → 50 → 20) whenever a batch stalls or returns duplicates.',
      'Enforced mandatory Locality selection before running Auto Sync Portal on SearchProperty (and fresh syncs from Issued PT5), and automatically reset portal filters (including Delivery Status via #ddldelivery and #btnClear) back to default after sync completes.',
    ],
  },
  {
    version: '1.8.20',
    date: '2026-12-29',
    title: 'Auto Adjust 3-Way Mode, Retired Legacy Scripts, Mandatory Locality & Undelivered Filter',
    tag: 'Release',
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
