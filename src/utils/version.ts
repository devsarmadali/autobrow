/**
 * Single source of truth for Autobrow extension version and structured release history.
 */

export const EXTENSION_VERSION = '1.8.2';

export interface VersionReleaseEntry {
  version: string;
  date: string;
  title: string;
  tag: 'Latest' | 'Release' | 'Initial';
  highlights: string[];
}

export const VERSION_HISTORY: VersionReleaseEntry[] = [
  {
    version: '1.8.2',
    date: '2026-12-24',
    title: 'Google Re-Auth Fix, High-Contrast Dark Mode, Stacked Popup, Compact Schedule Modal & PIN Reset',
    tag: 'Latest',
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
  {
    version: '1.8.0',
    date: '2026-12-24',
    title: 'State Preservation, Per-URL Zoom Activation, Recorded Flow Runner & Sleek Popup',
    tag: 'Release',
    highlights: [
      'Preserved script enabled/disabled states across built-in updates, imports, deduplication, and Google Drive sync using dedicated stateUpdatedAt timestamps; added HIPT ledgers, config, and zoom rules to appDataFolder sync.',
      'Restricted the floating Zoom widget to URLs with an active saved custom zoom rule (hidden on unconfigured pages and destroyed immediately when reset/cleared).',
      'Fixed Recorded Automation Flow port matching (e.g. :90), added deterministic zero-eval MacroEngine execution for recorded flows across Firefox & Chrome, and added live storage sync in the Dashboard.',
      'Redesigned the Popup Banner to be compact and subtitle-free with a header Hard Refresh button, clickable <> editor links, icon-only Run buttons, stacked Record Flow / Smart Fill buttons, silent script toggles, and an inline Site Zoom stepper.',
    ],
  },
  {
    version: '1.7.9',
    date: '2026-12-24',
    title: 'Single-Mode Manual PIN Fill & Strict Zero Auto-Save Guard',
    tag: 'Release',
    highlights: [
      'Added Manual PIN lookup (case-insensitive, e.g. "v-8-5") with autocomplete datalist and Excel/CSV uploader directly in Single mode to fill any row from your uploaded spreadsheet.',
      'Enforced strict zero Auto-Save (blockAutoSave: true) for both Single-mode Manual PIN fills and manual single-row Bulk fills even when autoSaveInBulk is enabled.',
      'Kept Autonomous batch mode unchanged for hands-free sequential Bulk feeding and 1-by-1 System PIN arrears loops.',
    ],
  },
  {
    version: '1.7.8',
    date: '2026-12-24',
    title: 'Strict System PIN Single-Unit Search & 1-by-1 Arrears Loop',
    tag: 'Release',
    highlights: [
      'Enforced strict separation between Manual DB PIN (e.g. V-9-1) and portal HIPT System PIN (e.g. PH-060230205010-16) with zero alias overlap and isValidPortalSystemPin validation.',
      'Removed serialNo fallback from Property Search arrear lookups and added a strict single-row guard (requires Total Records == 1 and exactly 1 matching AG Grid row) before Add Arrear or Submit can execute.',
      'Stored mapped systemPin inside completion/arrear ledgers, displayed SysPIN labels in queue rows, and warned when Feed=Done units are skipped due to missing HIPT System PIN in the 1-by-1 autonomous arrears loop.',
    ],
  },
  {
    version: '1.7.7',
    date: '2026-12-24',
    title: 'Split Feed / Arrear Status, 6-Year Arrears (2020-21..2025-26) & Submit Workflow',
    tag: 'Release',
    highlights: [
      'Split Bulk status tracking into Feed Status and Arrear & Submit Status with independent persistent completion ledgers (autobrow_hipt_completed_ledger_v1 & autobrow_hipt_arrear_ledger_v1) and dual F:/A: queue badges.',
      'Added HIPT System PIN and 6-year Demand/Recovery columns (2020-21 through 2025-26) to hipt-schema.ts parsing, template generation, and CSV/XLSX status exports while keeping legacy single Status sheets compatible.',
      'Added live-verified Property Search automation for Add Arrear (12-input offcanvas drawer with mathematical verification & repair pass, plus already-exists toast handling) and SweetAlert2 Submit confirmation modal (remarks injection, optional pause-before-confirm or full auto-submit).',
    ],
  },
  {
    version: '1.7.6',
    date: '2026-12-22',
    title: 'Live-Verified Blank Square No Selection & Stale Cache Healing',
    tag: 'Release',
    highlights: [
      'Removed the hardcoded mock dcRateSquareNo ("64") default in hipt-schema.ts so blank Square No values stay blank on Off-Road Mauzas.',
      'Selected the live blank option (click / Enter) inside ng-select when Square No has only an empty option for a Mauza, keeping the N/A DC Rate table row intact and passing verification.',
      'Added one-time v1.7.6 config migration and cached bulk-queue sanitizer (sanitizeCachedBulkSquares) to clear stale "64" defaults persisted from earlier versions, plus allowEmptySkip in repair/filter retries.',
    ],
  },
  {
    version: '1.7.5',
    date: '2026-12-22',
    title: 'HIPT Off-Road Mauza Empty Square No Handling & Rate Verification',
    tag: 'Release',
    highlights: [
      'Preserved blank Square No, Killa No, and Khasra No columns in HIPT CSV/Excel imports and stopped Single-mode default Square No ("64") from bleeding across different Mauzas in hipt-schema.ts.',
      'Allowed empty-option Square No and Killa No skips (skipping square-filter table assertions when skipped while still rejecting mismatched non-empty options) in hipt-property-runner.ts.',
      'Waited up to 6s for Mauza DC Rate table rows to load when no square filter is required.',
    ],
  },
  {
    version: '1.7.4',
    date: '2026-12-18',
    title: 'Store-Safe Network Lockdown (Local Automation & Google Drive Sync Only)',
    tag: 'Release',
    highlights: [
      'Disabled remote @require/@resource fetching in SubresourceManager and removed CDN @require directives from built-in templates for strict Chrome Web Store & Mozilla AMO compliance.',
      'Removed outbound Webhook Dispatcher, Discord/Slack Notifier, GitHub Gist Sync, and disabled cross-origin GM_xmlhttpRequest proxying so user-initiated Google Drive AppData sync is the only outbound network integration.',
      'Removed hardcoded demo egress logs from Firewall & Defense and marked disabled built-in starter templates accurately as low risk.',
    ],
  },
  {
    version: '1.7.3',
    date: '2026-12-18',
    title: 'Hardened Element Blocker Picker Across All Feasible Pages & Root Mounting',
    tag: 'Release',
    highlights: [
      'Enabled Visual Element Blocker and the visual picker on all feasible pages (HTTP, HTTPS, non-standard ports such as http://116.0.52.43:90/PunjabHighway/, and local file:// pages) while rejecting only protected internal browser URLs and extension stores.',
      'Added direct activeTab executeTabScript fallback in the Popup before background/tab messaging, window focus + activeTab/file:// support in the Dashboard picker launcher, and clear separation from the "Copy CSS Selector" developer tool.',
      'Hardened element-blocker-picker.ts to mount on documentElement, enforce inline fixed positioning + pointer events on its host, show a crosshair cursor, intercept pointerdown/mousedown on SPAs, lock elements even on direct clicks without prior mousemove, and return explicit { mounted } diagnostics.',
    ],
  },
  {
    version: '1.7.2',
    date: '2026-12-18',
    title: 'In-Place Built-in Script Updates & Automatic Duplicate Cleanup',
    tag: 'Release',
    highlights: [
      'Updated script import, New Script save, bulk restore, Google Drive smart-merge, and Gist sync to match built-in portal scripts by canonical identity regardless of third-party or missing @namespace, replacing them in-place instead of creating duplicates.',
      'Added automatic built-in deduplication in storage.getScripts() that collapses co-existing built-in + legacy duplicate copies, keeps the highest semantic version while preserving enabled state and createdAt, and tombstones removed duplicate IDs.',
      'Added builtinUserModified tracking and semantic version comparison so unmodified built-in scripts upgrade automatically with new releases without overwriting user-edited or higher-version copies.',
    ],
  },
  {
    version: '1.7.1',
    date: '2026-12-17',
    title: 'Direct Tab Injection & Instant Rule Apply for Visual Element Blocker',
    tag: 'Release',
    highlights: [
      'Fixed Pick Element failing on already-open tabs by injecting element-blocker-picker.js directly from background via message.tabId rather than requiring content.js to already be attached.',
      'Removed heavy webext/builtin-portal-scripts transitive dependency from element-blocker-picker.ts so the injected picker stays lightweight and fast.',
      'Applied updated element-blocker CSS directly to the active document upon saving a rule so already-open tabs hide picked elements immediately without a page reload.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-17',
    title: 'Lightweight Visual Element Blocker & Google Drive Filter Sync',
    tag: 'Release',
    highlights: [
      'Added a lightweight uBlock-style Visual Element Blocker module that injects clean display:none CSS at document_start so picked elements never render on page load.',
      'Built an on-demand visual element picker with hover highlighting, parent/child depth stepping (mouse wheel or arrow keys), live match counter, preview-hide toggle, editable CSS selector, and scope selection (Domain, Exact URL, Prefix, All Sites).',
      'Added full management in the Toolbar Popup and Dashboard (Element Blocker tab) with global pause/enable toggle, per-rule enable/remove switches, JSON import/export, and automatic Google Drive AppData cloud sync alongside scripts (including deletion tombstones).',
    ],
  },
  {
    version: '1.6.6',
    date: '2026-12-17',
    title: 'User-Initiated HIPT HUD, Session-Scoped Bulk Resume & Pending-Only Processing',
    tag: 'Release',
    highlights: [
      'Gated HIPT Property HUD behind off-by-default hiptHudAutoMount setting (matching Excel Batch HUD) and disabled legacy built-in HIPT userscripts by default with one-time v1.6.6 upgrade migration.',
      'Set Single-mode singleAutoRun default to false so Punjab Highway pages never auto-fill uninvited; user-started Autonomous Bulk sessions stay active across back-and-forth URL transitions until stopped or browser close.',
      'Enforced strictly Pending-only bulk row execution (skipping Done, Filled, Error, Skipped, and completed-ledger units unless explicitly overridden).',
    ],
  },
  {
    version: '1.6.5',
    date: '2026-12-16',
    title: 'Multi-Select Scripts, Cleaned Macros & Autobrow Script Branding',
    tag: 'Release',
    highlights: [
      'Removed the redundant Tags filter strip from Scripts and added multi-select checkboxes (including Shift+Click range select and Select all) with a bulk toolbar to Enable, Disable, Export ZIP, or Delete multiple scripts in one action.',
      'Removed redundant demo preset workflows from Macros & Flows with one-time auto-cleanup, support for deleting the final workflow, and a clean empty state for recording or creating new flows.',
      'Tailored all 11 built-in portal scripts and duplicate notices to @namespace autobrow and @author Autobrow with automatic in-place upgrade of previously stored third-party namespace headers.',
    ],
  },
  {
    version: '1.6.4',
    date: '2026-12-16',
    title: 'Pre-Loaded Cross-Browser Portal Scripts & Bulk Import/Export',
    tag: 'Release',
    highlights: [
      'Pre-loaded all 11 refined Excise / SF / Punjab Highway portal userscripts as native cross-browser built-in modules executing in the page MAIN world on both Firefox MV2 and Chrome MV3, upgrading legacy imports in-place with zero eval() or dynamic innerHTML.',
      'Fixed Chrome MV3 custom userscript registration for :port, ?query, and @include URLs and routed @grant none scripts to native MAIN world without Document.prototype.querySelector wrapping so jQuery, Kendo, and Angular selectors work reliably.',
      'Added multi-file bulk import (.user.js, .js, Autobrow/Tampermonkey .json, Violentmonkey .zip) and 1-click bulk JSON/ZIP export in Scripts, plus Built-in status badges and Chrome userScripts diagnostics.',
    ],
  },
  {
    version: '1.6.3',
    date: '2026-12-15',
    title: 'HIPT Empty-Table Placeholder Guard & DC Rate Square Filter Recovery',
    tag: 'Release',
    highlights: [
      'Added explicit verification that "No owner added yet." and "No occupier added yet." placeholder rows are cleared before confirming Add or allowing Save.',
      'Added DC Rate Square No single-square verification (col 1 check) with automatic clear-all and re-select recovery whenever a slow Mauza response leaves unfiltered squares in the rate table.',
    ],
  },
  {
    version: '1.6.2',
    date: '2026-12-15',
    title: 'HIPT Per-Occupier Construction Type & Strict Post-Add Validation/Retry',
    tag: 'Release',
    highlights: [
      'Updated HIPT automation workflow for the live portal change moving Construction Type into Occupier Information (supporting both single values and pipe-separated per-occupier values like RCC | Non-RCC).',
      'Added strict post-Add verification on Owner and Occupier sections: detects missing rows, extracts Angular .invalid-feedback and ngx-toastr errors, auto-heals 0 -> 1 Cover Area and empty required fields whose target exists, and retries before failing clearly.',
    ],
  },
  {
    version: '1.6.1',
    date: '2026-12-15',
    title: 'HIPT Autonomous Multi-Unit Mode, PropertySearch Loop & 0→1 Area Safeguard',
    tag: 'Release',
    highlights: [
      'Added full Autonomous Batch Mode in Bulk Excel: automatically clicks "+ Add New Property" from Property Search, fills, cross-checks, clicks Save, waits for confirmed ngx-toastr / resetProperty() / redirect outcomes, marks Done, and continues across all pending units.',
      'Normalized 0 or non-positive Occupier Cover Area and Total Land Area values to "1" at both CSV/Excel parse time and form-fill runtime to satisfy HIPT Angular Validators.min(1).',
      'Added portable CI test paths and automatic stop-on-error / duplicate-PIN (HTTP 409) protection so failed saves never mark a unit Done.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-15',
    title: 'HIPT Property HUD: Single & Bulk Excel/CSV Automation with Permanent Done Tracking',
    tag: 'Release',
    highlights: [
      'Added dedicated HIPT Property HUD (hipt-hud.js) supporting Single Mode (static defaults) and Bulk Excel/CSV Mode with multi-owner, multi-occupier, DC Rate multi-select, and Organization toggle automation.',
      'Embedded the verified live Angular dropdown catalog (7 Residential + 171 Commercial building types, 66 DC Rate towns, Mauzas, portions) plus a read-only Scan Live Dropdowns inspector and 1-click template download.',
      'Added internal unique PIN tracking across clusters sharing Property Numbers, permanent cross-restart Done persistence in chrome.storage.local + localStorage, CSV status write-back export, and duplicate-feed confirmation guard.',
    ],
  },
  {
    version: '1.5.3',
    date: '2026-12-12',
    title: 'Excel HUD Per-Prompt Suffix, One-Shot Post-Batch Audit & Anti-Loop Guard',
    tag: 'Release',
    highlights: [
      'Added collapsible Prompt Suffix & Post-Batch section in the Excel Batch HUD to append configurable Drive upload instructions to every prompt.',
      'Added automatic one-shot post-batch audit prompt once all target rows complete, returning missing row/scene numbers in a clean code block or NONE.',
      'Added task-level already-checked and zero-row guards (postBatchChecked) to stop repeated post-batch prompts and prevent infinite check loops.',
    ],
  },
  {
    version: '1.5.2',
    date: '2026-12-09',
    title: 'One-Click Google Sign-In with Privately Bundled OAuth Client ID',
    tag: 'Release',
    highlights: [
      'Added private build-time Google OAuth Client ID injection (VITE_GOOGLE_OAUTH_CLIENT_ID) kept out of tracked git source and hidden from extension storage.',
      'Simplified the signed-out Google Sign-In section to show only the clean Sign in with Google button with zero configuration clutter for end users.',
    ],
  },
  {
    version: '1.5.1',
    date: '2026-12-09',
    title: 'GitHub Pages application/json Auto-Update Feed for Firefox',
    tag: 'Release',
    highlights: [
      'Switched self-hosted Firefox gecko.update_url from GitHub Releases (application/octet-stream) to GitHub Pages (application/json) so Firefox background updates and Check for Updates parse updates.json reliably.',
      'Automated GitHub Pages deployment of updates.json alongside each signed Mozilla AMO release.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-09',
    title: 'Tiny-Icon Page Utilities: Hard Refresh & Per-URL Zoom Profiles + 4 Templates',
    tag: 'Release',
    highlights: [
      'Added on-demand Tiny Floating Icon dock for Hard Refresh on all URLs (cache-bypassing tabs.reload + Shift+Click site CacheStorage wipe) and Per-URL Zoom Profiles Manager.',
      'Added Zoom Profile system with reusable named presets (Compact, Cozy, Default, Read, Focus, Large + custom profiles) and individual Exact URL, URL Prefix, and Domain auto-apply rules.',
      'Added 4 new tiny-icon automation templates in Automation Templates (Hard Refresh Mini-Icon, Per-URL Zoom Profiles, Quick Scroll Top/Bottom Mini-Icons, Reading Focus Filter).',
    ],
  },
  {
    version: '1.4.5',
    date: '2026-12-08',
    title: 'GitHub Releases Auto-Update Pipeline for Self-Hosted Firefox .xpi',
    tag: 'Release',
    highlights: [
      'Added automated GitHub Actions build, Mozilla AMO signing, updates.json SHA-256 manifest generation, and GitHub Release publishing on version bumps.',
      'Embedded gecko.update_url support for automatic in-place Firefox extension updates across future releases.',
    ],
  },
  {
    version: '1.4.4',
    date: '2026-12-07',
    title: 'Static-File Injection, Clean Manifests & Safe DOM Tests',
    tag: 'Release',
    highlights: [
      'Replaced dynamic MAIN-world keep-alive and HUD pending-action function injections with packaged static entrypoints (keepalive-main.js), removing all tabs.executeScript({ code }) and inline <script> string injection.',
      'Stripped Firefox-only browser_specific_settings keys from Chrome MV3 manifests while preserving Gecko and Gecko Android metadata on Firefox builds.',
      'Added dedicated unit tests covering XSS-safe DOM builders (dom-safe.ts) and zero-eval tab script dispatch (runSafeScriptInTab).',
    ],
  },
  {
    version: '1.4.3',
    date: '2026-12-07',
    title: 'AMO & Store Security Hardening Pass',
    tag: 'Release',
    highlights: [
      'Removed all dynamic eval / new Function() execution paths across automation runtime, scheduler, batch orchestrator, and editor test runner in favor of native chrome.userScripts.execute() and direct message dispatch.',
      'Replaced all dynamic innerHTML updates across Excel Batch HUD, Automation HUD, Toast notifications, and ProseMirror fallbacks with safe createElement/textContent DOM nodes.',
      'Configured unminified readable Firefox bundles, Firefox Android min-version metadata, and compile-time elimination of Chrome-only APIs from Firefox builds.',
    ],
  },
  {
    version: '1.4.2',
    date: '2026-11-29',
    title: 'Strict Per-Turn Image Completion & Alternate-Row Skip Fix',
    tag: 'Release',
    highlights: [
      'Enforced strict per-turn image ownership and a 3-second quiet stability window so late-finishing images from a previous turn or Stop-button flickers cannot skip the next row in normal or missed-row re-run mode.',
      'Added pre-paste generation wait so the next prompt is never pasted/submitted while the previous image is still generating, plus enhanced progressbar / "Creating image" detection and composer text checks.',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-11-29',
    title: 'Collapsible Re-run Missed Rows / Scenes Selector in Excel Batch HUD',
    tag: 'Release',
    highlights: [
      'Added a collapsible "Re-run Missed Rows / Scenes" drawer inside the Excel Batch HUD so users can paste missed row/scene numbers (one per line, commas, or ranges) and re-run only those prompts without losing overall batch progress.',
      'Supports both Scene/Prompt numbering (1 = first prompt after header) and raw Excel Row numbering (Row 1 = Header).',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-11-28',
    title: 'Google Account Sign-In & Cross-PC Cloud Sync (Google Drive AppData)',
    tag: 'Release',
    highlights: [
      'Added Sign in with Google (OAuth 2.0) to store each user’s scripts, settings, CV profiles, macros, schedules, encrypted vault, and Excel batch sessions in their private Google Drive appDataFolder.',
      'Automatic cross-PC & cross-browser hydration on sign-in with smart timestamp merging, deletion tombstones, silent token refresh, and background multi-PC polling.',
      'Preserved GitHub Private Gist sync alongside Google Account Sync as an optional developer backup.',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-11-28',
    title: 'On-Demand Excel HUD, Multi-Site URL Rules, 500-Row Engine & Version History',
    tag: 'Release',
    highlights: [
      'Disabled automatic Excel Batch HUD popup on ChatGPT page loads by default — launch cleanly via Popup or Alt+Shift+H, or opt in to auto-open per site in Settings.',
      'Made Excel Batch HUD target websites & URL patterns configurable for any domain or project URL.',
      'Expanded Excel Batch Runner batch capacity from 200 rows to 500 rows per spreadsheet session.',
      'Kept all built-in starter & automation template scripts disabled by default unless explicitly enabled in Settings or remixed for custom use.',
      'Added dynamic manifest version synchronization and this in-app Version History changelog.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-11-27',
    title: 'Minimalist UI/UX Redesign & High-Contrast Dual Theme',
    tag: 'Release',
    highlights: [
      'Redesigned Popup and Options Dashboard with sleek hairline script rows, unified launcher controls, and on-demand collapsible utilities.',
      'Standardized Inter + JetBrains Mono typography scale and WCAG-compliant dark/light Slate surfaces across all views and floating HUDs.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-11-25',
    title: 'Lazy Runtime Architecture & Resilient ChatGPT Image Recovery',
    tag: 'Release',
    highlights: [
      'Decoupled content script into an ultra-lightweight bootstrapper with on-demand injection for Excel HUD, Recorder, and Userscript runtimes.',
      'Added generated-image placeholder detection, unavailable-preview tile Retry recovery, and 30s-to-15m automatic error backoff.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-11-12',
    title: 'Initial Autobrow Automation Suite',
    tag: 'Initial',
    highlights: [
      'Userscript manager with GM_* bridge, MV3 chrome.userScripts & Firefox support, Smart CV Autofill, Macro Studio, Credential Vault, and Gist Cloud Sync.',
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
