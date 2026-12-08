/**
 * Autobrow - GitHub Private Gist Cloud Sync Engine
 * Enables 100% free, unlimited, zero-database cloud synchronization
 * of scripts, settings, Excel batch task states, CV profiles, and macros
 * backed by GitHub's private Gist API with complete Git revision history.
 */
import { storage } from '../storage';
import { getStoredExcelTasks, setStoredExcelTasks } from '../excel-task-storage';
import { EXTENSION_VERSION } from '../version';

export interface GistSyncConfig {
  enabled: boolean;
  token: string;
  gistId: string;
  gistUrl?: string;
  autoSync: boolean;
  username?: string;
  lastSyncTimestamp?: number;
  lastSyncStatus?: string;
}

export const DEFAULT_GIST_SYNC_CONFIG: GistSyncConfig = {
  enabled: false,
  token: '',
  gistId: '',
  autoSync: false,
};

export class GistSyncEngine {
  public static readonly STORAGE_KEY = 'autobrow_gist_sync_config';
  private static autoSyncTimer: any = null;

  /**
   * Loads saved GitHub Gist sync configuration from persistent storage
   */
  public static async getConfig(): Promise<GistSyncConfig> {
    return await storage.get<GistSyncConfig>(this.STORAGE_KEY, DEFAULT_GIST_SYNC_CONFIG);
  }

  /**
   * Persists GitHub Gist sync configuration
   */
  public static async saveConfig(updates: Partial<GistSyncConfig>): Promise<GistSyncConfig> {
    const current = await this.getConfig();
    const merged: GistSyncConfig = { ...current, ...updates };
    await storage.set(this.STORAGE_KEY, merged);
    return merged;
  }

