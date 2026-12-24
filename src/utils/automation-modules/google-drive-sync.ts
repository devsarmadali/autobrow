/**
 * Autobrow - Google Account Sign-In & Private Google Drive AppData Cloud Sync Engine
 *
 * Architecture:
 * - Zero backend servers, zero database hosting costs, 100% user-owned privacy.
 * - Authenticates via WebExtension `identity.launchWebAuthFlow` (works across Chrome, Edge,
 *   Brave, Arc, Opera, and Firefox) with fallback support for `chrome.identity.getAuthToken`.
 * - Stores each user's complete Autobrow state (scripts, settings, CV profiles, macros,
 *   schedules, encrypted vault ciphertext, datasets, and Excel batch sessions) inside their
 *   own Google Account's hidden `appDataFolder` (`https://www.googleapis.com/auth/drive.appdata`).
 * - Automatically hydrates & smart-merges on new-PC sign-in, debounces live edits, silently
 *   refreshes expired tokens, and polls lightweight Drive metadata across PCs.
 */

import { UserScript, CVProfile, ScrapedDataset, ElementBlockRule } from '../../types/script';
import { storage, ExtensionSettings, isStarterTemplateScript } from '../storage';
import { mergeElementBlockRules } from '../element-blocker';
import {
  ExcelBatchTask,
  getStoredActiveExcelTaskId,
  getStoredExcelTasks,
  setStoredActiveExcelTaskId,
  setStoredExcelTasks,
} from '../excel-task-storage';
import { EXTENSION_VERSION } from '../version';
import { sendRuntimeMessage } from '../webext';
import {
  compareScriptVersions,
  findBuiltinPortalEntryByLegacyName,
  isBuiltinPortalScript,
} from '../builtin-portal-scripts';

export interface GoogleUserProfile {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

export interface GoogleSyncConfig {
  signedIn: boolean;
  clientId: string;
  accessToken?: string;
  tokenExpiresAt?: number;
  user?: GoogleUserProfile;
  driveFileId?: string;
  remoteModifiedTime?: string;
  autoSync: boolean;
  lastSyncTimestamp?: number;
  lastSyncStatus?: string;
}

export interface AutobrowCloudPayload {
  app: 'Autobrow';
  schemaVersion: 1;
  version: string;
  timestamp: number;
  exportDate: string;
  accountEmail?: string;
  scripts: UserScript[];
  deletedScriptIds?: Record<string, number>;
  cvProfiles: CVProfile[];
  settings: ExtensionSettings;
  batchTasks: Record<string, ExcelBatchTask>;
  activeBatchTaskId?: string;
  schedules: any[];
  vault: any[];
  workflows: any[];
  datasets: ScrapedDataset[];
  blockedElements?: ElementBlockRule[];
  deletedBlockedElementIds?: Record<string, number>;
  hiptCompletedLedger?: Record<string, any>;
  hiptArrearLedger?: Record<string, any>;
  hiptConfig?: Record<string, any>;
  zoomProfiles?: any;
}

export const DEFAULT_GOOGLE_SYNC_CONFIG: GoogleSyncConfig = {
  signedIn: false,
  clientId: '',
  autoSync: true,
};

const GOOGLE_OAUTH_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.appdata',
].join(' ');

export class GoogleDriveSyncEngine {
  public static readonly STORAGE_KEY = 'autobrow_google_sync_config';
  public static readonly DRIVE_FILE_NAME = 'autobrow-cloud-sync-v1.json';
  public static readonly ALARM_NAME = 'autobrow_google_sync_poll';

  private static autoSyncTimer: any = null;
  private static syncInFlight = false;

  /**
   * Loads saved Google Sync configuration from local extension storage
   */
  public static async getConfig(): Promise<GoogleSyncConfig> {
    const stored = await storage.get<Partial<GoogleSyncConfig>>(
      this.STORAGE_KEY,
      DEFAULT_GOOGLE_SYNC_CONFIG
    );
    return {
      ...DEFAULT_GOOGLE_SYNC_CONFIG,
      ...(stored || {}),
      // Keep config.clientId strictly for explicit user overrides so bundled IDs stay out of storage/UI.
      clientId: (stored?.clientId || '').trim(),
    };
  }

  /**
   * Persists Google Sync configuration updates
   */
  public static async saveConfig(updates: Partial<GoogleSyncConfig>): Promise<GoogleSyncConfig> {
    const current = await this.getConfig();
    const merged: GoogleSyncConfig = { ...current, ...updates };
    if (typeof merged.clientId === 'string') {
      merged.clientId = merged.clientId.trim();
    }
    await storage.set(this.STORAGE_KEY, merged);
    return merged;
  }

