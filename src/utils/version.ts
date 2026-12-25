/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.6';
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
    version: '1.8.6',
    date: '2026-12-25',
    title: 'Seamless Panel Expand/Collapse, Instant SPA Route Sync & Adaptive Sanitation Fee Automation',
    tag: 'Latest',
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
