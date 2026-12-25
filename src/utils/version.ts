/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.5';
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
    version: '1.8.5',
    date: '2026-12-25',
    title: 'Fix Duplicate Stacked Panels on SPA Soft Navigation (Sanitation Fee & Portal Routes)',
    tag: 'Latest',
    highlights: [
      'Broadcasts autobrow:builtin-route-sync on SPA route changes so built-in portal scripts whose route no longer matches unmount immediately (eliminating stacked "Challan print" + "SF Challan" panels in Sanitation Fee).',
      'Added instant history.pushState / replaceState / popstate route guards to all 6 non-HIPT built-in panel scripts (and wired route-sync into both HIPT scripts) with clean auto-unmount on leave and auto-remount on return.',
      'Preserved manual close suppression per URL so closing a panel on a route will not unexpectedly pop it back up until navigating away and returning.',
    ],
  },
  {
    version: '1.8.4',
    date: '2026-12-25',
    title: 'Fix Expand/Collapse Position Jump on All Draggable Modals & Panels',
    tag: 'Release',
    highlights: [
      'Upgraded drag-and-drop positioning across all extension floating UIs (HIPT HUD, Excel HUD, Zoom Dock, Element Blocker, Recorder Bar, Automation HUD) and all 8 built-in panel userscripts to use smart top/bottom edge anchoring.',
      'Bottom-half panels now anchor by CSS bottom so expanding grows upward and collapsing returns cleanly to the exact dragged bottom spot instead of jumping to the top.',
      'Top-half mid-screen panels remember their originally dragged top coordinate and automatically restore it after collapsing from a viewport-clamped expanded height.',
    ],
  },
  {
    version: '1.8.3',
    date: '2026-12-25',
    title: 'Draggable On-Page UIs, Built-in Script Overhaul, Theme-Matched Zoom/Blocker, Badge Contrast & Clock Picker',
    tag: 'Release',
    highlights: [
      'Fixed Pattern Matcher & LRU Cache diagnostic (standard @exclude wildcard-subdomain rules now match apex domains such as github.com/login as well as subdomains).',
      'Fixed toolbar active-script badge readability with crisp white text on deep indigo background across Chrome and Firefox (caps display at 99+); capped Version History strictly to the 3 latest releases.',
      'Made every on-page UI smoothly draggable with viewport clamping, 5px click-vs-drag guard, double-click snap-reset, and persisted positions — covering all 11 built-in portal scripts, HIPT HUD, Excel HUD, Zoom dock, Element Blocker picker, Action Recorder bar, Automation HUD, and starter templates.',
      'Overhauled Per-URL Zoom and Element Blocker modals to dynamically follow Light/Dark mode (no longer dark-only); removed preset zoom badges (Compact/Cozy/etc.) from Zoom modal and boosted typography/readability across both modals.',
      'Replaced raw time inputs in Automated Schedules with an interactive AM/PM Clock Time Picker with quick time chips and crisp Light/Dark contrast.',
      'Upgraded all 11 built-in portal scripts with adaptive dark mode, non-blocking 2-click close confirmation, visibility-aware repaints, SPA route hooks (replacing perpetual 700ms HIPT polling), Occupier Construction Type + blank Square No handling, fast polling in SF scripts, PIN deduplication, abort-close status pills for PT5/PT10, and centralized Logs/Theme/Drive prefs bridging.',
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
