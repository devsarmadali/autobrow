/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.12';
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
    version: '1.8.12',
    date: '2026-12-27',
    title: 'Shared UIPT Excel/CSV Sheet Workflow & Cross-Tab Status Sync',
    tag: 'Latest',
    highlights: [
      'Added 1-click "Auto Sync Portal" inside the Shared Sheet card of Issue PT5 (v2.7.0), Calc Tax (v1.3.0), and Print Issued PT5 (v1.4.0) — captures SearchProperty & current-month Issued PT5 directly via Kendo #grid.dataSource and a silent background tab (zero fetch/XHR, zero Downloads access, respects active filters, preserves prior progress).',
      'Added persistent Excel (.xlsx/.xls) & CSV upload support matching the live SearchPropertyRecords.xlsx schema (Properties sheet, A1:N1) plus current-month Issued PT5 reconciliation (PT10_Issued_Search.xlsx / CSV) with Drive sync, replacement/removal tombstones, and live cross-tab broadcasts.',
      'Added the lightweight UIPT: Action Popover Auto-Scroll built-in script (v1.0.0) for /Property/SearchProperty* that smoothly reveals clipped #contextMenu popovers and hover sub-popovers (Others..., View, Calculate) without breaking hover or fighting manual scroll.',
    ],
  },
  {
    version: '1.8.11',
    date: '2026-12-27',
    title: 'Semi-Monthly Drive Script Archives, UIPT Calc Tax Script & Dynamic Auto-Adjust PT5',
    tag: 'Release',
    highlights: [
      'Added accumulating semi-monthly Google Drive ZIP script archives (1st & 15th of every month, even if unchanged) with background catch-up, manual Archive Now, archive browser, download, restore, and delete controls in Settings.',
      'Added the new UIPT: Calculate Bulk Tax + Unit Tax & Balance built-in script (/Property/SearchProperty*) supporting Bulk Tax page-by-page (#btnBulkTaxCal) and By PIN Calculate → Tax followed by Calculate → Balance (handling the leading-space #li_taxcal quirk, preserving real-click row selection + #hdnPin checks, and adaptive waits).',
      'Upgraded UIPT Auto Adjust PT5 (v2.9.0) with strict per-tab download & %PDF-1.7 (JVBERi0) correlation so unrelated downloads never trigger premature closes, keeps tabs open on errors/timeouts, opens challan popups in the background without stealing focus, and engages non-throttled background keep-alive across all running portal automation scripts.',
    ],
  },
  {
    version: '1.8.10',
    date: '2026-12-26',
    title: 'Seamless UI/UX Polish, Smooth Accordions & Cross-Panel Motion',
    tag: 'Release',
    highlights: [
      'Added GPU-accelerated motion primitives (tab fade-ins, modal/popover enter transitions, smooth CSS grid accordions for Popup More Tools and Options Advanced nav), frosted glass headers/footers, and full prefers-reduced-motion support.',
      'Polished the Popup and Options with synchronized Engine ON/OFF power pills, a clear paused footer indicator, debounced toast timers, active sidebar accent bars, Element Blocker in Ctrl+K Command Palette, and Escape/backdrop-dismiss plus smooth minute typing in Task Scheduler & ClockTimePicker.',
      'Refined floating in-page widgets with custom cross-browser range slider styling on the Zoom popover, frosted translucent Element Blocker picker card, and tactile press states, focus rings, and thin scrollbars across the HIPT HUD.',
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
