import { UserScript, CVProfile, ScriptLog, ScrapedDataset, ElementBlockRule } from '../types/script';
import { sanitizeScriptCode } from './security';
import { EXCEL_BATCH_MATCH_PATTERNS, EXCEL_BATCH_TARGET_URL, normalizeExcelUrlPatterns } from './matcher';
import { sendRuntimeMessage } from './webext';
import {
  buildScopeTarget,
  ELEMENT_BLOCKER_DELETED_KEY,
  ELEMENT_BLOCKER_STORAGE_KEY,
  sanitizeBlockSelector,
} from './element-blocker';
import {
  BUILTIN_PORTAL_SCRIPTS,
  compareScriptVersions,
  deduplicateBuiltinPortalScripts,
  findBuiltinPortalEntryByLegacyName,
  getBuiltinPortalEntry,
  hasLegacyThirdPartyNamespace,
  isBuiltinPortalScript,
  isBuiltinPortalScriptUnmodified,
} from './builtin-portal-scripts';

const STORAGE_KEYS = {
  SCRIPTS: 'autobrow_scripts',
  DELETED_SCRIPTS: 'autobrow_deleted_script_ids',
  CV_PROFILES: 'autobrow_cv_profiles',
  LOGS: 'autobrow_logs',
  SETTINGS: 'autobrow_settings',
  SCRIPT_STORAGE_PREFIX: 'autobrow_gm_',
  DATASETS: 'autobrow_datasets',
  MIGRATION_V13: 'autobrow_migration_v13_done',
  MIGRATION_V166: 'autobrow_migration_v166_done',
  MIGRATION_V189: 'autobrow_migration_v189_done',
  BLOCKED_ELEMENTS: ELEMENT_BLOCKER_STORAGE_KEY,
  DELETED_BLOCKED_ELEMENTS: ELEMENT_BLOCKER_DELETED_KEY,
};

export const EXCEL_DEFAULT_MAX_ROWS = 500;

export const STARTER_SCRIPT_IDS = [
  'script-cv-autofill',
  'script-batch-clicker',
  'script-file-downloader',
  'script-chatgpt-excel-batch',
  'script-hard-refresh',
  'script-zoom-profiles',
] as const;

export function isStarterTemplateScript(script: Pick<UserScript, 'id'>): boolean {
  return (STARTER_SCRIPT_IDS as readonly string[]).includes(script.id);
}

export interface ExtensionSettings {
  scriptsEnabled?: boolean;
  showBadgeCount: boolean;
  developerModeNoticeDismissed: boolean;
  theme: 'dark' | 'light' | 'system';
  logRetentionLimit: number;
  excelBatchUrlPatterns?: string[];
  /** When false (default), Excel Batch HUD never auto-opens on page load; user launches it manually via Popup or Alt+Shift+H. */
  excelBatchAutoMount?: boolean;
  /** When false (default), HIPT Property HUD never auto-opens on page load unless user launches it manually or has an active autonomous bulk session in this browser session. */
  hiptHudAutoMount?: boolean;
  /** Maximum spreadsheet rows loaded per Excel Batch session (default 500). */
  excelMaxRows?: number;
  /** When false (default), built-in starter/template scripts stay disabled unless enabled here or remixed into a custom script. */
  enableStarterScripts?: boolean;
  /** When true, displays the tiny Hard Refresh floating mini-icon on all websites. */
  enableHardRefreshWidget?: boolean;
  /** When true, displays the tiny Per-URL Zoom Profiles mini-icon on all websites. */
  enableZoomProfileWidget?: boolean;
  /** When true (default), Visual Element Blocker hides matching blocked DOM elements on matching URLs at document_start. */
  enableElementBlocker?: boolean;
}

const DEFAULT_SETTINGS: ExtensionSettings = {
  scriptsEnabled: true,
  showBadgeCount: true,
  developerModeNoticeDismissed: false,
  theme: 'light',
  logRetentionLimit: 200,
  excelBatchUrlPatterns: [...EXCEL_BATCH_MATCH_PATTERNS],
  excelBatchAutoMount: false,
  hiptHudAutoMount: false,
  excelMaxRows: EXCEL_DEFAULT_MAX_ROWS,
  enableStarterScripts: false,
  enableHardRefreshWidget: false,
  enableZoomProfileWidget: false,
  enableElementBlocker: true,
};

export const DEFAULT_CV_PROFILE: CVProfile = {
  id: 'default-profile',
  name: 'Primary Resume',
  isDefault: true,
  personal: {
    firstName: 'Alex',
    lastName: 'Morgan',
    fullName: 'Alex Morgan',
    email: 'alex.morgan.dev@example.com',
    phone: '+1 (555) 234-5678',
    address: '123 Innovation Way',
    city: 'San Francisco',
    state: 'CA',
    postalCode: '94105',
    country: 'United States',
    linkedin: 'https://linkedin.com/in/alex-morgan-sample',
    github: 'https://github.com/alex-morgan',
    portfolio: 'https://alexmorgan.dev',
    summary: 'Senior Software Engineer with 7+ years of experience specializing in frontend architecture, browser automation, TypeScript, and high-performance web applications.',
  },
  experience: [
    {
      company: 'TechFlow Solutions',
      position: 'Senior Full Stack Engineer',
      startDate: '2021-03',
      endDate: 'Present',
      current: true,
      description: 'Architected scalable web apps, improved performance by 40%, and led the frontend automation initiative.',
    },
    {
      company: 'Alpha Digital Labs',
      position: 'Software Engineer',
      startDate: '2018-06',
      endDate: '2021-02',
      current: false,
      description: 'Developed modern web dashboards using React, Node.js, and automated end-to-end testing workflows.',
    },
  ],
  education: [
    {
      institution: 'University of California, Berkeley',
      degree: 'Bachelor of Science',
      field: 'Computer Science',
      graduationYear: '2018',
    },
  ],
  skills: [
    'JavaScript',
    'TypeScript',
    'React',
    'Node.js',
    'Python',
    'HTML5',
    'CSS3/Tailwind',
    'Browser Automation',
    'REST APIs',
    'Git',
  ],
  customFields: {
    yearsOfExperience: '7',
    desiredSalary: '140,000',
    noticePeriod: '2 weeks',
    authorization: 'Yes, legally authorized to work',
    sponsorship: 'No sponsorship required',
  },
};