  /**
   * Reads optional oauth2.client_id from manifest.json if bundled
   */
  public static getManifestOAuthClientId(): string {
    try {
      if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getManifest === 'function') {
        const manifest = chrome.runtime.getManifest() as any;
        const id = manifest?.oauth2?.client_id;
        if (typeof id === 'string' && id.trim() && !id.includes('YOUR_')) {
          return id.trim();
        }
      }
    } catch {}
    return '';
  }

  /**
   * Reads privately bundled Google OAuth Client ID injected at build time via VITE_GOOGLE_OAUTH_CLIENT_ID
   * (with fallback to manifest oauth2.client_id if configured).
   */
  public static getBundledOAuthClientId(): string {
    try {
      const envId = (import.meta.env?.VITE_GOOGLE_OAUTH_CLIENT_ID || '').trim();
      if (envId && !envId.includes('YOUR_')) {
        return envId;
      }
    } catch {}
    return this.getManifestOAuthClientId();
  }

  /**
   * Returns true when this build includes a privately bundled default Google OAuth Client ID.
   */
  public static hasBundledClientId(): boolean {
    return Boolean(this.getBundledOAuthClientId());
  }

  /**
   * Resolves effective OAuth Client ID prioritizing explicit override -> stored override -> build default.
   */
  public static getEffectiveClientId(explicitClientId?: string, storedClientId?: string): string {
    return (
      (explicitClientId || '').trim() ||
      (storedClientId || '').trim() ||
      this.getBundledOAuthClientId()
    );
  }

  /**
   * Returns the exact OAuth2 Redirect URI for this extension installation
   * (e.g. https://<ext-id>.chromiumapp.org/google on Chrome/Edge/Brave,
   * or https://<uuid>.extensions.allizom.org/google on Firefox)
   */
  public static getRedirectUri(): string {
    try {
      const b = (globalThis as any).browser;
      if (b?.identity?.getRedirectURL) {
        return b.identity.getRedirectURL('google');
      }
      if (typeof chrome !== 'undefined' && chrome.identity?.getRedirectURL) {
        return chrome.identity.getRedirectURL('google');
      }
      if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
        return `https://${chrome.runtime.id}.chromiumapp.org/google`;
      }
    } catch {}
    return 'https://<extension-id>.chromiumapp.org/google';
  }

  /**
   * Generates a cryptographic random state string for OAuth CSRF protection
   */
  private static generateOAuthState(): string {
    try {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch {}
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  /**
   * Parses `#access_token=...&expires_in=...&state=...` from an OAuth redirect URL
   */
  public static parseAuthCallbackUrl(
    callbackUrl: string,
    expectedState?: string
  ): { accessToken: string; expiresInSec: number } {
    if (!callbackUrl) {
      throw new Error('OAuth flow was cancelled or returned an empty callback URL.');
    }

    const hashIndex = callbackUrl.indexOf('#');
    const queryIndex = callbackUrl.indexOf('?');
    const rawParams =
      hashIndex >= 0
        ? callbackUrl.slice(hashIndex + 1)
        : queryIndex >= 0
          ? callbackUrl.slice(queryIndex + 1)
          : '';

    const params = new URLSearchParams(rawParams);
    const error = params.get('error');
    if (error) {
      const desc = params.get('error_description') || error;
      throw new Error(`Google Sign-In failed: ${desc}`);
    }

    const returnedState = params.get('state');
    if (expectedState && returnedState !== expectedState) {
      throw new Error('OAuth state mismatch — blocked potential CSRF callback.');
    }

    const accessToken = params.get('access_token') || '';
    if (!accessToken) {
      throw new Error('Google OAuth response did not include an access_token.');
    }

    const expiresInSec = Math.max(60, parseInt(params.get('expires_in') || '3600', 10) || 3600);
    return { accessToken, expiresInSec };
  }

  /**
   * Runs WebExtension OAuth2 flow via browser/chrome.identity.launchWebAuthFlow
   * (with fallback to chrome.identity.getAuthToken when manifest.oauth2 is used without web clientId)
   */
  public static async requestOAuthToken(options: {
    clientId?: string;
    interactive: boolean;
    loginHint?: string;
  }): Promise<{ accessToken: string; expiresAt: number }> {
    const config = await this.getConfig();
    const clientId = this.getEffectiveClientId(options.clientId, config.clientId);

    // Path A: Cross-browser launchWebAuthFlow using OAuth 2.0 Web Client ID
    const b = (globalThis as any).browser;
    const hasLaunchWebAuthFlow =
      Boolean(b?.identity?.launchWebAuthFlow) ||
      (typeof chrome !== 'undefined' && Boolean(chrome.identity?.launchWebAuthFlow));

    if (clientId && hasLaunchWebAuthFlow) {
      const state = this.generateOAuthState();
      const redirectUri = this.getRedirectUri();
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', clientId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'token');
      authUrl.searchParams.set('scope', GOOGLE_OAUTH_SCOPES);
      authUrl.searchParams.set('include_granted_scopes', 'true');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('prompt', options.interactive ? 'select_account' : 'none');
      if (options.loginHint) {
        authUrl.searchParams.set('login_hint', options.loginHint);
      }

      const callbackUrl = await this.invokeLaunchWebAuthFlow(authUrl.toString(), options.interactive);
      const { accessToken, expiresInSec } = this.parseAuthCallbackUrl(callbackUrl, state);
      return {
        accessToken,
        expiresAt: Date.now() + (expiresInSec - 60) * 1000,
      };
    }

    // Path B: Native Chrome identity.getAuthToken if manifest oauth2 client is configured (dead-code eliminated in Firefox)
    if (import.meta.env.BROWSER !== 'firefox') {
      if (typeof chrome !== 'undefined' && chrome.identity?.getAuthToken && this.getManifestOAuthClientId()) {
        const token = await new Promise<string>((resolve, reject) => {
          chrome.identity.getAuthToken({ interactive: options.interactive }, (res: any) => {
            const err = chrome.runtime?.lastError;
            const tokenStr = typeof res === 'string' ? res : res?.token;
            if (err || !tokenStr) {
              reject(new Error(err?.message || 'Unable to acquire Chrome Google Auth token'));
            } else {
              resolve(tokenStr);
            }
          });
        });
        return {
          accessToken: token,
          expiresAt: Date.now() + 50 * 60 * 1000,
        };
      }
    }

    if (!clientId) {
      throw new Error(
        this.hasBundledClientId()
          ? 'Google Sign-In is not configured for this build.'
          : 'Enter your Google OAuth 2.0 Client ID first (see the 3-step setup guide below).'
      );
    }

    throw new Error('Browser identity API is unavailable in this context.');
  }

  private static async invokeLaunchWebAuthFlow(url: string, interactive: boolean): Promise<string> {
    const b = (globalThis as any).browser;
    if (b?.identity?.launchWebAuthFlow) {
      const res = await b.identity.launchWebAuthFlow({ url, interactive });
      return String(res || '');
    }

    return new Promise<string>((resolve, reject) => {
      chrome.identity.launchWebAuthFlow({ url, interactive }, (responseUrl?: string) => {
        const err = chrome.runtime?.lastError;
        if (err) {
          reject(new Error(err.message || 'Google Sign-In cancelled'));
          return;
        }
        if (!responseUrl) {
          reject(new Error('Google Sign-In was cancelled before completion'));
          return;
        }
        resolve(responseUrl);
      });
    });
  }

  /**
   * Ensures a valid, non-expired Google OAuth access token (refreshing silently if needed)
   */
  public static async getValidAccessToken(forceRefresh = false): Promise<string> {
    const config = await this.getConfig();
    if (!config.signedIn) {
      throw new Error('Not signed in to a Google Account.');
    }

    const now = Date.now();
    if (
      !forceRefresh &&
      config.accessToken &&
      config.tokenExpiresAt &&
      config.tokenExpiresAt > now + 60_000
    ) {
      return config.accessToken;
    }

    // Silent background token refresh (no popup!)
    const refreshed = await this.requestOAuthToken({
      clientId: config.clientId,
      interactive: false,
      loginHint: config.user?.email,
    });
    await this.saveConfig({
      accessToken: refreshed.accessToken,
      tokenExpiresAt: refreshed.expiresAt,
    });
    return refreshed.accessToken;
  }

  /**
   * Executes an authenticated Google API fetch with automatic 1x silent token refresh on HTTP 401
   */
  private static async googleFetch(
    url: string,
    init: RequestInit = {},
    allowRetry = true
  ): Promise<Response> {
    const token = await this.getValidAccessToken(false);
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${token}`);

    const res = await fetch(url, { ...init, headers });
    if (res.status === 401 && allowRetry) {
      const freshToken = await this.getValidAccessToken(true);
      const retryHeaders = new Headers(init.headers || {});
      retryHeaders.set('Authorization', `Bearer ${freshToken}`);
      return fetch(url, { ...init, headers: retryHeaders });
    }
    return res;
  }

  /**
   * Fetches the authenticated user's Google profile (email, name, picture, sub)
   */
  public static async fetchGoogleUserProfile(accessToken: string): Promise<GoogleUserProfile> {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Google user profile (HTTP ${res.status})`);
    }
    const data = await res.json();
    return {
      sub: String(data.sub || data.id || ''),
      email: String(data.email || ''),
      name: String(data.name || data.email || 'Google User'),
      picture: data.picture ? String(data.picture) : undefined,
    };
  }

  /**
   * Interactive Sign-In with Google + immediate bidirectional cloud hydration!
   * - If the Google Account already has Autobrow data in Drive `appDataFolder`, downloads & smart-merges
   *   all scripts, settings, CV profiles, macros, schedules, vault, and Excel tasks onto this PC/browser.
   * - Otherwise initializes Drive `appDataFolder` with this PC's current data.
   */
  public static async signInAndSync(options?: { clientId?: string }): Promise<{
    success: boolean;
    user?: GoogleUserProfile;
    action?: 'pulled_and_merged' | 'initialized_cloud';
    summary?: string;
    error?: string;
  }> {
    try {
      if (options?.clientId !== undefined) {
        await this.saveConfig({ clientId: options.clientId.trim() });
      }

      const { accessToken, expiresAt } = await this.requestOAuthToken({
        clientId: options?.clientId,
        interactive: true,
      });

      const user = await this.fetchGoogleUserProfile(accessToken);

      await this.saveConfig({
        signedIn: true,
        accessToken,
        tokenExpiresAt: expiresAt,
        user,
        driveFileId: undefined,
        remoteModifiedTime: undefined,
        autoSync: true,
      });

      // Check if this Google Account already has synced Autobrow data in Drive appDataFolder
      const remoteMeta = await this.findAppDataFile();
      if (remoteMeta) {
        const pullRes = await this.pullFromDrive({ mergeMode: 'smart_merge' });
        if (!pullRes.success) {
          return { success: false, user, error: pullRes.error };
        }
        // Push unified merged state back so any local-only custom scripts on this PC are also saved to Google Drive
        await this.pushToDrive();
        const summary = `Signed in as ${user.email} — synced ${pullRes.restored?.scriptsCount ?? 0} scripts & ${pullRes.restored?.tasksCount ?? 0} batch tasks to this browser!`;
        await this.saveConfig({ lastSyncTimestamp: Date.now(), lastSyncStatus: summary });
        return {
          success: true,
          user,
          action: 'pulled_and_merged',
          summary,
        };
      }

      // Brand-new cloud account: upload current local data immediately
      const pushRes = await this.pushToDrive();
      if (!pushRes.success) {
        return { success: false, user, error: pushRes.error };
      }
      const summary = `Signed in as ${user.email} — initialized cloud backup in your Google Account!`;
      await this.saveConfig({ lastSyncTimestamp: Date.now(), lastSyncStatus: summary });
      return {
        success: true,
        user,
        action: 'initialized_cloud',
        summary,
      };
    } catch (err: any) {
      const msg = err?.message || 'Google Sign-In failed';
      await this.saveConfig({ lastSyncStatus: `Sign-in error: ${msg}` });
      return { success: false, error: msg };
    }
  }

  /**
   * Signs out of Google Account on this browser (keeps local scripts/data intact)
   */
  public static async signOut(): Promise<void> {
    const config = await this.getConfig();
    if (config.accessToken) {
      fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(config.accessToken)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      ).catch(() => {});

      if (import.meta.env.BROWSER !== 'firefox') {
        try {
          if (typeof chrome !== 'undefined' && chrome.identity?.removeCachedAuthToken) {
            chrome.identity.removeCachedAuthToken({ token: config.accessToken }, () => {});
          }
        } catch {}
      }
    }

    await this.saveConfig({
      signedIn: false,
      accessToken: undefined,
      tokenExpiresAt: undefined,
      user: undefined,
      driveFileId: undefined,
      remoteModifiedTime: undefined,
      lastSyncStatus: 'Signed out',
    });
  }

  /**
   * Queries Google Drive `appDataFolder` for Autobrow's sync file metadata
   */
  public static async findAppDataFile(): Promise<{
    id: string;
    name: string;
    modifiedTime: string;
    size?: string;
  } | null> {
    const query = encodeURIComponent(`name='${this.DRIVE_FILE_NAME}' and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${query}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name,modifiedTime,size)`;

    const res = await this.googleFetch(url);
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Google Drive query failed (${res.status}): ${errText.slice(0, 140)}`);
    }

    const data = await res.json();
    const file = Array.isArray(data.files) && data.files.length > 0 ? data.files[0] : null;
    if (!file?.id) return null;

    await this.saveConfig({ driveFileId: file.id });
    return file;
  }

  /**
   * Builds the complete local Autobrow snapshot for cloud persistence
   */
  public static async buildCloudPayload(): Promise<AutobrowCloudPayload> {
    const [
      config,
      scripts,
      deletedScriptIds,
      cvProfiles,
      settings,
      batchTasks,
      activeBatchTaskId,
      schedules,
      vault,
      workflows,
      datasets,
      blockedElements,
      deletedBlockedElementIds,
      hiptCompletedLedger,
      hiptArrearLedger,
      hiptConfig,
      zoomProfiles,
    ] = await Promise.all([
      this.getConfig(),
      storage.getScripts(),
      storage.getDeletedScriptIds(),
      storage.getCVProfiles(),
      storage.getSettings(),
      getStoredExcelTasks(),
      getStoredActiveExcelTaskId(),
      storage.get<any[]>('autobrow_schedules', []),
      storage.get<any[]>('autobrow_encrypted_vault', []),
      storage.get<any[]>('autobrow_workflows', []),
      storage.getDatasets(),
      storage.getElementBlockRules(),
      storage.getDeletedElementBlockIds(),
      storage.get<Record<string, any>>('autobrow_hipt_completed_ledger_v1', {}),
      storage.get<Record<string, any>>('autobrow_hipt_arrear_ledger_v1', {}),
      storage.get<Record<string, any> | null>('autobrow_hipt_config_v1', null),
      storage.get<any>('autobrow_zoom_profiles_v1', null),
    ]);

    return {
      app: 'Autobrow',
      schemaVersion: 1,
      version: EXTENSION_VERSION,
      timestamp: Date.now(),
      exportDate: new Date().toISOString(),
      accountEmail: config.user?.email,
      scripts,
      deletedScriptIds,
      cvProfiles,
      settings,
      batchTasks,
      activeBatchTaskId,
      schedules,
      vault,
      workflows,
      datasets,
      blockedElements,
      deletedBlockedElementIds,
      hiptCompletedLedger,
      hiptArrearLedger,
      ...(hiptConfig ? { hiptConfig } : {}),
      ...(zoomProfiles ? { zoomProfiles } : {}),
    };
  }

  /**
   * Uploads the current Autobrow snapshot to the signed-in user's Google Drive `appDataFolder`
   */
  public static async pushToDrive(): Promise<{
    success: boolean;
    fileId?: string;
    modifiedTime?: string;
    error?: string;
  }> {
    if (this.syncInFlight) {
      return { success: true };
    }
    this.syncInFlight = true;

    try {
      const config = await this.getConfig();
      if (!config.signedIn) {
        return { success: false, error: 'Not signed in with Google' };
      }

      const payload = await this.buildCloudPayload();
      const jsonBody = JSON.stringify(payload);

      let fileId = config.driveFileId;
      if (!fileId) {
        const existing = await this.findAppDataFile();
        fileId = existing?.id;
      }

      let response: Response | null = null;

      if (fileId) {
        response = await this.googleFetch(
          `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,modifiedTime,size`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: jsonBody,
          }
        );

        // If the remote file was deleted externally, recreate cleanly in appDataFolder
        if (response.status === 404) {
          fileId = undefined;
          response = null;
        }
      }

      if (!fileId || !response) {
        const boundary = 'autobrow_drive_sync_' + Date.now().toString(16);
        const metadata = JSON.stringify({
          name: this.DRIVE_FILE_NAME,
          parents: ['appDataFolder'],
          mimeType: 'application/json',
        });
        const multipartBody =
          `--${boundary}\r\n` +
          `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
          `${metadata}\r\n` +
          `--${boundary}\r\n` +
          `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
          `${jsonBody}\r\n` +
          `--${boundary}--`;

        response = await this.googleFetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime,size',
          {
            method: 'POST',
            headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
            body: multipartBody,
          }
        );
      }

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Google Drive upload error (${response.status}): ${errText.slice(0, 150)}`);
      }

      const fileMeta = await response.json();
      const customCount = payload.scripts.filter(
        (s) => payload.settings.enableStarterScripts || !isStarterTemplateScript(s)
      ).length;
      const tasksCount = Object.keys(payload.batchTasks || {}).length;

      await this.saveConfig({
        driveFileId: fileMeta.id,
        remoteModifiedTime: fileMeta.modifiedTime,
        lastSyncTimestamp: Date.now(),
        lastSyncStatus: `Synced to Google Account (${customCount} scripts, ${tasksCount} batch tasks)`,
      });

      return {
        success: true,
        fileId: fileMeta.id,
        modifiedTime: fileMeta.modifiedTime,
      };
    } catch (err: any) {
      const msg = err?.message || 'Failed to sync to Google Drive';
      await this.saveConfig({ lastSyncStatus: `Sync failed: ${msg}` });
      return { success: false, error: msg };
    } finally {
      this.syncInFlight = false;
    }
  }

  /**
   * Downloads the user's cloud snapshot from Google Drive `appDataFolder` and hydrates this PC/browser
   */
  public static async pullFromDrive(options?: {
    mergeMode?: 'smart_merge' | 'replace';
  }): Promise<{
    success: boolean;
    restored?: {
      scriptsCount: number;
      cvProfilesCount: number;
      tasksCount: number;
    };
    error?: string;
  }> {
    const mergeMode = options?.mergeMode || 'smart_merge';
    try {
      const config = await this.getConfig();
      if (!config.signedIn) {
        return { success: false, error: 'Not signed in with Google' };
      }

      const fileMeta = await this.findAppDataFile();
      if (!fileMeta) {
        return { success: false, error: 'No Autobrow cloud backup found in this Google Account yet.' };
      }

      const res = await this.googleFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileMeta.id)}?alt=media`
      );
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Failed to download cloud data (${res.status}): ${errText.slice(0, 140)}`);
      }

      const remoteData = (await res.json()) as Partial<AutobrowCloudPayload>;
      const counts = await this.applyCloudPayloadLocally(remoteData, mergeMode);

      await this.saveConfig({
        driveFileId: fileMeta.id,
        remoteModifiedTime: fileMeta.modifiedTime,
        lastSyncTimestamp: Date.now(),
        lastSyncStatus: `Synced from Google Account (${counts.scriptsCount} scripts, ${counts.tasksCount} batch tasks)`,
      });

      sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });

      return {
        success: true,
        restored: counts,
      };
    } catch (err: any) {
      const msg = err?.message || 'Failed to pull from Google Drive';
      await this.saveConfig({ lastSyncStatus: `Pull failed: ${msg}` });
      return { success: false, error: msg };
    }
  }

  /**
   * Applies or smart-merges a cloud payload into local extension storage without triggering sync loops
   */
  public static async applyCloudPayloadLocally(
    remote: Partial<AutobrowCloudPayload>,
    mergeMode: 'smart_merge' | 'replace' = 'smart_merge'
  ): Promise<{ scriptsCount: number; cvProfilesCount: number; tasksCount: number }> {
    // 1. Deleted script tombstones (union of remote + local deletion timestamps)
    const localDeleted = await storage.getDeletedScriptIds();
    const mergedDeleted: Record<string, number> =
      mergeMode === 'replace'
        ? { ...(remote.deletedScriptIds || {}) }
        : { ...localDeleted };

    if (mergeMode === 'smart_merge' && remote.deletedScriptIds) {
      for (const [id, deletedAt] of Object.entries(remote.deletedScriptIds)) {
        if (!mergedDeleted[id] || deletedAt > mergedDeleted[id]) {
          mergedDeleted[id] = deletedAt;
        }
      }
    }
    await storage.setDeletedScriptIds(mergedDeleted);

    // 2. Settings (remote account settings take precedence so new PC immediately gets user's theme & URL rules)
    let effectiveSettings = await storage.getSettings();
    if (remote.settings && typeof remote.settings === 'object') {
      effectiveSettings = await storage.saveSettings(remote.settings, { syncCloud: false });
    }

    // 3. Scripts (smart merge by canonical built-in / ID + version + updatedAt while respecting deletion tombstones)
    let finalScripts: UserScript[] = [];
    const remoteScripts = Array.isArray(remote.scripts) ? remote.scripts : [];
    if (mergeMode === 'replace') {
      finalScripts = remoteScripts;
    } else {
      const localScripts = await storage.getScripts();
      const byId = new Map<string, UserScript>();
      let mergedDeletedChanged = false;
      const now = Date.now();
      const resolveKey = (s: UserScript) =>
        isBuiltinPortalScript(s) ? s.id : findBuiltinPortalEntryByLegacyName(s.name)?.id || s.id;

      const resolveMergedEnabled = (
        existing: UserScript,
        candidate: UserScript
      ): { enabled: boolean; stateUpdatedAt?: number } => {
        const eStateTs = existing.stateUpdatedAt || 0;
        const cStateTs = candidate.stateUpdatedAt || 0;
        if (eStateTs > 0 || cStateTs > 0) {
          if (cStateTs > eStateTs) {
            return { enabled: candidate.enabled, stateUpdatedAt: cStateTs };
          }
          return { enabled: existing.enabled, stateUpdatedAt: eStateTs };
        }
        const eUpd = existing.updatedAt || 0;
        const cUpd = candidate.updatedAt || 0;
        if (cUpd > eUpd) {
          return { enabled: candidate.enabled };
        }
        return { enabled: existing.enabled };
      };

      const mergePair = (existing: UserScript, candidate: UserScript, key: string): UserScript => {
        const statePick = resolveMergedEnabled(existing, candidate);
        const statePatch = statePick.stateUpdatedAt ? { stateUpdatedAt: statePick.stateUpdatedAt } : {};
        if (isBuiltinPortalScript({ id: key })) {
          const verCmp = compareScriptVersions(candidate.version, existing.version);
          if (
            verCmp > 0 ||
            (verCmp === 0 && (candidate.updatedAt || 0) >= (existing.updatedAt || 0))
          ) {
            return {
              ...candidate,
              enabled: statePick.enabled,
              ...statePatch,
              createdAt: Math.min(existing.createdAt || candidate.createdAt, candidate.createdAt || existing.createdAt),
              updatedAt: Math.max(existing.updatedAt || 0, candidate.updatedAt || 0),
            };
          }
          return {
            ...existing,
            enabled: statePick.enabled,
            ...statePatch,
          };
        }
        if (
          isStarterTemplateScript(candidate) ||
          (candidate.updatedAt || 0) >= (existing.updatedAt || 0)
        ) {
          return {
            ...candidate,
            enabled: statePick.enabled,
            ...statePatch,
          };
        }
        return {
          ...existing,
          enabled: statePick.enabled,
          ...statePatch,
        };
      };

      for (const ls of localScripts) {
        const key = resolveKey(ls);
        const deletedAt = Math.max(mergedDeleted[ls.id] || 0, mergedDeleted[key] || 0);
        if (deletedAt && deletedAt >= (ls.updatedAt || 0)) continue;
        if (key !== ls.id) {
          mergedDeleted[ls.id] = now;
          mergedDeletedChanged = true;
        }
        const candidate: UserScript = key !== ls.id ? { ...ls, id: key } : ls;
        const existing = byId.get(key);
        if (!existing) {
          byId.set(key, candidate);
        } else {
          byId.set(key, mergePair(existing, candidate, key));
        }
      }

      for (const rs of remoteScripts) {
        const key = resolveKey(rs);
        const deletedAt = Math.max(mergedDeleted[rs.id] || 0, mergedDeleted[key] || 0);
        if (deletedAt && deletedAt >= (rs.updatedAt || 0)) continue;
        if (key !== rs.id) {
          mergedDeleted[rs.id] = now;
          mergedDeletedChanged = true;
        }
        const candidate: UserScript = key !== rs.id ? { ...rs, id: key } : rs;
        const existing = byId.get(key);
        if (!existing) {
          byId.set(key, candidate);
        } else {
          byId.set(key, mergePair(existing, candidate, key));
        }
      }

      if (mergedDeletedChanged) {
        await storage.setDeletedScriptIds(mergedDeleted);
      }
      finalScripts = Array.from(byId.values());
    }
    await storage.saveScriptsBulk(finalScripts, { syncCloud: false, replaceAll: true });

    // 4. CV Profiles
    let cvProfilesCount = 0;
    if (Array.isArray(remote.cvProfiles)) {
      if (mergeMode === 'replace') {
        await storage.set('autobrow_cv_profiles', remote.cvProfiles);
        cvProfilesCount = remote.cvProfiles.length;
      } else {
        await storage.saveCVProfilesBulk(remote.cvProfiles, { syncCloud: false });
        cvProfilesCount = (await storage.getCVProfiles()).length;
      }
    }

    // 5. Excel Batch Tasks & Active Task ID
    let tasksCount = 0;
    if (remote.batchTasks && typeof remote.batchTasks === 'object') {
      if (mergeMode === 'replace') {
        await setStoredExcelTasks(remote.batchTasks);
        tasksCount = Object.keys(remote.batchTasks).length;
      } else {
        const localTasks = await getStoredExcelTasks();
        const mergedTasks: Record<string, ExcelBatchTask> = { ...localTasks };
        for (const [taskId, rTask] of Object.entries(remote.batchTasks)) {
          const lTask = mergedTasks[taskId];
          if (!lTask || (rTask.updatedAt || 0) >= (lTask.updatedAt || 0)) {
            mergedTasks[taskId] = rTask;
          }
        }
        await setStoredExcelTasks(mergedTasks);
        tasksCount = Object.keys(mergedTasks).length;
      }
    }
    if (remote.activeBatchTaskId) {
      await setStoredActiveExcelTaskId(remote.activeBatchTaskId);
    }

    // 6. Workflows / Macros, Schedules, Encrypted Vault, Datasets
    const mergeByIdArray = async (key: string, incoming?: any[]) => {
      if (!Array.isArray(incoming)) return;
      if (mergeMode === 'replace') {
        await storage.set(key, incoming);
        return;
      }
      const localArr = await storage.get<any[]>(key, []);
      const map = new Map<string, any>();
      for (const item of localArr) {
        if (item?.id) map.set(item.id, item);
      }
      for (const item of incoming) {
        if (!item?.id) continue;
        const prev = map.get(item.id);
        const rTime = item.updatedAt || item.createdAt || 0;
        const lTime = prev ? prev.updatedAt || prev.createdAt || 0 : -1;
        if (!prev || rTime >= lTime) {
          map.set(item.id, item);
        }
      }
      await storage.set(key, Array.from(map.values()));
    };

    await Promise.all([
      mergeByIdArray('autobrow_schedules', remote.schedules),
      mergeByIdArray('autobrow_encrypted_vault', remote.vault),
      mergeByIdArray(
        'autobrow_workflows',
        Array.isArray(remote.workflows) ? remote.workflows : (remote as any).macros
      ),
      mergeByIdArray('autobrow_datasets', remote.datasets),
    ]);

    // 7. Visual Element Blocker rules & deletion tombstones
    if (Array.isArray(remote.blockedElements) || remote.deletedBlockedElementIds) {
      const localDeletedBlockIds = await storage.getDeletedElementBlockIds();
      const mergedDeletedBlocks: Record<string, number> =
        mergeMode === 'replace'
          ? { ...(remote.deletedBlockedElementIds || {}) }
          : { ...localDeletedBlockIds };
      if (mergeMode === 'smart_merge' && remote.deletedBlockedElementIds) {
        for (const [id, deletedAt] of Object.entries(remote.deletedBlockedElementIds)) {
          if (!mergedDeletedBlocks[id] || deletedAt > mergedDeletedBlocks[id]) {
            mergedDeletedBlocks[id] = deletedAt;
          }
        }
      }
      await storage.setDeletedElementBlockIds(mergedDeletedBlocks);

      const localBlocks = await storage.getElementBlockRules();
      const mergedBlocks = mergeElementBlockRules(
        localBlocks,
        remote.blockedElements,
        mergedDeletedBlocks,
        mergeMode
      );
      await storage.saveElementBlockRulesBulk(mergedBlocks, { syncCloud: false, replaceAll: true });
    }

    // 8. HIPT processing ledgers & static defaults (passive status data for cross-PC resume)
    const mergeHiptLedger = async (storageKey: string, incoming?: Record<string, any>) => {
      if (!incoming || typeof incoming !== 'object') return;
      if (mergeMode === 'replace') {
        await storage.set(storageKey, incoming);
        return;
      }
      const localLedger = await storage.get<Record<string, any>>(storageKey, {});
      const merged: Record<string, any> = { ...(localLedger || {}) };
      for (const [k, rEntry] of Object.entries(incoming)) {
        const lEntry = merged[k];
        if (!lEntry || (rEntry?.savedAt || 0) >= (lEntry?.savedAt || 0)) {
          merged[k] = rEntry;
        }
      }
      await storage.set(storageKey, merged);
    };
    await mergeHiptLedger('autobrow_hipt_completed_ledger_v1', remote.hiptCompletedLedger);
    await mergeHiptLedger('autobrow_hipt_arrear_ledger_v1', remote.hiptArrearLedger);
    if (remote.hiptConfig && typeof remote.hiptConfig === 'object') {
      if (mergeMode === 'replace') {
        await storage.set('autobrow_hipt_config_v1', remote.hiptConfig);
      } else {
        const localCfg = await storage.get<Record<string, any> | null>('autobrow_hipt_config_v1', null);
        if (!localCfg) {
          await storage.set('autobrow_hipt_config_v1', remote.hiptConfig);
        }
      }
    }

    // 9. Per-URL Zoom Profiles & Rules
    if (remote.zoomProfiles && typeof remote.zoomProfiles === 'object') {
      if (mergeMode === 'replace') {
        await storage.set('autobrow_zoom_profiles_v1', remote.zoomProfiles);
      } else {
        const localZoom = await storage.get<any>('autobrow_zoom_profiles_v1', {
          profiles: [],
          rules: [],
        });
        const profMap = new Map<string, any>();
        for (const p of Array.isArray(localZoom?.profiles) ? localZoom.profiles : []) {
          if (p?.id) profMap.set(p.id, p);
        }
        for (const p of Array.isArray(remote.zoomProfiles?.profiles) ? remote.zoomProfiles.profiles : []) {
          if (p?.id && !profMap.has(p.id)) profMap.set(p.id, p);
        }
        const ruleMap = new Map<string, any>();
        for (const r of Array.isArray(localZoom?.rules) ? localZoom.rules : []) {
          if (r?.scope && r?.pattern) ruleMap.set(`${r.scope}::${String(r.pattern).toLowerCase()}`, r);
        }
        for (const r of Array.isArray(remote.zoomProfiles?.rules) ? remote.zoomProfiles.rules : []) {
          if (!r?.scope || !r?.pattern) continue;
          const rk = `${r.scope}::${String(r.pattern).toLowerCase()}`;
          const prev = ruleMap.get(rk);
          if (!prev || (r.updatedAt || 0) >= (prev.updatedAt || 0)) {
            ruleMap.set(rk, r);
          }
        }
        await storage.set('autobrow_zoom_profiles_v1', {
          profiles: Array.from(profMap.values()),
          rules: Array.from(ruleMap.values()),
        });
      }
    }

    const visibleScriptsCount = finalScripts.filter(
      (s) => effectiveSettings.enableStarterScripts || !isStarterTemplateScript(s)
    ).length;

    return {
      scriptsCount: visibleScriptsCount,
      cvProfilesCount,
      tasksCount,
    };
  }

  /**
   * Lightweight multi-PC check: polls Drive `modifiedTime` and pulls automatically
   * if another PC updated the Google Account's cloud state.
   */
  public static async checkAndPullIfNewer(): Promise<boolean> {
    if (this.syncInFlight) return false;
    try {
      const config = await this.getConfig();
      if (!config.signedIn || !config.autoSync) return false;

      const remoteMeta = await this.findAppDataFile();
      if (!remoteMeta?.modifiedTime) return false;

      if (!config.remoteModifiedTime) {
        const res = await this.pullFromDrive({ mergeMode: 'smart_merge' });
        return res.success;
      }

      const remoteMs = Date.parse(remoteMeta.modifiedTime);
      const localKnownMs = Date.parse(config.remoteModifiedTime);
      if (!isNaN(remoteMs) && (isNaN(localKnownMs) || remoteMs > localKnownMs + 1000)) {
        const res = await this.pullFromDrive({ mergeMode: 'smart_merge' });
        return res.success;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Debounces rapid local edits (3.5s) and pushes to Google Drive when signed in with autoSync enabled
   */
  public static triggerDebouncedAutoSync(): void {
    if (this.autoSyncTimer) clearTimeout(this.autoSyncTimer);

    this.autoSyncTimer = setTimeout(async () => {
      try {
        const config = await this.getConfig();
        if (config.signedIn && config.autoSync) {
          await this.pushToDrive();
        }
      } catch (err) {
        console.debug('[Autobrow Google Sync] Auto-sync deferred:', err);
      }
    }, 3500);
  }
}
