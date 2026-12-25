/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.8';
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
    version: '1.8.8',
    date: '2026-12-25',
    title: 'HIPT Retry Error Units & Edit Arrears Submodule',
    tag: 'Latest',
    highlights: [
      'Added one-click "Retry Errors" and "Retry Arrear Errors" buttons in the HIPT HUD to reset failed units back to Pending and re-run them automatically, plus direct single-row retry on errored units without extra confirmation prompts.',
      'Added a new "Edit Arrears" tab in Bulk mode targeting /main/arrear/arrearSearch to edit 6-year arrears (2020-21..2025-26) against the existing CSV/Excel schema in single (by Manual/System PIN or active row) or bulk mode (Error Units or All Units).',
      'Handled live Arrear Search quirks: preserves default Division/District/Tehsil filters, scrolls the virtualized AG Grid right to mount the Action menu, verifies all 12 yearly Payable/Paid inputs via aria-label, skips Save when unchanged, and reloads fresh on error to keep batches running.',
    ],
  },
  {
    version: '1.8.7',
    date: '2026-12-25',
    title: 'Fix HIPT Comma-Formatted Cover Area, Resilient Reload-on-Error & Submit Workflow',
    tag: 'Release',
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
