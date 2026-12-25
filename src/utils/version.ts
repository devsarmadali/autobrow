/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.3';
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
    version: '1.8.3',
    date: '2026-12-25',
    title: 'Draggable On-Page UIs, Built-in Script Overhaul, Theme-Matched Zoom/Blocker, Badge Contrast & Clock Picker',
    tag: 'Latest',
    highlights: [
      'Fixed Pattern Matcher & LRU Cache diagnostic (standard @exclude wildcard-subdomain rules now match apex domains such as github.com/login as well as subdomains).',
      'Fixed toolbar active-script badge readability with crisp white text on deep indigo background across Chrome and Firefox (caps display at 99+); capped Version History strictly to the 3 latest releases.',
      'Made every on-page UI smoothly draggable with viewport clamping, 5px click-vs-drag guard, double-click snap-reset, and persisted positions — covering all 11 built-in portal scripts, HIPT HUD, Excel HUD, Zoom dock, Element Blocker picker, Action Recorder bar, Automation HUD, and starter templates.',
      'Overhauled Per-URL Zoom and Element Blocker modals to dynamically follow Light/Dark mode (no longer dark-only); removed preset zoom badges (Compact/Cozy/etc.) from Zoom modal and boosted typography/readability across both modals.',
      'Replaced raw time inputs in Automated Schedules with an interactive AM/PM Clock Time Picker with quick time chips and crisp Light/Dark contrast.',
      'Upgraded all 11 built-in portal scripts with adaptive dark mode, non-blocking 2-click close confirmation, visibility-aware repaints, SPA route hooks (replacing perpetual 700ms HIPT polling), Occupier Construction Type + blank Square No handling, fast polling in SF scripts, PIN deduplication, abort-close status pills for PT5/PT10, and centralized Logs/Theme/Drive prefs bridging.',
    ],
  },
  {
    version: '1.8.2',
    date: '2026-12-24',
    title: 'Google Re-Auth Fix, High-Contrast Dark Mode, Stacked Popup, Compact Schedule Modal & PIN Reset',
    tag: 'Release',
    highlights: [
      'Fixed Google Sync "interaction_required" errors on manual Sync Now / Pull from Cloud by automatically falling back to interactive OAuth re-auth when the 1-hour access token expires, and added an inline Reconnect Google button.',
      'Boosted dark-mode typography and border contrast across the dashboard and popup; moved extension version below Autobrow title, upgraded New Script to a prominent soft pill button, stacked Site Zoom + Blocker in one compact row with bold zoom %, added Schedules shortcut in header & More Tools, and auto-closed the popup when launching HUDs.',
      'Redesigned the Create/Edit Schedule modal to be compact, low-height, and responsive with side-by-side layout.',
      'HIPT Single mode now keeps blank PIN filling static defaults, rejects non-matching PINs with an error (never falling back to defaults), and automatically clears the Manual PIN field after a successful fill.',
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-24',
    title: 'Drive Processing Sync, Sleek Popup Banner, <all_urls> Guard & Scheduler Overhaul',
    tag: 'Release',
    highlights: [
      'Added dedicated passive JSON sync (autobrow-processing-files-v1.json) in private Google Drive appDataFolder for Excel/CSV batch tasks, HIPT bulk state, completion & arrear ledgers, execution logs, datasets, and resume cursors with compaction & loop guards.',
      'Overhauled the Popup Banner for instant startup (removed heavy sync import), domain-scoped HUD rows (HIPT & Excel only appear on matching sites), 3-button quick actions (Record / Smart Fill / Hard Reload), single top New Script button, single header Settings entry, and larger readable typography & controls.',
      'Added explicit confirmation warning before saving any userscript targeting <all_urls> / *://*/*.',
      'Overhauled Automated Scheduler: auto-derives real @match URLs (never dummy URLs), adds Daily/Weekly time-of-day, One-Time date/time, and Interval modes, adds Edit modal, existing-tab reuse, alarm reconciliation, real tab-load waiting, and Google Drive auto-sync.',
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
