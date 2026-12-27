/**
 * Single source of truth for Autobrow extension version and structured release history.
 * Always retains only the 3 latest changelog entries.
 */

export const EXTENSION_VERSION = '1.8.14';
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
    version: '1.8.14',
    date: '2026-12-27',
    title: '551/551 Kendo Capture, Print Due-Date Picker & Auto-Confirm, Compact Auto Adjust Panel',
    tag: 'Latest',
    highlights: [
      'Fixed loadKendoGridPage across Issue PT5 (v2.7.2), Calc Tax (v1.3.2), and Print Issued PT5 (v1.4.2) to wait for Kendo dataSource change / grid dataBound (plus matching ds.page()) and snapshot Array.from(ds.data()) instead of resolving prematurely on requestEnd — capturing all 551/551+ Issued PT5 rows in one batch.',
      'Fixed PT5 Print not downloading PDFs by closing #contextMenu first, auto-confirming the #modal_DueDate dialog (PrintDueDatePT10() Ok button), and adding an optional custom Due Date picker (applied across By page, By PIN, and Excel/CSV modes).',
      'Polished UIPT Auto Adjust PT5 (v2.9.1) to a sleek compact 236px panel matching SearchProperty & SF styling, with bottom-anchored drag, ResizeObserver auto-positioning, and smooth grid-row reveal for Cancel Close.',
    ],
  },
  {
    version: '1.8.13',
    date: '2026-12-27',
    title: 'Firefox Cross-Compartment CustomEvent Bridge Fix for Auto Sync Portal',
    tag: 'Release',
    highlights: [
      'Fixed Auto Sync Portal hanging at "Saving N properties…" on Firefox by routing all content-script-to-page CustomEvents through cloneInto() (dispatchToPage) and reading serialized JSON payloads across Gecko Xray compartments.',
      'Hardened sendSheetOp in Issue PT5 (v2.7.1), Calc Tax (v1.3.1), and Print Issued PT5 (v1.4.1) with JSON-stringified event details and a 35s safety timeout so bridge operations never hang silently.',
      'Coerced array-like Xray payloads safely in content.ts ingest listeners for both property records and Issued PT5 reconciliation.',
    ],
  },
  {
    version: '1.8.12',
    date: '2026-12-27',
    title: 'Shared UIPT Excel/CSV Sheet Workflow & Cross-Tab Status Sync',
    tag: 'Release',
    highlights: [
      'Added 1-click "Auto Sync Portal" inside the Shared Sheet card of Issue PT5 (v2.7.0), Calc Tax (v1.3.0), and Print Issued PT5 (v1.4.0) — captures SearchProperty & current-month Issued PT5 directly via Kendo #grid.dataSource and a silent background tab (zero fetch/XHR, zero Downloads access, respects active filters, preserves prior progress).',
      'Added persistent Excel (.xlsx/.xls) & CSV upload support matching the live SearchPropertyRecords.xlsx schema (Properties sheet, A1:N1) plus current-month Issued PT5 reconciliation (PT10_Issued_Search.xlsx / CSV) with Drive sync, replacement/removal tombstones, and live cross-tab broadcasts.',
      'Added the lightweight UIPT: Action Popover Auto-Scroll built-in script (v1.0.0) for /Property/SearchProperty* that smoothly reveals clipped #contextMenu popovers and hover sub-popovers (Others..., View, Calculate) without breaking hover or fighting manual scroll.',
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
