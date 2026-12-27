/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.11';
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
    version: '1.8.11',
    date: '2026-12-27',
    title: 'Semi-Monthly Drive Script Archives, UIPT Calc Tax Script & Dynamic Auto-Adjust PT5',
    tag: 'Latest',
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
  {
    version: '1.8.9',
    date: '2026-12-26',
    title: 'Global Scripts Engine Toggle, Compact Panels & UIPT Adaptive Overhaul',
    tag: 'Release',
    highlights: [
      'Added a central ON/OFF power toggle next to "On this page" in the popup banner to pause or resume the entire script engine (blocks auto-injection, manual runs, and schedules while showing an OFF badge on the toolbar icon).',
      'Overhauled UIPT scripts (uipt-pt5-challan v2.3.0, uipt-auto-adjust-pt5 v2.7.0, newproperty-submit v1.3.0, uipt-dc-value v2.2.0) with adaptive waits (jQuery.active, #wrap lightbox_me, Kendo loading masks), direct Kendo pagination, preserved real-click row menus hardened with #hdnPin checks, and added Stop/Current Year/Combined pre-issuance controls plus the new UIPT: Print Issued PT5 Challan script (/PT10/SearchIssuedPT10*).',
      'Fixed missing Search Properties panel detection by broadening route matching and upgrading stale built-in scripts cleanly, aligned mode tabs across all panels (By page/Bulk/Auto left; By PIN/Manual right), and narrowed collapsed panels with smooth width expansion transitions.',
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