export const INITIAL_SCRIPTS: UserScript[] = [
  {
    id: 'script-cv-autofill',
    name: 'Smart CV Form Auto-Filler',
    namespace: 'autobrow',
    version: '1.0.0',
    description: 'Automatically detects and fills job application & web form inputs from your Autobrow CV profile.',
    author: 'Autobrow',
    matches: [
      '*://*.linkedin.com/*',
      '*://*.indeed.com/*',
      '*://*.greenhouse.io/*',
      '*://*.lever.co/*',
      '*://*.workday.com/*',
    ],
    includes: [],
    excludes: [
      '*://web.whatsapp.com/*',
      '*://*.google.com/*',
      '*://*.youtube.com/*',
    ],
    runAt: 'document-idle',
    grants: ['GM_notification', 'GM_log'],
    enabled: false, // Disabled by default for lightweight performance; trigger on-demand via popup
    createdAt: Date.now() - 86400000,
    updatedAt: Date.now() - 86400000,
    tags: ['cv', 'autofill', 'forms'],
    code: `// ==UserScript==
// @name         Smart CV Form Auto-Filler
// @namespace    autobrow
// @version      1.0.0
// @description  Automatically detects and fills job application & web form inputs from your Autobrow CV profile.
// @match        *://*.linkedin.com/*
// @match        *://*.indeed.com/*
// @match        *://*.greenhouse.io/*
// @match        *://*.lever.co/*
// @match        *://*.workday.com/*
// @exclude      *://web.whatsapp.com/*
// @exclude      *://*.google.com/*
// @exclude      *://*.youtube.com/*
// @run-at       document-idle
// @grant        GM_notification
// @grant        GM_log
// @tag          cv
// @tag          autofill
// ==/UserScript==

(async function() {
  'use strict';
  
  // Use Autobrow's built-in intelligent form filler
  const filledSummary = await autobrow.smartFillCV();
  
  if (filledSummary.filledCount > 0) {
    GM_log(\`[Autobrow CV Filler] Successfully filled \${filledSummary.filledCount} form fields!\`);
    autobrow.toast(\`Filled \${filledSummary.filledCount} input fields from your CV profile! 🎉\`);
  }
})();`,
  },
  {
    id: 'script-batch-clicker',
    name: 'Element Clicker & Auto-Scroller',
    namespace: 'autobrow',
    version: '1.0.0',
    description: 'Demonstrates automated clicking, smooth scrolling, and dynamic element waiting.',
    author: 'Autobrow',
    matches: ['<all_urls>'],
    includes: [],
    excludes: [],
    runAt: 'document-idle',
    grants: ['GM_log'],
    enabled: false,
    createdAt: Date.now() - 43200000,
    updatedAt: Date.now() - 43200000,
    tags: ['automation', 'clicks'],
    code: `// ==UserScript==
// @name         Element Clicker & Auto-Scroller
// @namespace    autobrow
// @version      1.0.0
// @description  Demonstrates automated clicking, smooth scrolling, and dynamic element waiting.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_log
// @tag          automation
// ==/UserScript==

(async function() {
  'use strict';
  GM_log('[Autobrow] Clicker script running.');

  // Example: Wait for a specific button or element (customizable selector)
  // const btn = await autobrow.waitFor('button.apply-now, button[type="submit"]', 5000);
  // if (btn) {
  //   await autobrow.sleep(1000);
  //   await autobrow.click(btn);
  // }
})();`,
  },
  {
    id: 'script-file-downloader',
    name: 'File & Image Downloader Helper',
    namespace: 'autobrow',
    version: '1.0.0',
    description: 'Example of triggering background downloads for files, resumes, or scraped media.',
    author: 'Autobrow',
    matches: ['<all_urls>'],
    includes: [],
    excludes: [],
    runAt: 'document-idle',
    grants: ['GM_download', 'GM_log'],
    enabled: false,
    createdAt: Date.now() - 21600000,
    updatedAt: Date.now() - 21600000,
    tags: ['download', 'files'],
    code: `// ==UserScript==
// @name         File & Image Downloader Helper
// @namespace    autobrow
// @version      1.0.0
// @description  Example of triggering background downloads for files, resumes, or scraped media.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_download
// @grant        GM_log
// @tag          download
// ==/UserScript==

(async function() {
  'use strict';
  // Example usage:
  // autobrow.download('https://example.com/sample.pdf', 'my-document.pdf');
})();`,
  },
  {
    id: 'script-chatgpt-excel-batch',
    name: 'ChatGPT KnowSights - Excel Batch Image Generator',
    namespace: 'autobrow',
    version: '1.3.0',
    description: 'Loads an Excel (.xlsx / .csv) file, loops through up to 500 rows, pastes into input, triggers generation, waits, and auto-downloads generated images.',
    author: 'Autobrow',
    matches: [...EXCEL_BATCH_MATCH_PATTERNS],
    includes: [],
    excludes: [],
    runAt: 'document-idle',
    grants: ['GM_download', 'GM_notification', 'GM_log'],
    enabled: false,
    createdAt: Date.now() - 10000000,
    updatedAt: Date.now(),
    tags: ['excel', 'batch', 'chatgpt', 'knowsights', 'downloader'],
    code: `// ==UserScript==
// @name         ChatGPT KnowSights - Excel Batch Image Generator
// @namespace    autobrow
// @version      1.3.0
// @description  Automates prompt entry into ProseMirror composer, submits to KnowSights, waits for generated image, and downloads result.
// @match        ${EXCEL_BATCH_TARGET_URL}*
// @run-at       document-idle
// @grant        GM_download
// @grant        GM_notification
// @grant        GM_log
// @tag          excel
// @tag          batch
// @tag          chatgpt
// ==/UserScript==

// Natively executed by Autobrow ExcelBatchRunner
`,
  },
  {
    id: 'script-hard-refresh',
    name: 'Hard Refresh Floating Mini-Icon',
    namespace: 'autobrow',
    version: '1.5.0',
    description: 'Adds a tiny one-click Hard Refresh icon across all URLs (Shift+Click clears site cache storage).',
    author: 'Autobrow',
    matches: ['*://*/*'],
    includes: [],
    excludes: [],
    runAt: 'document-idle',
    grants: ['GM_log'],
    enabled: false,
    createdAt: Date.now() - 5000000,
    updatedAt: Date.now(),
    tags: ['refresh', 'utility', 'cache', 'mini-icon'],
    code: `// ==UserScript==
// @name         Hard Refresh Floating Mini-Icon
// @namespace    autobrow
// @version      1.5.0
// @description  Shows a tiny floating Hard Refresh button on all websites (Shift+Click clears origin caches).
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_log
// @tag          utility
// ==/UserScript==

// Natively executed by Autobrow PageUtilityWidgets (utility-widgets.js)
`,
  },
  {
    id: 'script-zoom-profiles',
    name: 'Per-URL Zoom Profiles Manager',
    namespace: 'autobrow',
    version: '1.5.0',
    description: 'Adds a compact zoom profile selector on all URLs to save & auto-apply individual zoom levels per Exact URL, Prefix, or Domain.',
    author: 'Autobrow',
    matches: ['*://*/*'],
    includes: [],
    excludes: [],
    runAt: 'document-idle',
    grants: ['GM_log'],
    enabled: false,
    createdAt: Date.now() - 4000000,
    updatedAt: Date.now(),
    tags: ['zoom', 'profiles', 'utility', 'mini-icon'],
    code: `// ==UserScript==
// @name         Per-URL Zoom Profiles Manager
// @namespace    autobrow
// @version      1.5.0
// @description  Compact tiny-icon Zoom Profile manager saving individual zoom rules per URL, Prefix, or Domain.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_log
// @tag          utility
// ==/UserScript==

// Natively executed by Autobrow PageUtilityWidgets (utility-widgets.js)
`,
  },
];

