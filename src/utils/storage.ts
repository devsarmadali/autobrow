import { UserScript, CVProfile, ScriptLog, ScrapedDataset } from '../types/script';

const STORAGE_KEYS = {
  SCRIPTS: 'autobrow_scripts',
  CV_PROFILES: 'autobrow_cv_profiles',
  LOGS: 'autobrow_logs',
  SETTINGS: 'autobrow_settings',
  SCRIPT_STORAGE_PREFIX: 'autobrow_gm_',
  DATASETS: 'autobrow_datasets',
};

export interface ExtensionSettings {
  showBadgeCount: boolean;
  developerModeNoticeDismissed: boolean;
  theme: 'dark' | 'light' | 'system';
  logRetentionLimit: number;
}

const DEFAULT_SETTINGS: ExtensionSettings = {
  showBadgeCount: true,
  developerModeNoticeDismissed: false,
  theme: 'light',
  logRetentionLimit: 200,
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
];

/**
 * Storage API with fallback to localStorage when running outside extension context.
 */
class ExtensionStorage {
  private inMemoryFallback = new Map<string, any>();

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
    const scripts = await this.get<UserScript[]>(STORAGE_KEYS.SCRIPTS, []);
    if (!scripts || scripts.length === 0) {
      // Seed with initial sample scripts on first load
      await this.set(STORAGE_KEYS.SCRIPTS, INITIAL_SCRIPTS);
      return INITIAL_SCRIPTS;
    }
    return scripts;
  }

  async getScript(id: string): Promise<UserScript | null> {
    const scripts = await this.getScripts();
    return scripts.find((s) => s.id === id) || null;
  }

  async saveScript(script: UserScript): Promise<void> {
    const scripts = await this.getScripts();
    const index = scripts.findIndex((s) => s.id === script.id);
    script.updatedAt = Date.now();

    if (index >= 0) {
      scripts[index] = script;
    } else {
      scripts.unshift(script);
    }

    await this.set(STORAGE_KEYS.SCRIPTS, scripts);
  }

  async deleteScript(id: string): Promise<void> {
    const scripts = await this.getScripts();
    const filtered = scripts.filter((s) => s.id !== id);
    await this.set(STORAGE_KEYS.SCRIPTS, filtered);
    await this.remove(`${STORAGE_KEYS.SCRIPT_STORAGE_PREFIX}${id}`);
  }

  async toggleScript(id: string, enabled: boolean): Promise<void> {
    const scripts = await this.getScripts();
    const target = scripts.find((s) => s.id === id);
    if (target) {
      target.enabled = enabled;
      target.updatedAt = Date.now();
      await this.set(STORAGE_KEYS.SCRIPTS, scripts);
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
  }

  async deleteCVProfile(id: string): Promise<void> {
    const profiles = await this.getCVProfiles();
    const filtered = profiles.filter((p) => p.id !== id);
    await this.set(STORAGE_KEYS.CV_PROFILES, filtered);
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
    return this.get<ExtensionSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
  }

  async saveSettings(settings: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
    const current = await this.getSettings();
    const updated = { ...current, ...settings };
    await this.set(STORAGE_KEYS.SETTINGS, updated);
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
}

export const storage = new ExtensionStorage();
