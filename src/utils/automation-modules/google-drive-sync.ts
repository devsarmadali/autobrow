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

import { UserScript, CVProfile, ScrapedDataset, ElementBlockRule, ScriptLog } from '../../types/script';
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
import { buildScriptsZipBytes } from '../script-archive';
import {
  mergeUiptSharedSheets,
  UIPT_SHARED_SHEET_REMOVED_AT_KEY,
  UIPT_SHARED_SHEET_STORAGE_KEY,
  UiptSharedSheetState,
} from '../uipt-sheet-storage';

export interface ScriptArchiveEntry {
  id: string;
  name: string;
  createdTime?: string;
  modifiedTime: string;
  size?: string;
}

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
  processingDriveFileId?: string;
  processingRemoteModifiedTime?: string;
  syncProcessingFiles?: boolean;
  autoScriptArchive?: boolean;
  lastScriptArchiveSlot?: string;
  lastScriptArchiveTimestamp?: number;
  lastScriptArchiveFileName?: string;
  autoSync: boolean;
  lastSyncTimestamp?: number;
  lastSyncStatus?: string;
}

export interface AutobrowProcessingPayload {
  app: 'Autobrow';
  kind: 'processing-files';
  schemaVersion: 1;
  version: string;
  timestamp: number;
  exportDate: string;
  accountEmail?: string;
  batchTasks: Record<string, ExcelBatchTask>;
  activeBatchTaskId?: string;
  hiptBulkState?: any;
  hiptCompletedLedger?: Record<string, any>;
  hiptArrearLedger?: Record<string, any>;
  hiptConfig?: Record<string, any>;
  hiptMode?: 'single' | 'bulk';
  hiptBulkWorkflow?: 'feed' | 'arrear';
  builtinScriptPrefs?: Record<string, any>;
  uiptSharedSheet?: UiptSharedSheetState | null;
  uiptSharedSheetRemovedAt?: number;
  datasets: ScrapedDataset[];
  logs: ScriptLog[];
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
  hiptMode?: 'single' | 'bulk';
  hiptBulkWorkflow?: 'feed' | 'arrear';
  logs?: ScriptLog[];
  zoomProfiles?: any;
}

