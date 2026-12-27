/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.16';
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
    version: '1.8.16',
    date: '2026-12-27',
    title: 'Leave PT5 Print Due Date Untouched When Optional Date Is Blank',
    tag: 'Latest',
    highlights: [
      'Fixed Print Issued PT5 (v1.4.4) so when the optional Due Date field is cleared/blank, #txtDueDate and its Kendo DatePicker inside #modal_DueDate are never touched — preventing the "Inalid Due date formate i-e [dd/mm/yyyy]" validation error and printing cleanly with the portal default due date.',
    ],
  },
  {
    version: '1.8.15',
    date: '2026-12-27',
    title: 'Full Multi-Page Kendo Capture, Locality Filter Sync & Collapsed Stop Button',
    tag: 'Release',
    highlights: [
      'Fixed loadKendoGridPage across Issue PT5 (v2.7.3), Calc Tax (v1.3.3), and Print Issued PT5 (v1.4.3) to wait strictly for the server HTTP response (requestEnd) first, read e.response.Data.slice() directly (eliminating the 250/500 page-1 cap), and only fall back to change/dataBound fired strictly after requestEnd.',
      'Added a clean Locality badge inside the expanded Shared Sheet card and automatic cross-tab Locality filter sync (#ddllocalityeto) so your selected locality stays applied across both SearchProperty and Issued PT5.',
      'Added a compact Stop button (#miniStopBtn) right inside the collapsed panel header of Issue PT5, Calc Tax, and Print Issued PT5 so running jobs can be stopped in 1 click without expanding the panel.',
    ],
  },
  {
    version: '1.8.14',
    date: '2026-12-27',
    title: '551/551 Kendo Capture, Print Due-Date Picker & Auto-Confirm, Compact Auto Adjust Panel',
    tag: 'Release',
    highlights: [
      'Fixed loadKendoGridPage across Issue PT5 (v2.7.2), Calc Tax (v1.3.2), and Print Issued PT5 (v1.4.2) to wait for Kendo dataSource change / grid dataBound (plus matching ds.page()) and snapshot Array.from(ds.data()) instead of resolving prematurely on requestEnd — capturing all 551/551+ Issued PT5 rows in one batch.',
      'Fixed PT5 Print not downloading PDFs by closing #contextMenu first, auto-confirming the #modal_DueDate dialog (PrintDueDatePT10() Ok button), and adding an optional custom Due Date picker (applied across By page, By PIN, and Excel/CSV modes).',
      'Polished UIPT Auto Adjust PT5 (v2.9.1) to a sleek compact 236px panel matching SearchProperty & SF styling, with bottom-anchored drag, ResizeObserver auto-positioning, and smooth grid-row reveal for Cancel Close.',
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
