/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.7';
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
    version: '1.8.7',
    date: '2026-12-25',
    title: 'Fix HIPT Comma-Formatted Cover Area, Resilient Reload-on-Error & Submit Workflow',
    tag: 'Latest',
    highlights: [
      'Stripped commas from Google Sheets area fields (e.g. "1,080", "54,000", "240,000") so HTML number inputs never clear Cover Area or Total Land Area during fill, and normalized invalid "Under Construction/Demolished" Owner Type values to "Regular".',
      'Added stronger Occupier/Owner self-healing on retry and made autonomous bulk, arrear, and submit batches mark failed units as Error, reload the page fresh, and continue automatically with the next pending unit.',
      'Added full "Submitted" status tracking and a one-click "Submit Filled/Done" batch workflow for Feed=Done & Arrear=Filled/Done units with valid HIPT System PINs.',
    ],
  },
  {
    version: '1.8.6',
    date: '2026-12-25',
    title: 'Seamless Panel Expand/Collapse, Instant SPA Route Sync & Adaptive Sanitation Fee Automation',
    tag: 'Release',
    highlights: [
      'Panels anchored near the bottom now expand smoothly upward and collapse straight back down with no position jump (the expanded body is capped to the room above the panel, and old saved positions migrate automatically).',
      'Built-in portal panels appear instantly on soft-navigated routes (Angular/React style pages) without a reload, using a lightweight local route detector.',
      'Sanitation Fee scripts now use adaptive waits that move on the instant the portal answers, extend only while it is busy, detect the last page live, skip empty PIN searches in about a second, and no longer click behind the search panel backdrop.',
    ],
  },  {
    version: '1.8.5',
    date: '2026-12-25',
    title: 'Fix Duplicate Stacked Panels on SPA Soft Navigation (Sanitation Fee & Portal Routes)',
    tag: 'Release',
    highlights: [
      'Broadcasts autobrow:builtin-route-sync on SPA route changes so built-in portal scripts whose route no longer matches unmount immediately (eliminating stacked "Challan print" + "SF Challan" panels in Sanitation Fee).',
      'Added instant history.pushState / replaceState / popstate route guards to all 6 non-HIPT built-in panel scripts (and wired route-sync into both HIPT scripts) with clean auto-unmount on leave and auto-remount on return.',
      'Preserved manual close suppression per URL so closing a panel on a route will not unexpectedly pop it back up until navigating away and returning.',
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