  /**
   * Validates a GitHub Personal Access Token (PAT) by fetching user profile
   */
  public static async testToken(token: string): Promise<{
    success: boolean;
    username?: string;
    avatarUrl?: string;
    hasGistScope: boolean;
    error?: string;
  }> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      return { success: false, hasGistScope: false, error: 'Token cannot be empty' };
    }

    try {
      const res = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });

      if (!res.ok) {
        if (res.status === 401) {
          return { success: false, hasGistScope: false, error: 'Invalid or expired GitHub token' };
        }
        return { success: false, hasGistScope: false, error: `GitHub API error: HTTP ${res.status}` };
      }

      const userData = await res.json();
      const scopesHeader = res.headers.get('x-oauth-scopes') || '';
      const hasGistScope = scopesHeader.includes('gist') || scopesHeader === ''; // Fine-grained tokens may have empty x-oauth-scopes header

      return {
        success: true,
        username: userData.login || 'GitHub User',
        avatarUrl: userData.avatar_url,
        hasGistScope,
      };
    } catch (err: any) {
      return { success: false, hasGistScope: false, error: err.message || 'Network error contacting GitHub' };
    }
  }

  /**
   * Compiles the full Autobrow backup payload for cloud storage
   */
  public static async buildBackupPayload(): Promise<{
    backupData: any;
    markdownManifest: string;
  }> {
    const allScripts = await storage.getScripts();
    const profiles = await storage.getCVProfiles();
    const settings = await storage.getSettings();
    const batchTasks = await getStoredExcelTasks();
    const schedules = await storage.get('autobrow_schedules', []);
    const vault = await storage.get('autobrow_encrypted_vault', []);
    const workflows = await storage.get('autobrow_workflows', []);
    const datasets = await storage.get('autobrow_datasets', []);

    const backupData = {
      app: 'Autobrow',
      version: EXTENSION_VERSION,
      timestamp: Date.now(),
      exportDate: new Date().toISOString(),
      scripts: allScripts,
      cvProfiles: profiles,
      settings,
      batchTasks,
      schedules,
      vault,
      workflows,
      macros: workflows,
      datasets,
    };

    // Generate human-readable Markdown manifest
    const enabledScripts = allScripts.filter((s) => s.enabled);
    const activeTasksList = Object.values(batchTasks);
    const markdownManifest = [
      '# 🤖 Autobrow Cloud Sync Backup',
      `*Last synchronized on: **${new Date().toUTCString()}***`,
      '',
      '## 📜 Installed Userscripts',
      `Total: **${allScripts.length}** (${enabledScripts.length} active)`,
      '',
      '| Script Name | Version | Status | Match Patterns |',
      '| :--- | :--- | :--- | :--- |',
      ...allScripts.map(
        (s) =>
          `| **${s.name}** | v${s.version || '1.0.0'} | ${s.enabled ? '🟢 Active' : '⚪ Disabled'} | \`${(s.matches || []).slice(0, 2).join(', ') || '<all_urls>'}\` |`
      ),
      '',
      '## 📊 Active Excel Batch Tasks',
      `Total Saved Tasks: **${activeTasksList.length}**`,
      '',
      '| Task Name | Progress | Status |',
      '| :--- | :--- | :--- |',
      ...activeTasksList.map(
        (t) =>
          `| **${t.name}** | ${t.processedRows?.length || 0}/${t.totalRows || 0} rows (${t.totalRows > 0 ? Math.round(((t.processedRows?.length || 0) / t.totalRows) * 100) : 0}%) | ${t.completed ? '✅ Done' : '⏳ In Progress'} |`
      ),
      '',
      '---',
      '*Automated cloud backup generated by Autobrow Chrome & Firefox Extension.*',
    ].join('\n');

    return { backupData, markdownManifest };
  }

  /**
   * Pushes full local state to a GitHub Private Gist (creates new Gist if none exists)
   */
  public static async pushToGist(options?: {
    token?: string;
    gistId?: string;
  }): Promise<{
    success: boolean;
    gistId?: string;
    gistUrl?: string;
    error?: string;
  }> {
    const config = await this.getConfig();
    const token = (options?.token ?? config.token).trim();
    let gistId = (options?.gistId ?? config.gistId).trim();

    if (!token) {
      return { success: false, error: 'No GitHub Personal Access Token configured' };
    }

    try {
      const { backupData, markdownManifest } = await this.buildBackupPayload();

      const filesPayload: Record<string, { content: string }> = {
        'autobrow_backup.json': {
          content: JSON.stringify(backupData, null, 2),
        },
        'README.md': {
          content: markdownManifest,
        },
      };

      let response: Response;

      if (gistId) {
        // Update existing Gist
        response = await fetch(`https://api.github.com/gists/${gistId}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'X-GitHub-Api-Version': '2022-11-28',
          },
          body: JSON.stringify({
            description: 'Autobrow Private Cloud Sync — Scripts, Settings & Excel Batch State',
            files: filesPayload,
          }),
        });
      } else {
        // Create brand new Private Gist
        response = await fetch('https://api.github.com/gists', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            'X-GitHub-Api-Version': '2022-11-28',
          },
          body: JSON.stringify({
            description: 'Autobrow Private Cloud Sync — Scripts, Settings & Excel Batch State',
            public: false,
            files: filesPayload,
          }),
        });
      }

      if (!response.ok) {
        const errorBody = await response.text();
        return {
          success: false,
          error: `GitHub error ${response.status}: ${errorBody.slice(0, 150)}`,
        };
      }

      const resData = await response.json();
      const finalGistId = resData.id;
      const finalGistUrl = resData.html_url;

      await this.saveConfig({
        token,
        gistId: finalGistId,
        gistUrl: finalGistUrl,
        enabled: true,
        lastSyncTimestamp: Date.now(),
        lastSyncStatus: `Pushed successfully (${backupData.scripts.length} scripts, ${Object.keys(backupData.batchTasks).length} tasks)`,
      });

      return {
        success: true,
        gistId: finalGistId,
        gistUrl: finalGistUrl,
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Unknown network error during Gist push';
      await this.saveConfig({ lastSyncStatus: `Push failed: ${errMsg}` });
      return { success: false, error: errMsg };
    }
  }

  /**
   * Pulls remote backup from GitHub Private Gist and restores into local extension storage
   */
  public static async pullFromGist(options?: {
    token?: string;
    gistId?: string;
  }): Promise<{
    success: boolean;
    restored?: {
      scriptsCount: number;
      cvProfilesCount: number;
      tasksCount: number;
    };
    error?: string;
  }> {
    const config = await this.getConfig();
    const token = (options?.token ?? config.token).trim();
    const gistId = (options?.gistId ?? config.gistId).trim();

    if (!token) {
      return { success: false, error: 'No GitHub Personal Access Token configured' };
    }
    if (!gistId) {
      return { success: false, error: 'No Gist ID configured to pull from' };
    }

    try {
      const response = await fetch(`https://api.github.com/gists/${gistId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });

      if (!response.ok) {
        return { success: false, error: `GitHub error ${response.status}: Failed to fetch Gist` };
      }

      const gistData = await response.json();
      const backupFile = gistData.files?.['autobrow_backup.json'];

      if (!backupFile || !backupFile.content) {
        return { success: false, error: 'Gist does not contain valid autobrow_backup.json file' };
      }

      const data = JSON.parse(backupFile.content);

      // Restore scripts in bulk without redundant storage writes or auto-sync storms
      let scriptsCount = 0;
      if (Array.isArray(data.scripts)) {
        await storage.saveScriptsBulk(data.scripts, { syncCloud: false });
        scriptsCount = data.scripts.length;
      }

      // Restore CV Profiles in bulk
      let cvProfilesCount = 0;
      if (Array.isArray(data.cvProfiles)) {
        await storage.saveCVProfilesBulk(data.cvProfiles, { syncCloud: false });
        cvProfilesCount = data.cvProfiles.length;
      }

      // Restore Batch Tasks
      let tasksCount = 0;
      if (data.batchTasks && typeof data.batchTasks === 'object') {
        await setStoredExcelTasks(data.batchTasks);
        tasksCount = Object.keys(data.batchTasks).length;
      }

      // Restore Settings
      if (data.settings && typeof data.settings === 'object') {
        await storage.saveSettings(data.settings, { syncCloud: false });
      }

      // Restore Schedules, Vault, Workflows/Macros, Datasets
      if (Array.isArray(data.schedules)) {
        await storage.set('autobrow_schedules', data.schedules);
      }
      if (Array.isArray(data.vault)) {
        await storage.set('autobrow_encrypted_vault', data.vault);
      }
      const restoredWorkflows = Array.isArray(data.workflows)
        ? data.workflows
        : Array.isArray(data.macros)
          ? data.macros
          : null;
      if (restoredWorkflows) {
        await storage.set('autobrow_workflows', restoredWorkflows);
      }
      if (Array.isArray(data.datasets)) {
        await storage.set('autobrow_datasets', data.datasets);
      }

      await this.saveConfig({
        lastSyncTimestamp: Date.now(),
        lastSyncStatus: `Pulled & restored (${scriptsCount} scripts, ${tasksCount} tasks)`,
      });

      return {
        success: true,
        restored: { scriptsCount, cvProfilesCount, tasksCount },
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to parse or restore Gist backup';
      await this.saveConfig({ lastSyncStatus: `Pull failed: ${errMsg}` });
      return { success: false, error: errMsg };
    }
  }

  /**
   * Triggers a debounced auto-sync to GitHub Gist if auto-sync is enabled
   */
  public static triggerDebouncedAutoSync(): void {
    if (this.autoSyncTimer) clearTimeout(this.autoSyncTimer);

    this.autoSyncTimer = setTimeout(async () => {
      try {
        const config = await this.getConfig();
        if (config.enabled && config.autoSync && config.token) {
          console.log('[Autobrow Gist Sync] Triggering automated cloud sync...');
          await this.pushToGist();
        }
      } catch (err) {
        console.debug('[Autobrow Gist Sync] Auto-sync skipped or deferred:', err);
      }
    }, 4000); // 4-second debounce to batch rapid edits
  }
}
