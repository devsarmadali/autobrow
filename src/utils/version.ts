/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.22';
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
    version: '1.8.22',
    date: '2026-12-30',
    title: 'Single-Row Compact Toolbar for Auto Adjust PT5',
    tag: 'Latest',
    highlights: [
      'Converted Auto Adjust PT5 (v3.0.2) from a two-row stacked panel into a compact single-row horizontal toolbar (32px height) with status, Auto / C / C+A selector, On/Off switch, Stop button, and inline Cancel slide-in all on one row.',
    ],
  },
  {
    version: '1.8.21',
    date: '2026-12-30',
    title: 'Minimal Auto Adjust Panel & Full Multi-Batch Auto Sync Portal',
    tag: 'Release',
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