/**
 * Storage API with fallback to localStorage when running outside extension context.
 */
class ExtensionStorage {
  private inMemoryFallback = new Map<string, any>();
  private scriptsCache: UserScript[] | null = null;
  private settingsCache: ExtensionSettings | null = null;
  private blockedElementsCache: ElementBlockRule[] | null = null;

  constructor() {
    if (typeof chrome !== 'undefined' && chrome?.storage?.onChanged?.addListener) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (changes[STORAGE_KEYS.SCRIPTS]) this.scriptsCache = null;
        if (changes[STORAGE_KEYS.SETTINGS]) this.settingsCache = null;
        if (changes[STORAGE_KEYS.BLOCKED_ELEMENTS]) this.blockedElementsCache = null;
      });
    }
  }

  private hasChromeStorage(): boolean {
    return typeof chrome !== 'undefined' && !!chrome?.storage?.local;
  }

  async get<T>(key: string, defaultValue: T): Promise<T> {
    if (this.hasChromeStorage()) {
      return new Promise((resolve) => {
        chrome.storage.local.get([key], (result) => {
          if (chrome.runtime.lastError || result[key] === undefined) {
            resolve(defaultValue);
          } else {
            resolve(result[key]);
          }
        });
      });
    }

    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : defaultValue;
      }
    } catch {
      // fallback to memory map
    }

    return this.inMemoryFallback.has(key) ? this.inMemoryFallback.get(key) : defaultValue;
  }

  async set<T>(key: string, value: T): Promise<void> {
    if (key === STORAGE_KEYS.SCRIPTS) this.scriptsCache = null;
    if (key === STORAGE_KEYS.SETTINGS) this.settingsCache = null;
    if (key === STORAGE_KEYS.BLOCKED_ELEMENTS) this.blockedElementsCache = null;

    if (this.hasChromeStorage()) {
      return new Promise((resolve) => {
        chrome.storage.local.set({ [key]: value }, () => resolve());
      });
    }

    this.inMemoryFallback.set(key, value);

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(value));
      }
    } catch {
      // storage full or blocked
    }
  }

  async remove(key: string): Promise<void> {
    if (key === STORAGE_KEYS.SCRIPTS) this.scriptsCache = null;
    if (key === STORAGE_KEYS.SETTINGS) this.settingsCache = null;
    if (key === STORAGE_KEYS.BLOCKED_ELEMENTS) this.blockedElementsCache = null;

    if (this.hasChromeStorage()) {
      return new Promise((resolve) => {
        chrome.storage.local.remove([key], () => resolve());
      });
    }

    this.inMemoryFallback.delete(key);

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {}
  }

  // --- High Level Methods ---

  async getScripts(): Promise<UserScript[]> {
    if (this.scriptsCache) {
      return this.scriptsCache;
    }
    const scripts = await this.get<UserScript[]>(STORAGE_KEYS.SCRIPTS, []);
    if (!scripts || scripts.length === 0) {
      // Seed built-in portal scripts and starter templates on first load
      const seeded = [
        ...BUILTIN_PORTAL_SCRIPTS.map((s) => ({ ...s, builtinUserModified: false })),
        ...INITIAL_SCRIPTS.map((s) => ({ ...s })),
      ];
      await this.set(STORAGE_KEYS.SCRIPTS, seeded);
      this.scriptsCache = seeded;
      return seeded;
    }

    // One-time v1.3 migration: ensure built-in starter/template scripts (including Excel Batch HUD)
    // are disabled by default so nothing auto-runs unless explicitly enabled by the user.
    let modified = false;
    const migratedV13 = await this.get<boolean>(STORAGE_KEYS.MIGRATION_V13, false);
    if (!migratedV13) {
      await this.set(STORAGE_KEYS.MIGRATION_V13, true);
      for (let i = 0; i < scripts.length; i++) {
        const s = scripts[i];
        if (isStarterTemplateScript(s)) {
          if (s.enabled) {
            scripts[i] = { ...s, enabled: false };
            modified = true;
          }
          if (s.id === 'script-chatgpt-excel-batch' && s.description?.includes('~200 rows')) {
            scripts[i] = {
              ...scripts[i],
              version: '1.3.0',
              description: s.description.replace('~200 rows', 'up to 500 rows'),
            };
            modified = true;
          }
        }
      }
    }

    // One-time v1.6.6 migration: disable legacy built-in HIPT userscripts by default so
    // they never auto-fill Punjab Highway forms behind the scenes unless re-enabled explicitly.
    const migratedV166 = await this.get<boolean>(STORAGE_KEYS.MIGRATION_V166, false);
    if (!migratedV166) {
      await this.set(STORAGE_KEYS.MIGRATION_V166, true);
      for (let i = 0; i < scripts.length; i++) {
        const s = scripts[i];
        if (
          (s.id === 'builtin-hipt-add-property' || s.id === 'builtin-hipt-owner-occupier') &&
          s.enabled
        ) {
          scripts[i] = { ...s, enabled: false };
          modified = true;
        }
      }
    }

    const sanitized = scripts.map((s) => {
      if (!s.code) return s;
      const cleanCode = sanitizeScriptCode(s.code);
      if (cleanCode !== s.code) {
        modified = true;
        return { ...s, code: cleanCode };
      }
      return s;
    });

    // Deduplicate and upgrade pre-loaded cross-browser portal scripts in-place
    const deletedMap = await this.getDeletedScriptIds();
    let deletedMapChanged = false;
    const now = Date.now();

    const deduped = deduplicateBuiltinPortalScripts(sanitized, { deletedMap });
    let working = deduped.scripts;
    if (deduped.changed) {
      modified = true;
      for (const rid of deduped.removedIds) {
        if (rid && deletedMap[rid] === undefined) {
          deletedMap[rid] = now;
          deletedMapChanged = true;
        }
      }
    }

    // Seed newly introduced built-in utility modules (disabled by default) if not explicitly deleted
    for (const starter of INITIAL_SCRIPTS) {
      if (!working.some((s) => s.id === starter.id) && !(starter.id in deletedMap)) {
        working.push({ ...starter });
        modified = true;
      }
    }

    const migratedV189 = await this.get<boolean>(STORAGE_KEYS.MIGRATION_V189, false);
    if (!migratedV189) {
      await this.set(STORAGE_KEYS.MIGRATION_V189, true);
    }

    const missingBuiltins: UserScript[] = [];
    for (const builtin of BUILTIN_PORTAL_SCRIPTS) {
      const existingIdx = working.findIndex((s) => s.id === builtin.id);
      if (existingIdx >= 0) {
        const existing = working[existingIdx];
        const verCmp = compareScriptVersions(builtin.version, existing.version);
        const isLegacyNs = hasLegacyThirdPartyNamespace(existing);
        const isAutobrowOfficial =
          existing.namespace === 'autobrow' && existing.author === 'Autobrow';
        const unmodifiedStale =
          existing.builtinUserModified !== true &&
          (verCmp > 0 || (verCmp === 0 && !isBuiltinPortalScriptUnmodified(existing)));
        const migrateStaleFlagged =
          !migratedV189 &&
          existing.builtinUserModified === true &&
          isAutobrowOfficial &&
          verCmp > 0;

        if (
          (isLegacyNs && verCmp > 0) ||
          (isLegacyNs && verCmp === 0 && (existing.updatedAt || 0) <= builtin.updatedAt) ||
          (unmodifiedStale && !isLegacyNs) ||
          migrateStaleFlagged
        ) {
          working[existingIdx] = {
            ...builtin,
            enabled: existing.enabled,
            ...(existing.stateUpdatedAt ? { stateUpdatedAt: existing.stateUpdatedAt } : {}),
            createdAt: existing.createdAt || builtin.createdAt,
            updatedAt: Math.max(existing.updatedAt || 0, builtin.updatedAt || 0),
            builtinUserModified: false,
          };
          modified = true;
        } else if (verCmp === 0 && existing.builtinUserModified === undefined) {
          working[existingIdx] = {
            ...existing,
            builtinUserModified: !isBuiltinPortalScriptUnmodified(existing),
          };
          modified = true;
        }
        continue;
      }
      if (builtin.id in deletedMap) {
        continue;
      }
      missingBuiltins.push({ ...builtin, builtinUserModified: false });
      modified = true;
    }
    if (missingBuiltins.length > 0) {
      working.unshift(...missingBuiltins);
    }

    // Repair previously recorded flows whose @match stripped a non-default port (e.g. :90)
    const hasPortlessRecorded = working.some(
      (s) =>
        (s.namespace === 'autobrow.recorded' || (s.tags || []).includes('recorded')) &&
        (s.matches || []).some((m) => /^https?:\/\/[^/:*]+\/\*/i.test(m.trim()))
    );
    if (hasPortlessRecorded) {
      const workflows = await this.get<Array<{ id?: string; targetUrl?: string; name?: string }>>(
        'autobrow_workflows',
        []
      );
      if (Array.isArray(workflows) && workflows.length > 0) {
        const portHostsByOriginKey = new Map<string, string>();
        for (const wf of workflows) {
          if (!wf?.targetUrl) continue;
          try {
            const parsed = new URL(wf.targetUrl);
            if (parsed.port) {
              portHostsByOriginKey.set(
                `${parsed.protocol}//${parsed.hostname}`.toLowerCase(),
                `${parsed.protocol}//${parsed.host}/*`
              );
            }
          } catch {}
        }
        if (portHostsByOriginKey.size > 0) {
          working = working.map((s) => {
            if (s.namespace !== 'autobrow.recorded' && !(s.tags || []).includes('recorded')) {
              return s;
            }
            let scriptChanged = false;
            let nextCode = s.code || '';
            const nextMatches = (s.matches || []).map((m) => {
              const trimmed = m.trim();
              const match = trimmed.match(/^(https?:\/\/[^/:*]+)\/\*$/i);
              if (!match) return m;
              const repaired = portHostsByOriginKey.get(match[1].toLowerCase());
              if (repaired && repaired !== trimmed) {
                scriptChanged = true;
                nextCode = nextCode.replace(trimmed, repaired);
                return repaired;
              }
              return m;
            });
            if (!scriptChanged) return s;
            modified = true;
            return { ...s, matches: nextMatches, code: nextCode };
          });
        }
      }
    }

    if (deletedMapChanged) {
      await this.set(STORAGE_KEYS.DELETED_SCRIPTS, deletedMap);
    }

    if (modified) {
      await this.set(STORAGE_KEYS.SCRIPTS, working);
      sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });
    }

    this.scriptsCache = working;
    return working;
  }

  async getScript(id: string): Promise<UserScript | null> {
    const scripts = await this.getScripts();
    return scripts.find((s) => s.id === id) || null;
  }

  async saveScript(script: UserScript): Promise<UserScript> {
    const scripts = [...(await this.getScripts())];
    const originalId = script.id;
    const builtinEntry = isBuiltinPortalScript(script)
      ? getBuiltinPortalEntry(script.id)
      : findBuiltinPortalEntryByLegacyName(script.name);
    const targetId = builtinEntry ? builtinEntry.id : script.id;
    const now = Date.now();
    const existing =
      scripts.find((s) => s.id === targetId) ||
      (originalId !== targetId ? scripts.find((s) => s.id === originalId) : undefined);

    const cleanCode = script.code ? sanitizeScriptCode(script.code) : script.code;
    const resolvedEnabled =
      script.enabled !== undefined ? script.enabled : existing?.enabled ?? true;
    const resolvedStateUpdatedAt = existing
      ? existing.enabled !== resolvedEnabled
        ? now
        : script.stateUpdatedAt ?? existing.stateUpdatedAt
      : script.stateUpdatedAt;
    const toSave: UserScript = {
      ...script,
      id: targetId,
      enabled: resolvedEnabled,
      ...(resolvedStateUpdatedAt ? { stateUpdatedAt: resolvedStateUpdatedAt } : {}),
      createdAt: existing?.createdAt || script.createdAt || now,
      updatedAt: now,
      code: cleanCode,
    };
    if (builtinEntry) {
      toSave.builtinUserModified = !isBuiltinPortalScriptUnmodified(toSave);
    }

    const removedIds: string[] = [];
    const replaceIdx = scripts.findIndex((s) => s.id === targetId);
    if (replaceIdx >= 0) {
      scripts[replaceIdx] = toSave;
    } else {
      const origIdx =
        originalId !== targetId ? scripts.findIndex((s) => s.id === originalId) : -1;
      if (origIdx >= 0) {
        scripts[origIdx] = toSave;
        removedIds.push(originalId);
      } else {
        scripts.unshift(toSave);
      }
    }

    for (let i = scripts.length - 1; i >= 0; i--) {
      const s = scripts[i];
      if (s === toSave) continue;
      const isDuplicateTarget =
        s.id === targetId ||
        (originalId !== targetId && s.id === originalId) ||
        Boolean(builtinEntry && findBuiltinPortalEntryByLegacyName(s.name)?.id === builtinEntry.id);
      if (isDuplicateTarget) {
        if (s.id !== targetId) removedIds.push(s.id);
        scripts.splice(i, 1);
      }
    }

    if (removedIds.length > 0) {
      const deletedMap = await this.getDeletedScriptIds();
      let changed = false;
      for (const rid of removedIds) {
        if (rid && rid !== targetId) {
          deletedMap[rid] = now;
          changed = true;
        }
      }
      if (changed) {
        await this.set(STORAGE_KEYS.DELETED_SCRIPTS, deletedMap);
      }
    }

    await this.set(STORAGE_KEYS.SCRIPTS, scripts);
    this.scriptsCache = scripts;
    await this.unmarkDeletedScriptIds([targetId]);
    this.notifyCloudSync();
    return toSave;
  }

  async saveScriptsBulk(
    incoming: UserScript[],
    options: { syncCloud?: boolean; replaceAll?: boolean } = {}
  ): Promise<void> {
    if (!Array.isArray(incoming)) return;
    const now = Date.now();
    if (options.replaceAll) {
      const sanitizedList = incoming.map((rawScript) => {
        const cleanCode = rawScript.code ? sanitizeScriptCode(rawScript.code) : rawScript.code;
        const next: UserScript = {
          ...rawScript,
          updatedAt: rawScript.updatedAt || now,
          code: cleanCode,
        };
        if (isBuiltinPortalScript(next) && next.builtinUserModified === undefined) {
          next.builtinUserModified = !isBuiltinPortalScriptUnmodified(next);
        }
        return next;
      });
      const deduped = deduplicateBuiltinPortalScripts(sanitizedList);
      if (deduped.removedIds.length > 0) {
        const deletedMap = await this.getDeletedScriptIds();
        for (const rid of deduped.removedIds) {
          if (rid) deletedMap[rid] = now;
        }
        await this.set(STORAGE_KEYS.DELETED_SCRIPTS, deletedMap);
      }
      await this.set(STORAGE_KEYS.SCRIPTS, deduped.scripts);
      this.scriptsCache = deduped.scripts;
      if (options.syncCloud !== false) {
        this.notifyCloudSync();
      }
      return;
    }

    if (incoming.length === 0) return;
    const scripts = [...(await this.getScripts())];
    const keptIds = new Set<string>();
    const extraRemovedIds: string[] = [];

    for (const rawScript of incoming) {
      const builtinEntry = isBuiltinPortalScript(rawScript)
        ? getBuiltinPortalEntry(rawScript.id)
        : findBuiltinPortalEntryByLegacyName(rawScript.name);
      const targetId = builtinEntry ? builtinEntry.id : rawScript.id;
      const cleanCode = rawScript.code ? sanitizeScriptCode(rawScript.code) : rawScript.code;

      if (rawScript.id !== targetId && scripts.some((s) => s.id === rawScript.id)) {
        extraRemovedIds.push(rawScript.id);
      }

      const existingIdx = scripts.findIndex((s) => s.id === targetId);
      const legacyIdx =
        existingIdx < 0 && rawScript.id !== targetId
          ? scripts.findIndex((s) => s.id === rawScript.id)
          : -1;
      const baseIdx = existingIdx >= 0 ? existingIdx : legacyIdx;
      const base = baseIdx >= 0 ? scripts[baseIdx] : undefined;

      const incomingStateTs = rawScript.stateUpdatedAt || 0;
      const baseStateTs = base ? base.stateUpdatedAt || base.updatedAt || 0 : 0;
      const useIncomingState = !base || (incomingStateTs > 0 && incomingStateTs > baseStateTs);
      const resolvedEnabled = useIncomingState ? rawScript.enabled : base.enabled;
      const resolvedStateUpdatedAt = useIncomingState
        ? rawScript.stateUpdatedAt ?? base?.stateUpdatedAt
        : base.stateUpdatedAt;

      const script: UserScript = {
        ...rawScript,
        id: targetId,
        enabled: resolvedEnabled,
        ...(resolvedStateUpdatedAt ? { stateUpdatedAt: resolvedStateUpdatedAt } : {}),
        createdAt: base?.createdAt || rawScript.createdAt || now,
        updatedAt: Math.max(base?.updatedAt || 0, rawScript.updatedAt || now),
        code: cleanCode,
      };
      if (builtinEntry) {
        script.builtinUserModified = !isBuiltinPortalScriptUnmodified(script);
      }
      keptIds.add(targetId);

      if (baseIdx >= 0) {
        scripts[baseIdx] = script;
      } else {
        scripts.unshift(script);
      }
    }

    const deduped = deduplicateBuiltinPortalScripts(scripts);
    const removedToTombstone = Array.from(
      new Set([...extraRemovedIds, ...deduped.removedIds])
    ).filter((id) => id && !keptIds.has(id));
    if (removedToTombstone.length > 0) {
      const deletedMap = await this.getDeletedScriptIds();
      for (const rid of removedToTombstone) {
        deletedMap[rid] = now;
      }
      await this.set(STORAGE_KEYS.DELETED_SCRIPTS, deletedMap);
    }

    await this.set(STORAGE_KEYS.SCRIPTS, deduped.scripts);
    this.scriptsCache = deduped.scripts;
    await this.unmarkDeletedScriptIds(Array.from(keptIds));
    if (options.syncCloud !== false) {
      this.notifyCloudSync();
    }
  }

  async getDeletedScriptIds(): Promise<Record<string, number>> {
    return this.get<Record<string, number>>(STORAGE_KEYS.DELETED_SCRIPTS, {});
  }

  async setDeletedScriptIds(map: Record<string, number>): Promise<void> {
    await this.set(STORAGE_KEYS.DELETED_SCRIPTS, map);
  }

  private async unmarkDeletedScriptIds(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const map = await this.getDeletedScriptIds();
    let changed = false;
    for (const id of ids) {
      if (id && map[id] !== undefined) {
        delete map[id];
        changed = true;
      }
    }
    if (changed) {
      await this.set(STORAGE_KEYS.DELETED_SCRIPTS, map);
    }
  }

  async deleteScript(id: string): Promise<void> {
    await this.deleteScriptsBulk([id]);
  }

  async deleteScriptsBulk(ids: string[]): Promise<void> {
    const idSet = new Set(ids.filter(Boolean));
    if (idSet.size === 0) return;

    const scripts = await this.getScripts();
    const filtered = scripts.filter((s) => !idSet.has(s.id));
    await this.set(STORAGE_KEYS.SCRIPTS, filtered);
    this.scriptsCache = filtered;

    const deletedMap = await this.getDeletedScriptIds();
    const deletedAt = Date.now();
    for (const id of idSet) {
      deletedMap[id] = deletedAt;
    }
    await this.set(STORAGE_KEYS.DELETED_SCRIPTS, deletedMap);

    for (const id of idSet) {
      await this.remove(`${STORAGE_KEYS.SCRIPT_STORAGE_PREFIX}${id}`);
    }
    this.notifyCloudSync();
  }

  async toggleScript(id: string, enabled: boolean): Promise<void> {
    await this.toggleScriptsBulk([id], enabled);
  }

  async toggleScriptsBulk(ids: string[], enabled: boolean): Promise<void> {
    const idSet = new Set(ids.filter(Boolean));
    if (idSet.size === 0) return;

    const scripts = await this.getScripts();
    const now = Date.now();
    let changed = false;
    const updated = scripts.map((s) => {
      if (!idSet.has(s.id)) return s;
      changed = true;
      return { ...s, enabled, updatedAt: now, stateUpdatedAt: now };
    });

    if (changed) {
      await this.set(STORAGE_KEYS.SCRIPTS, updated);
      this.scriptsCache = updated;
      this.notifyCloudSync();
    }
  }

  async getCVProfiles(): Promise<CVProfile[]> {
    const profiles = await this.get<CVProfile[]>(STORAGE_KEYS.CV_PROFILES, []);
    if (!profiles || profiles.length === 0) {
      await this.set(STORAGE_KEYS.CV_PROFILES, [DEFAULT_CV_PROFILE]);
      return [DEFAULT_CV_PROFILE];
    }
    return profiles;
  }

  async saveCVProfile(profile: CVProfile): Promise<void> {
    const profiles = await this.getCVProfiles();
    const index = profiles.findIndex((p) => p.id === profile.id);
    if (index >= 0) {
      profiles[index] = profile;
    } else {
      profiles.push(profile);
    }
    await this.set(STORAGE_KEYS.CV_PROFILES, profiles);
    this.notifyCloudSync();
  }

  async saveCVProfilesBulk(incoming: CVProfile[], options: { syncCloud?: boolean } = {}): Promise<void> {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const profiles = [...(await this.getCVProfiles())];
    for (const profile of incoming) {
      const index = profiles.findIndex((p) => p.id === profile.id);
      if (index >= 0) {
        profiles[index] = profile;
      } else {
        profiles.push(profile);
      }
    }
    await this.set(STORAGE_KEYS.CV_PROFILES, profiles);
    if (options.syncCloud !== false) {
      this.notifyCloudSync();
    }
  }

  async deleteCVProfile(id: string): Promise<void> {
    const profiles = await this.getCVProfiles();
    const filtered = profiles.filter((p) => p.id !== id);
    await this.set(STORAGE_KEYS.CV_PROFILES, filtered);
  }

  // --- Visual Element Blocker Rules (Synced with Google Drive alongside Scripts) ---

  async getElementBlockRules(): Promise<ElementBlockRule[]> {
    if (this.blockedElementsCache) {
      return this.blockedElementsCache;
    }
    const raw = await this.get<ElementBlockRule[]>(STORAGE_KEYS.BLOCKED_ELEMENTS, []);
    const normalized = Array.isArray(raw) ? raw.filter((r) => Boolean(r && r.id && r.selector)) : [];
    this.blockedElementsCache = normalized;
    return normalized;
  }

  async getDeletedElementBlockIds(): Promise<Record<string, number>> {
    return this.get<Record<string, number>>(STORAGE_KEYS.DELETED_BLOCKED_ELEMENTS, {});
  }

  async setDeletedElementBlockIds(map: Record<string, number>): Promise<void> {
    await this.set(STORAGE_KEYS.DELETED_BLOCKED_ELEMENTS, map);
  }

  private async unmarkDeletedElementBlockIds(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const map = await this.getDeletedElementBlockIds();
    let changed = false;
    for (const id of ids) {
      if (id && map[id] !== undefined) {
        delete map[id];
        changed = true;
      }
    }
    if (changed) {
      await this.set(STORAGE_KEYS.DELETED_BLOCKED_ELEMENTS, map);
    }
  }

  async saveElementBlockRule(
    input: Omit<ElementBlockRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
    options: { syncCloud?: boolean } = {}
  ): Promise<ElementBlockRule> {
    const selector = sanitizeBlockSelector(input.selector);
    if (!selector) {
      throw new Error('Invalid or unsafe CSS selector for Element Blocker.');
    }

    const scope = input.scope || 'domain';
    const derived = buildScopeTarget(input.sourceUrl || input.urlPattern || input.hostname || '*', scope);
    const hostname = (input.hostname || derived.hostname || '*').trim().toLowerCase();
    const urlPattern = (input.urlPattern || derived.urlPattern || '*').trim();
    const sourceUrl = String(input.sourceUrl || '').trim() || (urlPattern === '*' ? '' : urlPattern);
    const now = Date.now();

    const rules = [...(await this.getElementBlockRules())];
    const existingIdx = rules.findIndex(
      (r) =>
        (input.id && r.id === input.id) ||
        (r.selector === selector && r.scope === scope && r.urlPattern === urlPattern)
    );

    let saved: ElementBlockRule;
    if (existingIdx >= 0) {
      saved = {
        ...rules[existingIdx],
        selector,
        scope,
        hostname,
        urlPattern,
        sourceUrl: sourceUrl || rules[existingIdx].sourceUrl,
        label: input.label !== undefined ? String(input.label).trim() : rules[existingIdx].label,
        enabled: input.enabled !== undefined ? Boolean(input.enabled) : true,
        updatedAt: now,
      };
      rules[existingIdx] = saved;
    } else {
      saved = {
        id: input.id || `blk_${Math.random().toString(36).slice(2, 10)}_${now.toString(36)}`,
        selector,
        scope,
        hostname,
        urlPattern,
        sourceUrl,
        label: input.label ? String(input.label).trim() : undefined,
        enabled: input.enabled !== undefined ? Boolean(input.enabled) : true,
        createdAt: now,
        updatedAt: now,
      };
      rules.unshift(saved);
    }

    await this.set(STORAGE_KEYS.BLOCKED_ELEMENTS, rules);
    this.blockedElementsCache = rules;
    await this.unmarkDeletedElementBlockIds([saved.id]);
    if (options.syncCloud !== false) {
      this.notifyCloudSync();
    }
    return saved;
  }

  async saveElementBlockRulesBulk(
    incoming: ElementBlockRule[],
    options: { syncCloud?: boolean; replaceAll?: boolean } = {}
  ): Promise<void> {
    if (!Array.isArray(incoming)) return;
    const now = Date.now();
    const validIncoming: ElementBlockRule[] = [];
    for (const raw of incoming) {
      const sel = sanitizeBlockSelector(raw?.selector || '');
      if (!sel) continue;
      const scope = raw.scope || 'domain';
      const derived = buildScopeTarget(raw.sourceUrl || raw.urlPattern || raw.hostname || '*', scope);
      validIncoming.push({
        ...raw,
        id: raw.id || `blk_${Math.random().toString(36).slice(2, 10)}_${now.toString(36)}`,
        selector: sel,
        scope,
        hostname: (raw.hostname || derived.hostname || '*').trim().toLowerCase(),
        urlPattern: (raw.urlPattern || derived.urlPattern || '*').trim(),
        sourceUrl: String(raw.sourceUrl || '').trim(),
        enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : true,
        createdAt: raw.createdAt || now,
        updatedAt: raw.updatedAt || now,
      });
    }

    if (options.replaceAll) {
      await this.set(STORAGE_KEYS.BLOCKED_ELEMENTS, validIncoming);
      this.blockedElementsCache = validIncoming;
      if (options.syncCloud !== false) {
        this.notifyCloudSync();
      }
      return;
    }

    if (validIncoming.length === 0) return;
    const current = [...(await this.getElementBlockRules())];
    for (const rule of validIncoming) {
      const idx = current.findIndex(
        (r) =>
          r.id === rule.id ||
          (r.selector === rule.selector && r.scope === rule.scope && r.urlPattern === rule.urlPattern)
      );
      if (idx >= 0) {
        current[idx] = { ...current[idx], ...rule };
      } else {
        current.unshift(rule);
      }
    }
    await this.set(STORAGE_KEYS.BLOCKED_ELEMENTS, current);
    this.blockedElementsCache = current;
    await this.unmarkDeletedElementBlockIds(validIncoming.map((r) => r.id));
    if (options.syncCloud !== false) {
      this.notifyCloudSync();
    }
  }

  async toggleElementBlockRule(id: string, enabled: boolean): Promise<void> {
    if (!id) return;
    const rules = await this.getElementBlockRules();
    const now = Date.now();
    let changed = false;
    const updated = rules.map((r) => {
      if (r.id !== id) return r;
      changed = true;
      return { ...r, enabled: Boolean(enabled), updatedAt: now };
    });
    if (changed) {
      await this.set(STORAGE_KEYS.BLOCKED_ELEMENTS, updated);
      this.blockedElementsCache = updated;
      this.notifyCloudSync();
    }
  }

  async deleteElementBlockRule(id: string): Promise<void> {
    await this.deleteElementBlockRulesBulk([id]);
  }

  async deleteElementBlockRulesBulk(ids: string[]): Promise<void> {
    const idSet = new Set(ids.filter(Boolean));
    if (idSet.size === 0) return;

    const rules = await this.getElementBlockRules();
    const filtered = rules.filter((r) => !idSet.has(r.id));
    await this.set(STORAGE_KEYS.BLOCKED_ELEMENTS, filtered);
    this.blockedElementsCache = filtered;

    const deletedMap = await this.getDeletedElementBlockIds();
    const deletedAt = Date.now();
    for (const id of idSet) {
      deletedMap[id] = deletedAt;
    }
    await this.set(STORAGE_KEYS.DELETED_BLOCKED_ELEMENTS, deletedMap);
    this.notifyCloudSync();
  }

  // --- Per-Script GM Storage Bridge ---

  async getScriptGMStorage(scriptId: string): Promise<Record<string, any>> {
    return this.get<Record<string, any>>(`${STORAGE_KEYS.SCRIPT_STORAGE_PREFIX}${scriptId}`, {});
  }

  async setScriptGMValue(scriptId: string, key: string, value: any): Promise<void> {
    const store = await this.getScriptGMStorage(scriptId);
    store[key] = value;
    await this.set(`${STORAGE_KEYS.SCRIPT_STORAGE_PREFIX}${scriptId}`, store);
  }

  async getScriptGMValue(scriptId: string, key: string, defaultValue?: any): Promise<any> {
    const store = await this.getScriptGMStorage(scriptId);
    return store[key] !== undefined ? store[key] : defaultValue;
  }

  async deleteScriptGMValue(scriptId: string, key: string): Promise<void> {
    const store = await this.getScriptGMStorage(scriptId);
    delete store[key];
    await this.set(`${STORAGE_KEYS.SCRIPT_STORAGE_PREFIX}${scriptId}`, store);
  }

  async listScriptGMValues(scriptId: string): Promise<string[]> {
    const store = await this.getScriptGMStorage(scriptId);
    return Object.keys(store);
  }

  // --- Settings ---

  async getSettings(): Promise<ExtensionSettings> {
    if (this.settingsCache) {
      return this.settingsCache;
    }
    const stored = await this.get<Partial<ExtensionSettings>>(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
    const merged: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      ...(stored || {}),
      excelBatchUrlPatterns:
        stored && Array.isArray(stored.excelBatchUrlPatterns)
          ? stored.excelBatchUrlPatterns
          : [...EXCEL_BATCH_MATCH_PATTERNS],
    };
    this.settingsCache = merged;
    return merged;
  }

  async saveSettings(
    settings: Partial<ExtensionSettings>,
    options: { syncCloud?: boolean } = {}
  ): Promise<ExtensionSettings> {
    const current = await this.getSettings();
    const nextSettings: Partial<ExtensionSettings> = { ...settings };
    if (nextSettings.excelBatchUrlPatterns !== undefined) {
      nextSettings.excelBatchUrlPatterns = normalizeExcelUrlPatterns(nextSettings.excelBatchUrlPatterns);
    }
    const updated = { ...current, ...nextSettings };
    await this.set(STORAGE_KEYS.SETTINGS, updated);
    this.settingsCache = updated;

    if (nextSettings.excelBatchUrlPatterns !== undefined) {
      try {
        const scripts = await this.get<UserScript[]>(STORAGE_KEYS.SCRIPTS, []);
        let scriptsUpdated = false;
        const nextScripts = (scripts || []).map((s) => {
          if (s.id === 'script-chatgpt-excel-batch') {
            scriptsUpdated = true;
            return {
              ...s,
              matches: [...nextSettings.excelBatchUrlPatterns!],
              updatedAt: Date.now(),
            };
          }
          return s;
        });
        if (scriptsUpdated) {
          await this.set(STORAGE_KEYS.SCRIPTS, nextScripts);
          this.scriptsCache = nextScripts;
        }
      } catch {}
    }

    if (nextSettings.enableStarterScripts === false) {
      try {
        const scripts = await this.get<UserScript[]>(STORAGE_KEYS.SCRIPTS, []);
        let disabledAny = false;
        const nextScripts = (scripts || []).map((s) => {
          if (isStarterTemplateScript(s) && s.enabled) {
            disabledAny = true;
            return { ...s, enabled: false, updatedAt: Date.now() };
          }
          return s;
        });
        if (disabledAny) {
          await this.set(STORAGE_KEYS.SCRIPTS, nextScripts);
          this.scriptsCache = nextScripts;
        }
      } catch {}
    }

    if (options.syncCloud !== false) {
      this.notifyCloudSync();
    }
    return updated;
  }

  // --- Logs ---

  async getLogs(): Promise<ScriptLog[]> {
    return this.get<ScriptLog[]>(STORAGE_KEYS.LOGS, []);
  }

  async addLog(log: Omit<ScriptLog, 'id'>): Promise<void> {
    const logs = await this.getLogs();
    const settings = await this.getSettings();
    const entry: ScriptLog = {
      ...log,
      id: Math.random().toString(36).slice(2) + Date.now(),
    };
    logs.unshift(entry);
    if (logs.length > settings.logRetentionLimit) {
      logs.length = settings.logRetentionLimit;
    }
    await this.set(STORAGE_KEYS.LOGS, logs);
  }

  async clearLogs(): Promise<void> {
    await this.set(STORAGE_KEYS.LOGS, []);
  }

  // --- Scraped Datasets Management ---

  async getDatasets(): Promise<ScrapedDataset[]> {
    return this.get<ScrapedDataset[]>(STORAGE_KEYS.DATASETS, []);
  }

  async getDataset(id: string): Promise<ScrapedDataset | null> {
    const datasets = await this.getDatasets();
    return datasets.find((d) => d.id === id) || null;
  }

  async saveDataset(dataset: Partial<ScrapedDataset> & { records: Record<string, any>[] }): Promise<ScrapedDataset> {
    const datasets = await this.getDatasets();
    const records = dataset.records || [];

    // Discover column names from up to first 25 records
    const colSet = new Set<string>();
    records.slice(0, 25).forEach((rec) => {
      if (rec && typeof rec === 'object') {
        Object.keys(rec).forEach((k) => colSet.add(k));
      }
    });
    const columns = dataset.columns || (colSet.size > 0 ? Array.from(colSet) : ['value']);

    const id = dataset.id || 'dataset_' + Math.random().toString(36).slice(2, 10);
    const now = Date.now();
    const serialized = JSON.stringify(records);
    const sizeBytes = typeof Blob !== 'undefined'
      ? new Blob([serialized]).size
      : Buffer.byteLength(serialized, 'utf8');

    const completeDataset: ScrapedDataset = {
      id,
      name: dataset.name || `Scraped Dataset (${new Date().toLocaleDateString()})`,
      sourceUrl: dataset.sourceUrl || '',
      columns,
      records,
      recordCount: records.length,
      createdAt: dataset.createdAt || now,
      updatedAt: now,
      sizeBytes,
    };

    const idx = datasets.findIndex((d) => d.id === id);
    if (idx >= 0) {
      datasets[idx] = completeDataset;
    } else {
      datasets.unshift(completeDataset);
    }

    await this.set(STORAGE_KEYS.DATASETS, datasets);
    return completeDataset;
  }

  async deleteDataset(id: string): Promise<void> {
    const datasets = await this.getDatasets();
    const filtered = datasets.filter((d) => d.id !== id);
    await this.set(STORAGE_KEYS.DATASETS, filtered);
  }

  async clearDatasets(): Promise<void> {
    await this.set(STORAGE_KEYS.DATASETS, []);
  }

  private notifyCloudSync(): void {
    sendRuntimeMessage({ type: 'CLOUD_TRIGGER_AUTO_SYNC' });
  }
}

export const storage = new ExtensionStorage();