export const DEFAULT_GOOGLE_SYNC_CONFIG: GoogleSyncConfig = {
  signedIn: false,
  clientId: '',
  autoSync: true,
  syncProcessingFiles: true,
  autoScriptArchive: true,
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
  public static readonly PROCESSING_DRIVE_FILE_NAME = 'autobrow-processing-files-v1.json';
  public static readonly SCRIPT_ARCHIVE_PREFIX = 'autobrow-scripts-archive-';
  public static readonly MAX_PROCESSING_BYTES = 8 * 1024 * 1024;
  public static readonly ALARM_NAME = 'autobrow_google_sync_poll';

  /**
   * Returns the semi-monthly archive slot ID in local time:
   * days 1-14 -> YYYY-MM-01, days 15-31 -> YYYY-MM-15.
   */
  public static getSemiMonthlyArchiveSlot(date: Date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const slotDay = date.getDate() >= 15 ? '15' : '01';
    return `${year}-${month}-${slotDay}`;
  }

  /**
   * Returns the next scheduled semi-monthly archive date (15th of current month or 1st of next month).
   */
  public static getNextScriptArchiveDate(date: Date = new Date()): Date {
    if (date.getDate() < 15) {
      return new Date(date.getFullYear(), date.getMonth(), 15, 0, 0, 0, 0);
    }
    return new Date(date.getFullYear(), date.getMonth() + 1, 1, 0, 0, 0, 0);
  }

  public static getScriptArchiveFileName(slot: string): string {
    return `${this.SCRIPT_ARCHIVE_PREFIX}${slot}.zip`;
  }

  private static autoSyncTimer: any = null;
  private static syncInFlight = false;
  private static applyingRemotePayload = false;

  public static isApplyingRemotePayload(): boolean {
    return this.applyingRemotePayload;
  }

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
   * Detects OAuth errors requiring interactive user re-authentication or consent
   */
  public static isInteractionRequiredError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err || '');
    return /interaction_required|login_required|consent_required|user interaction|account_selection_required|requires user interaction/i.test(
      msg
    );
  }

  /**
   * Ensures a valid, non-expired Google OAuth access token (refreshing silently first,
   * and seamlessly falling back to interactive re-auth when allowInteractive is true)
   */
  public static async getValidAccessToken(
    forceRefresh = false,
    allowInteractive = false
  ): Promise<string> {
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

    try {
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
    } catch (silentErr) {
      if (this.isInteractionRequiredError(silentErr)) {
        if (allowInteractive) {
          const refreshed = await this.requestOAuthToken({
            clientId: config.clientId,
            interactive: true,
            loginHint: config.user?.email,
          });
          await this.saveConfig({
            accessToken: refreshed.accessToken,
            tokenExpiresAt: refreshed.expiresAt,
          });
          return refreshed.accessToken;
        }
        throw new Error(
          'Google session expired (interaction_required). Click Sync Now or Reconnect Google to refresh.'
        );
      }
      throw silentErr;
    }
  }

  /**
   * Executes an authenticated Google API fetch with automatic 1x token refresh on HTTP 401
   */
  private static async googleFetch(
    url: string,
    init: RequestInit = {},
    allowRetry = true,
    allowInteractive = false
  ): Promise<Response> {
    const token = await this.getValidAccessToken(false, allowInteractive);
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${token}`);

    const res = await fetch(url, { ...init, headers });
    if (res.status === 401 && allowRetry) {
      const freshToken = await this.getValidAccessToken(true, allowInteractive);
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
      processingDriveFileId: undefined,
      processingRemoteModifiedTime: undefined,
      lastSyncStatus: 'Signed out',
    });
  }

  /**
   * Queries Google Drive `appDataFolder` for a named Autobrow JSON file
   */
  public static async findAppDataFileByName(
    fileName: string,
    allowInteractive = false
  ): Promise<{
    id: string;
    name: string;
    modifiedTime: string;
    size?: string;
  } | null> {
    const query = encodeURIComponent(`name='${fileName}' and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${query}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name,modifiedTime,size)`;

    const res = await this.googleFetch(url, {}, true, allowInteractive);
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Google Drive query failed (${res.status}): ${errText.slice(0, 140)}`);
    }

    const data = await res.json();
    const file = Array.isArray(data.files) && data.files.length > 0 ? data.files[0] : null;
    if (!file?.id) return null;

    if (fileName === this.DRIVE_FILE_NAME) {
      await this.saveConfig({ driveFileId: file.id });
    } else if (fileName === this.PROCESSING_DRIVE_FILE_NAME) {
      await this.saveConfig({ processingDriveFileId: file.id });
    }
    return file;
  }

  /**
   * Queries Google Drive `appDataFolder` for Autobrow's main sync file metadata
   */
  public static async findAppDataFile(allowInteractive = false): Promise<{
    id: string;
    name: string;
    modifiedTime: string;
    size?: string;
  } | null> {
    return this.findAppDataFileByName(this.DRIVE_FILE_NAME, allowInteractive);
  }

  /**
   * Queries Google Drive `appDataFolder` for Autobrow's processing-files sync file metadata
   */
  public static async findProcessingAppDataFile(allowInteractive = false): Promise<{
    id: string;
    name: string;
    modifiedTime: string;
    size?: string;
  } | null> {
    return this.findAppDataFileByName(this.PROCESSING_DRIVE_FILE_NAME, allowInteractive);
  }

  /**
   * Uploads a passive JSON file to the user's hidden Drive `appDataFolder` (PATCH or multipart POST)
   */
  private static async uploadAppDataJsonFile(
    fileName: string,
    jsonBody: string,
    existingFileId?: string,
    allowInteractive = false
  ): Promise<{ id: string; modifiedTime: string; size?: string }> {
    let fileId = existingFileId;
    if (!fileId) {
      const existing = await this.findAppDataFileByName(fileName, allowInteractive);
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
        },
        true,
        allowInteractive
      );

      // Recreate cleanly if the remote file was deleted externally
      if (response.status === 404) {
        fileId = undefined;
        response = null;
      }
    }

    if (!fileId || !response) {
      const boundary = 'autobrow_drive_sync_' + Date.now().toString(16);
      const metadata = JSON.stringify({
        name: fileName,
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
        },
        true,
        allowInteractive
      );
    }

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Google Drive upload error (${response.status}): ${errText.slice(0, 150)}`);
    }

    return await response.json();
  }

  /**
   * Builds the passive processing-files snapshot (Excel/CSV sheets, status ledgers, logs, resume state)
   */
  public static async buildProcessingPayload(): Promise<AutobrowProcessingPayload> {
    const [
      config,
      batchTasks,
      activeBatchTaskId,
      hiptBulkState,
      hiptCompletedLedger,
      hiptArrearLedger,
      hiptConfig,
      hiptMode,
      hiptBulkWorkflow,
      builtinScriptPrefs,
      uiptSharedSheet,
      uiptSharedSheetRemovedAt,
      datasets,
      logs,
    ] = await Promise.all([
      this.getConfig(),
      getStoredExcelTasks(),
      getStoredActiveExcelTaskId(),
      storage.get<any>('autobrow_hipt_bulk_state_v1', null),
      storage.get<Record<string, any>>('autobrow_hipt_completed_ledger_v1', {}),
      storage.get<Record<string, any>>('autobrow_hipt_arrear_ledger_v1', {}),
      storage.get<Record<string, any> | null>('autobrow_hipt_config_v1', null),
      storage.get<'single' | 'bulk' | null>('autobrow_hipt_mode_v1', null),
      storage.get<'feed' | 'arrear' | null>('autobrow_hipt_bulk_workflow_v1', null),
      storage.get<Record<string, any> | null>('autobrow_builtin_prefs_v1', null),
      storage.get<UiptSharedSheetState | null>(UIPT_SHARED_SHEET_STORAGE_KEY, null),
      storage.get<number>(UIPT_SHARED_SHEET_REMOVED_AT_KEY, 0),
      storage.getDatasets(),
      storage.getLogs(),
    ]);

    return {
      app: 'Autobrow',
      kind: 'processing-files',
      schemaVersion: 1,
      version: EXTENSION_VERSION,
      timestamp: Date.now(),
      exportDate: new Date().toISOString(),
      accountEmail: config.user?.email,
      batchTasks: batchTasks || {},
      ...(activeBatchTaskId ? { activeBatchTaskId } : {}),
      ...(hiptBulkState ? { hiptBulkState } : {}),
      hiptCompletedLedger: hiptCompletedLedger || {},
      hiptArrearLedger: hiptArrearLedger || {},
      ...(hiptConfig ? { hiptConfig } : {}),
      ...(hiptMode === 'single' || hiptMode === 'bulk' ? { hiptMode } : {}),
      ...(hiptBulkWorkflow === 'feed' || hiptBulkWorkflow === 'arrear' ? { hiptBulkWorkflow } : {}),
      ...(builtinScriptPrefs ? { builtinScriptPrefs } : {}),
      ...(uiptSharedSheet ? { uiptSharedSheet } : {}),
      ...(uiptSharedSheetRemovedAt ? { uiptSharedSheetRemovedAt } : {}),
      datasets: Array.isArray(datasets) ? datasets : [],
      logs: Array.isArray(logs) ? logs.slice(0, 200) : [],
    };
  }

  /**
   * Serializes processing files as passive JSON with automatic compaction if exceeding maxBytes.
   * Status ledgers, activeIndex resume pointers, and record statuses are always preserved.
   */
  public static serializeProcessingPayloadSafe(
    payload: AutobrowProcessingPayload,
    maxBytes: number = this.MAX_PROCESSING_BYTES
  ): { json: string; compacted: boolean } {
    const byteLen = (str: string): number =>
      typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length;

    let json = JSON.stringify(payload);
    if (byteLen(json) <= maxBytes) {
      return { json, compacted: false };
    }

    // Pass 1: Strip redundant rawTable from HIPT bulk state while keeping all records & activeIndex
    const stripped: AutobrowProcessingPayload = {
      ...payload,
      hiptBulkState: payload.hiptBulkState
        ? { ...payload.hiptBulkState, rawTable: [] }
        : undefined,
    };
    json = JSON.stringify(stripped);
    if (byteLen(json) <= maxBytes) {
      return { json, compacted: true };
    }

    // Pass 2: Trim large scraped datasets, strip UIPT rawRows (preserving PINs & all 3 status columns), and cap logs to 100 entries
    const compactedPayload: AutobrowProcessingPayload = {
      ...stripped,
      uiptSharedSheet: stripped.uiptSharedSheet
        ? { ...stripped.uiptSharedSheet, rawRows: undefined }
        : stripped.uiptSharedSheet,
      datasets: (stripped.datasets || []).map((ds) => ({
        ...ds,
        records: [],
      })),
      logs: (stripped.logs || []).slice(0, 100),
    };
    json = JSON.stringify(compactedPayload);
    return { json, compacted: true };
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
  public static async pushToDrive(options?: { interactive?: boolean }): Promise<{
    success: boolean;
    fileId?: string;
    modifiedTime?: string;
    error?: string;
  }> {
    const allowInteractive = Boolean(options?.interactive);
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
      const fileMeta = await this.uploadAppDataJsonFile(
        this.DRIVE_FILE_NAME,
        jsonBody,
        config.driveFileId,
        allowInteractive
      );

      let processingMeta: { id: string; modifiedTime: string; size?: string } | null = null;
      let hiptRecordsCount = 0;
      let ledgerCount = 0;
      let logsCount = 0;
      let compactedNote = '';

      if (config.syncProcessingFiles !== false) {
        const procPayload = await this.buildProcessingPayload();
        hiptRecordsCount = Array.isArray(procPayload.hiptBulkState?.records)
          ? procPayload.hiptBulkState.records.length
          : 0;
        ledgerCount =
          Object.keys(procPayload.hiptCompletedLedger || {}).length +
          Object.keys(procPayload.hiptArrearLedger || {}).length;
        logsCount = (procPayload.logs || []).length;
        const { json: procJson, compacted } = this.serializeProcessingPayloadSafe(procPayload);
        processingMeta = await this.uploadAppDataJsonFile(
          this.PROCESSING_DRIVE_FILE_NAME,
          procJson,
          config.processingDriveFileId,
          allowInteractive
        );
        if (compacted) compactedNote = ', compacted';
      }

      const customCount = payload.scripts.filter(
        (s) => payload.settings.enableStarterScripts || !isStarterTemplateScript(s)
      ).length;
      const tasksCount = Object.keys(payload.batchTasks || {}).length;
      const statusExtras =
        config.syncProcessingFiles !== false
          ? `, ${hiptRecordsCount} HIPT rows, ${ledgerCount} ledger entries, ${logsCount} logs${compactedNote}`
          : '';

      await this.saveConfig({
        driveFileId: fileMeta.id,
        remoteModifiedTime: fileMeta.modifiedTime,
        ...(processingMeta
          ? {
              processingDriveFileId: processingMeta.id,
              processingRemoteModifiedTime: processingMeta.modifiedTime,
            }
          : {}),
        lastSyncTimestamp: Date.now(),
        lastSyncStatus: `Synced to Google Account (${customCount} scripts, ${tasksCount} batch tasks${statusExtras})`,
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
   * Downloads the user's cloud snapshot (and processing files) from Google Drive `appDataFolder`
   */
  public static async pullFromDrive(options?: {
    mergeMode?: 'smart_merge' | 'replace';
    interactive?: boolean;
  }): Promise<{
    success: boolean;
    restored?: {
      scriptsCount: number;
      cvProfilesCount: number;
      tasksCount: number;
      hiptRecordsCount?: number;
      logsCount?: number;
    };
    error?: string;
  }> {
    const mergeMode = options?.mergeMode || 'smart_merge';
    const allowInteractive = Boolean(options?.interactive);
    try {
      const config = await this.getConfig();
      if (!config.signedIn) {
        return { success: false, error: 'Not signed in with Google' };
      }

      const fileMeta = await this.findAppDataFile(allowInteractive);
      if (!fileMeta) {
        return { success: false, error: 'No Autobrow cloud backup found in this Google Account yet.' };
      }

      const res = await this.googleFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileMeta.id)}?alt=media`,
        {},
        true,
        allowInteractive
      );
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Failed to download cloud data (${res.status}): ${errText.slice(0, 140)}`);
      }

      const remoteData = (await res.json()) as Partial<AutobrowCloudPayload>;
      const counts = await this.applyCloudPayloadLocally(remoteData, mergeMode);

      let processingFileMeta: { id: string; modifiedTime: string } | null = null;
      let procCounts = { tasksCount: counts.tasksCount, hiptRecordsCount: 0, logsCount: 0 };

      if (config.syncProcessingFiles !== false) {
        processingFileMeta = await this.findProcessingAppDataFile(allowInteractive);
        if (processingFileMeta) {
          const procRes = await this.googleFetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(processingFileMeta.id)}?alt=media`,
            {},
            true,
            allowInteractive
          );
          if (procRes.ok) {
            const remoteProc = (await procRes.json()) as Partial<AutobrowProcessingPayload>;
            procCounts = await this.applyProcessingPayloadLocally(remoteProc, mergeMode);
          }
        }
      }

      await this.saveConfig({
        driveFileId: fileMeta.id,
        remoteModifiedTime: fileMeta.modifiedTime,
        ...(processingFileMeta
          ? {
              processingDriveFileId: processingFileMeta.id,
              processingRemoteModifiedTime: processingFileMeta.modifiedTime,
            }
          : {}),
        lastSyncTimestamp: Date.now(),
        lastSyncStatus: `Synced from Google Account (${counts.scriptsCount} scripts, ${procCounts.tasksCount} batch tasks, ${procCounts.hiptRecordsCount} HIPT rows, ${procCounts.logsCount} logs)`,
      });

      sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });

      return {
        success: true,
        restored: {
          ...counts,
          tasksCount: procCounts.tasksCount,
          hiptRecordsCount: procCounts.hiptRecordsCount,
          logsCount: procCounts.logsCount,
        },
      };
    } catch (err: any) {
      const msg = err?.message || 'Failed to pull from Google Drive';
      await this.saveConfig({ lastSyncStatus: `Pull failed: ${msg}` });
      return { success: false, error: msg };
    }
  }

  /**
   * Smart-merges or replaces passive processing files, status ledgers, logs, and resume state
   */
  public static async applyProcessingPayloadLocally(
    remote: Partial<AutobrowProcessingPayload>,
    mergeMode: 'smart_merge' | 'replace' = 'smart_merge'
  ): Promise<{ tasksCount: number; hiptRecordsCount: number; logsCount: number }> {
    this.applyingRemotePayload = true;
    try {
      // 1. Excel Batch Tasks & Resume Cursor (union processedRows, keep max lastRowIndex)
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
            if (!lTask) {
              mergedTasks[taskId] = rTask;
              continue;
            }
            const rNewer = (rTask.updatedAt || 0) >= (lTask.updatedAt || 0);
            const base = rNewer ? rTask : lTask;
            const mergedProcessed = Array.from(
              new Set([...(lTask.processedRows || []), ...(rTask.processedRows || [])])
            ).sort((a, b) => a - b);
            const mergedLastRow = Math.max(lTask.lastRowIndex || 0, rTask.lastRowIndex || 0);
            mergedTasks[taskId] = {
              ...base,
              processedRows: mergedProcessed,
              lastRowIndex: mergedLastRow,
              completed: Boolean(lTask.completed || rTask.completed),
              updatedAt: Math.max(lTask.updatedAt || 0, rTask.updatedAt || 0),
            };
          }
          await setStoredExcelTasks(mergedTasks);
          tasksCount = Object.keys(mergedTasks).length;
        }
      } else {
        tasksCount = Object.keys(await getStoredExcelTasks()).length;
      }

      if (remote.activeBatchTaskId) {
        await setStoredActiveExcelTaskId(remote.activeBatchTaskId);
      }

      // 2. HIPT Completion & Arrear Ledgers (union by key, latest savedAt wins)
      const mergeHiptLedger = async (
        storageKey: string,
        incoming?: Record<string, any>
      ): Promise<Record<string, any>> => {
        const localLedger = await storage.get<Record<string, any>>(storageKey, {});
        if (!incoming || typeof incoming !== 'object') {
          return localLedger || {};
        }
        if (mergeMode === 'replace') {
          await storage.set(storageKey, incoming);
          return incoming;
        }
        const merged: Record<string, any> = { ...(localLedger || {}) };
        for (const [k, rEntry] of Object.entries(incoming)) {
          const lEntry = merged[k];
          if (!lEntry || (rEntry?.savedAt || 0) >= (lEntry?.savedAt || 0)) {
            merged[k] = rEntry;
          }
        }
        await storage.set(storageKey, merged);
        return merged;
      };

      const mergedFeedLedger = await mergeHiptLedger(
        'autobrow_hipt_completed_ledger_v1',
        remote.hiptCompletedLedger
      );
      const mergedArrearLedger = await mergeHiptLedger(
        'autobrow_hipt_arrear_ledger_v1',
        remote.hiptArrearLedger
      );

      // 3. HIPT Bulk State (records, rawTable, activeIndex) reconciled with merged ledgers
      let hiptRecordsCount = 0;
      const localBulk = await storage.get<any>('autobrow_hipt_bulk_state_v1', null);
      let chosenBulk: any = localBulk;
      if (remote.hiptBulkState && typeof remote.hiptBulkState === 'object') {
        if (mergeMode === 'replace') {
          chosenBulk = remote.hiptBulkState;
        } else {
          const localRecords = Array.isArray(localBulk?.records) ? localBulk.records : [];
          const remoteRecords = Array.isArray(remote.hiptBulkState.records)
            ? remote.hiptBulkState.records
            : [];
          if (localRecords.length === 0 && remoteRecords.length > 0) {
            chosenBulk = remote.hiptBulkState;
          } else if (remoteRecords.length > 0) {
            const remoteNewer =
              (remote.hiptBulkState.updatedAt || 0) >= (localBulk?.updatedAt || 0);
            chosenBulk = remoteNewer ? { ...remote.hiptBulkState } : { ...localBulk };
            // Preserve rawTable from the other side if the newer side was compacted
            if (
              (!Array.isArray(chosenBulk.rawTable) || chosenBulk.rawTable.length === 0) &&
              Array.isArray(localBulk?.rawTable) &&
              localBulk.rawTable.length > 0 &&
              localBulk.fileName === chosenBulk.fileName
            ) {
              chosenBulk.rawTable = localBulk.rawTable;
            }
          }
        }

        if (chosenBulk && Array.isArray(chosenBulk.records)) {
          const reconciledRecords = chosenBulk.records.map((rec: any) => {
            if (!rec || typeof rec !== 'object') return rec;
            const unitKey = rec.unitKey || '';
            const feedHit = unitKey ? mergedFeedLedger[unitKey] : undefined;
            const arrearHit = unitKey ? mergedArrearLedger[unitKey] : undefined;
            const nextRec = { ...rec };
            if (feedHit) {
              nextRec.status = 'saved';
              if (feedHit.systemPin && nextRec.unit && !nextRec.unit.systemPin) {
                nextRec.unit = { ...nextRec.unit, systemPin: feedHit.systemPin };
              }
            }
            if (arrearHit) {
              nextRec.arrearStatus = 'saved';
            }
            return nextRec;
          });
          let nextActiveIndex = Number.isFinite(chosenBulk.activeIndex)
            ? chosenBulk.activeIndex
            : 0;
          if (reconciledRecords[nextActiveIndex]?.status === 'saved') {
            const nextPending = reconciledRecords.findIndex((r: any) => r?.status !== 'saved');
            if (nextPending >= 0) nextActiveIndex = nextPending;
          }
          chosenBulk = {
            ...chosenBulk,
            records: reconciledRecords,
            activeIndex: nextActiveIndex,
          };
          await storage.set('autobrow_hipt_bulk_state_v1', chosenBulk);
          hiptRecordsCount = reconciledRecords.length;
        }
      } else if (Array.isArray(localBulk?.records)) {
        hiptRecordsCount = localBulk.records.length;
      }

      // 4. HIPT Config, Mode & Active Workflow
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
      if (remote.hiptMode === 'single' || remote.hiptMode === 'bulk') {
        const localMode = await storage.get<string | null>('autobrow_hipt_mode_v1', null);
        if (mergeMode === 'replace' || !localMode) {
          await storage.set('autobrow_hipt_mode_v1', remote.hiptMode);
        }
      }

      // 4b. Built-in portal script preferences & panel positions (per-script timestamp merge)
      if (remote.builtinScriptPrefs && typeof remote.builtinScriptPrefs === 'object') {
        if (mergeMode === 'replace') {
          await storage.set('autobrow_builtin_prefs_v1', remote.builtinScriptPrefs);
        } else {
          const localPrefs =
            (await storage.get<Record<string, any>>('autobrow_builtin_prefs_v1', {})) || {};
          const mergedPrefs: Record<string, any> = { ...localPrefs };
          for (const [scriptId, rVal] of Object.entries(remote.builtinScriptPrefs)) {
            const lVal = mergedPrefs[scriptId];
            if (!lVal || (rVal?.__updatedAt || 0) >= (lVal?.__updatedAt || 0)) {
              mergedPrefs[scriptId] = rVal;
            }
          }
          await storage.set('autobrow_builtin_prefs_v1', mergedPrefs);
        }
      }
      if (remote.hiptBulkWorkflow === 'feed' || remote.hiptBulkWorkflow === 'arrear') {
        const localWf = await storage.get<string | null>('autobrow_hipt_bulk_workflow_v1', null);
        if (mergeMode === 'replace' || !localWf) {
          await storage.set('autobrow_hipt_bulk_workflow_v1', remote.hiptBulkWorkflow);
        }
      }

      // 4c. UIPT Shared Property Sheet (Challan Issued / Calculate Tax / Challan Printed statuses)
      const localUiptSheet = await storage.get<UiptSharedSheetState | null>(
        UIPT_SHARED_SHEET_STORAGE_KEY,
        null
      );
      const localUiptRemovedAt = await storage.get<number>(
        UIPT_SHARED_SHEET_REMOVED_AT_KEY,
        0
      );
      const hasRemoteUiptInfo =
        remote.uiptSharedSheet !== undefined ||
        (typeof remote.uiptSharedSheetRemovedAt === 'number' &&
          remote.uiptSharedSheetRemovedAt > 0);
      if (hasRemoteUiptInfo) {
        const mergedUipt = mergeUiptSharedSheets(
          localUiptSheet,
          remote.uiptSharedSheet ?? null,
          localUiptRemovedAt || 0,
          remote.uiptSharedSheetRemovedAt || 0,
          mergeMode
        );
        if (mergedUipt.sheet) {
          await storage.set(UIPT_SHARED_SHEET_STORAGE_KEY, mergedUipt.sheet);
        } else {
          await storage.remove(UIPT_SHARED_SHEET_STORAGE_KEY);
        }
        await storage.set(UIPT_SHARED_SHEET_REMOVED_AT_KEY, mergedUipt.removedAt);
      }

      // 5. Scraped Datasets (merge by id & updatedAt)
      if (Array.isArray(remote.datasets)) {
        if (mergeMode === 'replace') {
          await storage.set('autobrow_datasets', remote.datasets);
        } else {
          const localDs = await storage.get<ScrapedDataset[]>('autobrow_datasets', []);
          const dsMap = new Map<string, ScrapedDataset>();
          for (const item of localDs) {
            if (item?.id) dsMap.set(item.id, item);
          }
          for (const item of remote.datasets) {
            if (!item?.id) continue;
            const prev = dsMap.get(item.id);
            if (!prev || (item.updatedAt || 0) >= (prev.updatedAt || 0)) {
              // Preserve local non-empty records if remote dataset was compacted
              if (
                prev &&
                (!Array.isArray(item.records) || item.records.length === 0) &&
                Array.isArray(prev.records) &&
                prev.records.length > 0
              ) {
                dsMap.set(item.id, { ...item, records: prev.records });
              } else {
                dsMap.set(item.id, item);
              }
            }
          }
          await storage.set('autobrow_datasets', Array.from(dsMap.values()));
        }
      }

      // 6. Execution Logs (union by id, newest-first, capped to logRetentionLimit)
      let logsCount = 0;
      if (Array.isArray(remote.logs)) {
        const settings = await storage.getSettings();
        const cap = Math.min(Math.max(settings.logRetentionLimit || 200, 50), 500);
        if (mergeMode === 'replace') {
          const trimmed = remote.logs.slice(0, cap);
          await storage.set('autobrow_logs', trimmed);
          logsCount = trimmed.length;
        } else {
          const localLogs = await storage.getLogs();
          const logMap = new Map<string, ScriptLog>();
          for (const entry of [...localLogs, ...remote.logs]) {
            if (!entry) continue;
            const key =
              entry.id || `${entry.timestamp || 0}::${entry.scriptId || ''}::${entry.message || ''}`;
            if (!logMap.has(key)) logMap.set(key, entry);
          }
          const mergedLogs = Array.from(logMap.values())
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
            .slice(0, cap);
          await storage.set('autobrow_logs', mergedLogs);
          logsCount = mergedLogs.length;
        }
      } else {
        logsCount = (await storage.getLogs()).length;
      }

      return { tasksCount, hiptRecordsCount, logsCount };
    } finally {
      this.applyingRemotePayload = false;
    }
  }

  /**
   * Applies or smart-merges a cloud payload into local extension storage without triggering sync loops
   */
  public static async applyCloudPayloadLocally(
    remote: Partial<AutobrowCloudPayload>,
    mergeMode: 'smart_merge' | 'replace' = 'smart_merge'
  ): Promise<{ scriptsCount: number; cvProfilesCount: number; tasksCount: number }> {
    this.applyingRemotePayload = true;
    try {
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
    } finally {
      this.applyingRemotePayload = false;
    }
  }

  /**
   * Lightweight multi-PC check: polls Drive `modifiedTime` for both core & processing files
   * and pulls automatically if another PC updated the Google Account's cloud state.
   */
  public static async checkAndPullIfNewer(): Promise<boolean> {
    if (this.syncInFlight) return false;
    try {
      const config = await this.getConfig();
      if (!config.signedIn || !config.autoSync) return false;

      const remoteMeta = await this.findAppDataFile();
      const procMeta =
        config.syncProcessingFiles !== false ? await this.findProcessingAppDataFile() : null;

      let shouldPull = false;
      if (remoteMeta?.modifiedTime) {
        if (!config.remoteModifiedTime) {
          shouldPull = true;
        } else {
          const remoteMs = Date.parse(remoteMeta.modifiedTime);
          const localKnownMs = Date.parse(config.remoteModifiedTime);
          if (!isNaN(remoteMs) && (isNaN(localKnownMs) || remoteMs > localKnownMs + 1000)) {
            shouldPull = true;
          }
        }
      }

      if (!shouldPull && procMeta?.modifiedTime) {
        if (!config.processingRemoteModifiedTime) {
          shouldPull = true;
        } else {
          const procMs = Date.parse(procMeta.modifiedTime);
          const localProcMs = Date.parse(config.processingRemoteModifiedTime);
          if (!isNaN(procMs) && (isNaN(localProcMs) || procMs > localProcMs + 1000)) {
            shouldPull = true;
          }
        }
      }

      if (shouldPull) {
        const res = await this.pullFromDrive({ mergeMode: 'smart_merge' });
        return res.success;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Uploads a brand-new accumulating binary file into Google Drive's private `appDataFolder`.
   * Never overwrites previous archive versions.
   */
  private static async uploadAppDataBinaryFile(
    fileName: string,
    bytes: Uint8Array,
    mimeType: string,
    allowInteractive = false
  ): Promise<ScriptArchiveEntry> {
    const boundary = 'autobrow_archive_' + Date.now().toString(16);
    const metadata = JSON.stringify({
      name: fileName,
      parents: ['appDataFolder'],
      mimeType,
    });
    const headerPart =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`;
    const footerPart = `\r\n--${boundary}--`;
    const payloadBytes = new Uint8Array(bytes.byteLength);
    payloadBytes.set(bytes);
    const body = new Blob([headerPart, payloadBytes, footerPart], {
      type: `multipart/related; boundary=${boundary}`,
    });

    const response = await this.googleFetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime,modifiedTime,size',
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      },
      true,
      allowInteractive
    );

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Google Drive archive upload error (${response.status}): ${errText.slice(0, 150)}`);
    }

    return await response.json();
  }

  /**
   * Creates an accumulating ZIP archive of scripts in Google Drive `appDataFolder`
   * (runs on the 1st and 15th of each month even when scripts are unchanged).
   */
  public static async createScriptArchiveInDrive(options?: {
    slot?: string;
    forceManual?: boolean;
    interactive?: boolean;
  }): Promise<{
    success: boolean;
    skipped?: boolean;
    file?: ScriptArchiveEntry;
    scriptsCount?: number;
    error?: string;
  }> {
    try {
      const config = await this.getConfig();
      if (!config.signedIn) {
        return { success: false, skipped: true, error: 'Not signed in to a Google Account.' };
      }

      const allowInteractive = Boolean(options?.interactive);
      const forceManual = Boolean(options?.forceManual);
      const slot = options?.slot || this.getSemiMonthlyArchiveSlot();
      let fileName = this.getScriptArchiveFileName(slot);

      if (!forceManual) {
        if (config.lastScriptArchiveSlot === slot) {
          return { success: true, skipped: true };
        }
        const existingRemote = await this.findAppDataFileByName(fileName, allowInteractive);
        if (existingRemote) {
          await this.saveConfig({
            lastScriptArchiveSlot: slot,
            lastScriptArchiveFileName: existingRemote.name,
            lastScriptArchiveTimestamp: Date.parse(existingRemote.modifiedTime) || Date.now(),
          });
          return { success: true, skipped: true, file: existingRemote };
        }
      } else {
        const existingRemote = await this.findAppDataFileByName(fileName, allowInteractive);
        if (existingRemote) {
          const now = new Date();
          const pad = (n: number) => String(n).padStart(2, '0');
          const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
          fileName = `${this.SCRIPT_ARCHIVE_PREFIX}${stamp}.zip`;
        }
      }

      const [allScripts, settings] = await Promise.all([
        storage.getScripts(),
        storage.getSettings(),
      ]);
      const scriptsToArchive = settings.enableStarterScripts
        ? allScripts
        : allScripts.filter((s) => !isStarterTemplateScript(s));

      const zipBytes = buildScriptsZipBytes(scriptsToArchive, EXTENSION_VERSION);
      const uploaded = await this.uploadAppDataBinaryFile(
        fileName,
        zipBytes,
        'application/zip',
        allowInteractive
      );

      await this.saveConfig({
        ...(forceManual ? {} : { lastScriptArchiveSlot: slot }),
        lastScriptArchiveTimestamp: Date.now(),
        lastScriptArchiveFileName: uploaded.name || fileName,
      });

      return {
        success: true,
        skipped: false,
        file: uploaded,
        scriptsCount: scriptsToArchive.length,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Failed to create script archive in Google Drive',
      };
    }
  }

  /**
   * Silent background check that guarantees a script archive ZIP exists for the current
   * semi-monthly slot (1st or 15th of the month) without prompting the user.
   */
  public static async ensureScheduledScriptArchive(
    now: Date = new Date()
  ): Promise<{ archived: boolean; skipped?: boolean; fileName?: string }> {
    try {
      const config = await this.getConfig();
      if (!config.signedIn || config.autoScriptArchive === false) {
        return { archived: false, skipped: true };
      }
      const slot = this.getSemiMonthlyArchiveSlot(now);
      if (config.lastScriptArchiveSlot === slot) {
        return { archived: false, skipped: true };
      }
      const res = await this.createScriptArchiveInDrive({
        slot,
        forceManual: false,
        interactive: false,
      });
      if (res.success && !res.skipped) {
        return { archived: true, fileName: res.file?.name };
      }
      return { archived: false, skipped: Boolean(res.skipped) };
    } catch {
      return { archived: false, skipped: true };
    }
  }

  /**
   * Lists accumulated semi-monthly script archive ZIP files in Google Drive `appDataFolder`.
   */
  public static async listScriptArchives(allowInteractive = false): Promise<ScriptArchiveEntry[]> {
    const query = encodeURIComponent(`name contains '${this.SCRIPT_ARCHIVE_PREFIX}' and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${query}&orderBy=modifiedTime desc&pageSize=50&fields=files(id,name,createdTime,modifiedTime,size)`;
    const res = await this.googleFetch(url, {}, true, allowInteractive);
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Failed to list script archives (${res.status}): ${errText.slice(0, 140)}`);
    }
    const data = await res.json();
    return Array.isArray(data.files) ? data.files : [];
  }

  /**
   * Downloads raw ZIP bytes for a stored script archive.
   */
  public static async downloadScriptArchiveBytes(
    fileId: string,
    allowInteractive = false
  ): Promise<ArrayBuffer> {
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
    const res = await this.googleFetch(url, {}, true, allowInteractive);
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Failed to download script archive (${res.status}): ${errText.slice(0, 140)}`);
    }
    return await res.arrayBuffer();
  }

  /**
   * Deletes an accumulated script archive ZIP from Google Drive `appDataFolder`.
   */
  public static async deleteScriptArchive(
    fileId: string,
    allowInteractive = false
  ): Promise<boolean> {
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
    const res = await this.googleFetch(url, { method: 'DELETE' }, true, allowInteractive);
    if (!res.ok && res.status !== 404) {
      const errText = await res.text();
      throw new Error(`Failed to delete script archive (${res.status}): ${errText.slice(0, 140)}`);
    }
    return true;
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
