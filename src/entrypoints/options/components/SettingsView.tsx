import React, { useState, useEffect } from 'react';
import { storage, ExtensionSettings, EXCEL_DEFAULT_MAX_ROWS } from '../../../utils/storage';
import { queryTabs, sendRuntimeMessage } from '../../../utils/webext';
import { EXCEL_BATCH_MATCH_PATTERNS, normalizeExcelUrlPatterns } from '../../../utils/matcher';
import { getStoredExcelTasks, setStoredExcelTasks } from '../../../utils/excel-task-storage';
import {
  GoogleDriveSyncEngine,
  GoogleSyncConfig,
  ScriptArchiveEntry,
} from '../../../utils/automation-modules/google-drive-sync';
import { mergeImportedScripts, parseImportedScriptFiles } from '../../../utils/script-archive';
import {
  EXTENSION_VERSION,
  MAX_VERSION_HISTORY_ENTRIES,
  getExtensionVersion,
  VERSION_HISTORY,
} from '../../../utils/version';
import {
  Settings,
  Shield,
  Download,
  Upload,
  Check,
  AlertCircle,
  Key,
  Activity,
  RefreshCw,
  Lock,
  Sun,
  Moon,
  Monitor,
  Cloud,
  ExternalLink,
  Globe,
  History,
  Sparkles,
  Plus,
  Copy,
  LogOut,
  FileArchive,
  Trash2,
  RotateCcw,
} from 'lucide-react';

interface SettingsViewProps {
  onSettingsChanged?: (updated: ExtensionSettings) => void;
}

const SITE_URL_PRESETS: Array<{ label: string; pattern: string }> = [
  { label: 'ChatGPT Project', pattern: EXCEL_BATCH_MATCH_PATTERNS[0] },
  { label: 'All ChatGPT', pattern: 'https://chatgpt.com/*' },
  { label: 'Claude', pattern: 'https://claude.ai/*' },
  { label: 'Gemini', pattern: 'https://gemini.google.com/*' },
  { label: 'Grok', pattern: 'https://grok.com/*' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({ onSettingsChanged }) => {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [excelUrlText, setExcelUrlText] = useState(EXCEL_BATCH_MATCH_PATTERNS.join('\n'));
  const [savedAlert, setSavedAlert] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const extensionVersion = getExtensionVersion();

  // Google Account Drive AppData Sync State
  const [googleConfig, setGoogleConfig] = useState<GoogleSyncConfig | null>(null);
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleAutoSync, setGoogleAutoSync] = useState(true);
  const [googleSyncProcessingFiles, setGoogleSyncProcessingFiles] = useState(true);
  const [googleAutoScriptArchive, setGoogleAutoScriptArchive] = useState(true);
  const [scriptArchives, setScriptArchives] = useState<ScriptArchiveEntry[]>([]);
  const [archivesLoaded, setArchivesLoaded] = useState(false);
  const [isLoadingArchives, setIsLoadingArchives] = useState(false);
  const [isCreatingArchive, setIsCreatingArchive] = useState(false);
  const [archiveActionId, setArchiveActionId] = useState<string | null>(null);
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const [isGooglePushing, setIsGooglePushing] = useState(false);
  const [isGooglePulling, setIsGooglePulling] = useState(false);
  const [copiedRedirectUri, setCopiedRedirectUri] = useState(false);
  const [googleStatus, setGoogleStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const redirectUri = GoogleDriveSyncEngine.getRedirectUri();
  const hasBundledGoogleClient = GoogleDriveSyncEngine.hasBundledClientId();

  useEffect(() => {
    storage.getSettings().then((s) => {
      setSettings(s);
      setExcelUrlText((s?.excelBatchUrlPatterns ?? EXCEL_BATCH_MATCH_PATTERNS).join('\n'));
    });
    GoogleDriveSyncEngine.getConfig().then((gCfg) => {
      setGoogleConfig(gCfg);
      setGoogleClientId(gCfg.clientId || '');
      setGoogleAutoSync(gCfg.autoSync ?? true);
      setGoogleSyncProcessingFiles(gCfg.syncProcessingFiles !== false);
      setGoogleAutoScriptArchive(gCfg.autoScriptArchive !== false);
      if (gCfg.lastSyncStatus) {
        const lower = gCfg.lastSyncStatus.toLowerCase();
        setGoogleStatus({
          type: lower.includes('fail') || lower.includes('error') ? 'error' : 'success',
          message: gCfg.lastSyncStatus,
        });
      }
    });
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['autobrow_settings_section'], (res) => {
        const sectionId = res?.autobrow_settings_section;
        if (sectionId) {
          chrome.storage.local.remove(['autobrow_settings_section']);
          setTimeout(() => {
            document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 120);
        }
      });
    }
  }, []);

  if (!settings) return null;

  const handleSetTheme = async (newTheme: 'light' | 'dark' | 'system') => {
    const updated = await storage.saveSettings({ theme: newTheme });
    setSettings(updated);
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);

    const isDark =
      newTheme === 'dark' ||
      (newTheme === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

    if (isDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.setAttribute('data-theme', 'light');
    }
  };

  const handleToggleBadge = async () => {
    const updated = await storage.saveSettings({ showBadgeCount: !settings.showBadgeCount });
    setSettings(updated);
    onSettingsChanged?.(updated);
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);
  };

  const handleToggleExcelAutoMount = async () => {
    const next = !settings.excelBatchAutoMount;
    const updated = await storage.saveSettings({ excelBatchAutoMount: next });
    setSettings(updated);
    onSettingsChanged?.(updated);
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);
  };

  const handleToggleHiptAutoMount = async () => {
    const next = !settings.hiptHudAutoMount;
    const updated = await storage.saveSettings({ hiptHudAutoMount: next });
    setSettings(updated);
    onSettingsChanged?.(updated);
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);
  };

  const handleToggleStarterScripts = async () => {
    const next = !settings.enableStarterScripts;
    const updated = await storage.saveSettings({ enableStarterScripts: next });
    setSettings(updated);
    onSettingsChanged?.(updated);
    sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);
  };

  const handleAppendPresetPattern = (pattern: string) => {
    const lines = excelUrlText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.includes(pattern)) {
      setExcelUrlText([...lines, pattern].join('\n'));
    }
  };

  const handleAddOpenWebTabUrl = async () => {
    const tabs = await queryTabs({});
    const webTab = tabs
      .filter((t) => t.url && (t.url.startsWith('http://') || t.url.startsWith('https://')))
      .sort((a: any, b: any) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    if (!webTab?.url) return;
    try {
      const parsed = new URL(webTab.url);
      handleAppendPresetPattern(`${parsed.origin}/*`);
    } catch {}
  };

  const handleSaveExcelUrlPatterns = async () => {
    const rawLines = excelUrlText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const patterns = rawLines.length > 0 ? normalizeExcelUrlPatterns(rawLines) : [];
    const updated = await storage.saveSettings({ excelBatchUrlPatterns: patterns });
    setSettings(updated);
    onSettingsChanged?.(updated);
    setExcelUrlText((updated.excelBatchUrlPatterns ?? patterns).join('\n'));
    sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);
  };

  const handleResetExcelUrlPatterns = async () => {
    const defaults = [...EXCEL_BATCH_MATCH_PATTERNS];
    const updated = await storage.saveSettings({
      excelBatchUrlPatterns: defaults,
      excelBatchAutoMount: false,
    });
    setSettings(updated);
    onSettingsChanged?.(updated);
    setExcelUrlText(defaults.join('\n'));
    sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);
  };

  const handleExportAll = async (encrypt: boolean = false) => {
    try {
      const allScripts = await storage.getScripts();
      const profiles = await storage.getCVProfiles();
      const currentSettings = await storage.getSettings();
      const batchTasks = await getStoredExcelTasks();
      const schedules = await storage.get('autobrow_schedules', []);
      const vault = await storage.get('autobrow_encrypted_vault', []);
      const workflows = await storage.get('autobrow_workflows', []);
      const datasets = await storage.get('autobrow_datasets', []);
      const blockedElements = await storage.getElementBlockRules();
      const deletedBlockedElementIds = await storage.getDeletedElementBlockIds();

      const backupData = {
        app: 'Autobrow',
        version: EXTENSION_VERSION,
        timestamp: Date.now(),
        exportDate: new Date().toISOString(),
        scripts: allScripts,
        cvProfiles: profiles,
        settings: currentSettings,
        batchTasks,
        schedules,
        vault,
        workflows,
        macros: workflows,
        datasets,
        blockedElements,
        deletedBlockedElementIds,
      };

      if (encrypt) {
        const passphrase = window.prompt('Enter a master passphrase to encrypt your backup (AES-GCM):');
        if (!passphrase) return;

        const enc = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
          'raw',
          enc.encode(passphrase),
          { name: 'PBKDF2' },
          false,
          ['deriveKey']
        );
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const derivedKey = await crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
          keyMaterial,
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt']
        );
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv },
          derivedKey,
          enc.encode(JSON.stringify(backupData))
        );

        const encryptedPayload = {
          app: 'Autobrow',
          encrypted: true,
          salt: btoa(String.fromCharCode(...salt)),
          iv: btoa(String.fromCharCode(...iv)),
          ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
          timestamp: Date.now(),
        };

        const blob = new Blob([JSON.stringify(encryptedPayload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `autobrow-encrypted-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        setImportStatus('Encrypted backup exported successfully!');
        setTimeout(() => setImportStatus(null), 3000);
        return;
      }

      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `autobrow-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setImportStatus('Complete backup exported successfully!');
      setTimeout(() => setImportStatus(null), 3000);
    } catch (err: any) {
      setImportStatus(`Export failed: ${err.message}`);
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target?.result as string;
        let data = JSON.parse(text);

        if (data.encrypted) {
          const passphrase = window.prompt('This backup is encrypted with AES-GCM. Please enter the master passphrase:');
          if (!passphrase) {
            setImportStatus('Import cancelled: No passphrase entered.');
            return;
          }

          const salt = Uint8Array.from(atob(data.salt), (c) => c.charCodeAt(0));
          const iv = Uint8Array.from(atob(data.iv), (c) => c.charCodeAt(0));
          const cipherBytes = Uint8Array.from(atob(data.ciphertext), (c) => c.charCodeAt(0));

          const enc = new TextEncoder();
          const keyMaterial = await crypto.subtle.importKey(
            'raw',
            enc.encode(passphrase),
            { name: 'PBKDF2' },
            false,
            ['deriveKey']
          );
          const derivedKey = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
            keyMaterial,
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt']
          );

          try {
            const decryptedBuffer = await crypto.subtle.decrypt(
              { name: 'AES-GCM', iv },
              derivedKey,
              cipherBytes
            );
            const decryptedJson = new TextDecoder().decode(decryptedBuffer);
            data = JSON.parse(decryptedJson);
          } catch {
            setImportStatus('Decryption failed: Incorrect master passphrase.');
            return;
          }
        }

        // Restore user scripts & CV profiles in bulk without redundant cloud-sync bursts
        if (Array.isArray(data.scripts)) {
          await storage.saveScriptsBulk(data.scripts, { syncCloud: false });
        }
        if (Array.isArray(data.cvProfiles)) {
          await storage.saveCVProfilesBulk(data.cvProfiles, { syncCloud: false });
        }
        // Restore Batch Tasks
        if (data.batchTasks && typeof data.batchTasks === 'object') {
          await setStoredExcelTasks(data.batchTasks);
        }
        // Restore Settings
        if (data.settings && typeof data.settings === 'object') {
          await storage.saveSettings(data.settings);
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
        if (data.deletedBlockedElementIds && typeof data.deletedBlockedElementIds === 'object') {
          await storage.setDeletedElementBlockIds(data.deletedBlockedElementIds);
        }
        if (Array.isArray(data.blockedElements)) {
          await storage.saveElementBlockRulesBulk(data.blockedElements, { syncCloud: false });
        }

        setImportStatus('Complete backup restored successfully! Reloading...');
        setTimeout(() => window.location.reload(), 1500);
      } catch (err: any) {
        setImportStatus(`Import failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedRedirectUri(true);
      setTimeout(() => setCopiedRedirectUri(false), 2000);
    } catch {}
  };

  const handleGoogleSignIn = async () => {
    setIsGoogleSigningIn(true);
    setGoogleStatus(null);
    try {
      const res = await GoogleDriveSyncEngine.signInAndSync({
        clientId: hasBundledGoogleClient ? '' : googleClientId.trim(),
      });
      const updatedCfg = await GoogleDriveSyncEngine.getConfig();
      const updatedSettings = await storage.getSettings();
      setGoogleConfig(updatedCfg);
      setGoogleAutoSync(updatedCfg.autoSync);
      setSettings(updatedSettings);
      setExcelUrlText((updatedSettings.excelBatchUrlPatterns ?? EXCEL_BATCH_MATCH_PATTERNS).join('\n'));
      onSettingsChanged?.(updatedSettings);
      sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });

      if (res.success) {
        setGoogleStatus({
          type: 'success',
          message: res.summary || `Signed in as ${res.user?.email} and synchronized!`,
        });
      } else {
        setGoogleStatus({
          type: 'error',
          message: res.error || 'Google Sign-In failed.',
        });
      }
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Google Sign-In error' });
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleGooglePush = async () => {
    setIsGooglePushing(true);
    setGoogleStatus(null);
    try {
      const res = await GoogleDriveSyncEngine.pushToDrive({ interactive: true });
      const updatedCfg = await GoogleDriveSyncEngine.getConfig();
      setGoogleConfig(updatedCfg);
      if (res.success) {
        setGoogleStatus({
          type: 'success',
          message: updatedCfg.lastSyncStatus || 'All data synced to your Google Account!',
        });
      } else {
        setGoogleStatus({ type: 'error', message: res.error || 'Failed to sync to Google Drive' });
      }
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Sync error' });
    } finally {
      setIsGooglePushing(false);
    }
  };

  const handleGooglePull = async () => {
    setIsGooglePulling(true);
    setGoogleStatus(null);
    try {
      const res = await GoogleDriveSyncEngine.pullFromDrive({ mergeMode: 'smart_merge', interactive: true });
      const updatedCfg = await GoogleDriveSyncEngine.getConfig();
      const updatedSettings = await storage.getSettings();
      setGoogleConfig(updatedCfg);
      setSettings(updatedSettings);
      setExcelUrlText((updatedSettings.excelBatchUrlPatterns ?? EXCEL_BATCH_MATCH_PATTERNS).join('\n'));
      onSettingsChanged?.(updatedSettings);

      if (res.success) {
        setGoogleStatus({
          type: 'success',
          message: `Synced ${res.restored?.scriptsCount ?? 0} scripts & ${res.restored?.tasksCount ?? 0} batch tasks from your Google Account!`,
        });
      } else {
        setGoogleStatus({ type: 'error', message: res.error || 'Failed to pull from Google Account' });
      }
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Pull error' });
    } finally {
      setIsGooglePulling(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await GoogleDriveSyncEngine.signOut();
    const updatedCfg = await GoogleDriveSyncEngine.getConfig();
    setGoogleConfig(updatedCfg);
    setGoogleStatus({
      type: 'success',
      message: 'Signed out of Google Account on this browser. Local scripts and data were kept.',
    });
    if (settings) onSettingsChanged?.(settings);
  };

  const handleToggleGoogleAutoSync = async (enabled: boolean) => {
    setGoogleAutoSync(enabled);
    const updated = await GoogleDriveSyncEngine.saveConfig({ autoSync: enabled });
    setGoogleConfig(updated);
  };

  const handleToggleGoogleProcessingSync = async (enabled: boolean) => {
    setGoogleSyncProcessingFiles(enabled);
    const updated = await GoogleDriveSyncEngine.saveConfig({ syncProcessingFiles: enabled });
    setGoogleConfig(updated);
  };

  const handleToggleGoogleAutoScriptArchive = async (enabled: boolean) => {
    setGoogleAutoScriptArchive(enabled);
    const updated = await GoogleDriveSyncEngine.saveConfig({ autoScriptArchive: enabled });
    setGoogleConfig(updated);
  };

  const handleLoadScriptArchives = async () => {
    setIsLoadingArchives(true);
    try {
      const list = await GoogleDriveSyncEngine.listScriptArchives(true);
      setScriptArchives(list);
      setArchivesLoaded(true);
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Failed to load script archives.' });
    } finally {
      setIsLoadingArchives(false);
    }
  };

  const handleCreateScriptArchiveNow = async () => {
    setIsCreatingArchive(true);
    setGoogleStatus(null);
    try {
      const res = await GoogleDriveSyncEngine.createScriptArchiveInDrive({
        forceManual: true,
        interactive: true,
      });
      const updatedCfg = await GoogleDriveSyncEngine.getConfig();
      setGoogleConfig(updatedCfg);
      if (res.success && res.file) {
        setGoogleStatus({
          type: 'success',
          message: `Archived ${res.scriptsCount ?? 0} script(s) to ${res.file.name} in Google Drive.`,
        });
        const list = await GoogleDriveSyncEngine.listScriptArchives(true);
        setScriptArchives(list);
        setArchivesLoaded(true);
      } else {
        setGoogleStatus({ type: 'error', message: res.error || 'Archive creation failed.' });
      }
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Archive creation failed.' });
    } finally {
      setIsCreatingArchive(false);
    }
  };

  const handleDownloadScriptArchive = async (entry: ScriptArchiveEntry) => {
    setArchiveActionId(entry.id);
    try {
      const buf = await GoogleDriveSyncEngine.downloadScriptArchiveBytes(entry.id, true);
      const blob = new Blob([buf], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = entry.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Failed to download archive.' });
    } finally {
      setArchiveActionId(null);
    }
  };

  const handleRestoreScriptArchive = async (entry: ScriptArchiveEntry) => {
    if (!confirm(`Restore scripts from "${entry.name}"? Matching scripts will be updated while keeping your enabled/disabled toggles where newer.`)) {
      return;
    }
    setArchiveActionId(entry.id);
    setGoogleStatus(null);
    try {
      const buf = await GoogleDriveSyncEngine.downloadScriptArchiveBytes(entry.id, true);
      const parsed = await parseImportedScriptFiles([{ name: entry.name, arrayBuffer: buf }]);
      if (parsed.scripts.length === 0) {
        setGoogleStatus({ type: 'error', message: parsed.errors[0] || 'No scripts found inside this ZIP archive.' });
        return;
      }
      const existing = await storage.getScripts();
      const merged = mergeImportedScripts(existing, parsed.scripts);
      await storage.saveScriptsBulk(merged.mergedToSave, { syncCloud: false });
      sendRuntimeMessage({ type: 'SYNC_USER_SCRIPTS' });
      if (settings) onSettingsChanged?.(settings);
      setGoogleStatus({
        type: 'success',
        message: `Restored ${merged.addedCount} added, ${merged.updatedCount} updated script(s) from ${entry.name}.`,
      });
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Failed to restore archive.' });
    } finally {
      setArchiveActionId(null);
    }
  };

  const handleDeleteScriptArchive = async (entry: ScriptArchiveEntry) => {
    if (!confirm(`Delete archive "${entry.name}" from Google Drive?`)) return;
    setArchiveActionId(entry.id);
    try {
      await GoogleDriveSyncEngine.deleteScriptArchive(entry.id, true);
      setScriptArchives((prev) => prev.filter((item) => item.id !== entry.id));
    } catch (err: any) {
      setGoogleStatus({ type: 'error', message: err?.message || 'Failed to delete archive.' });
    } finally {
      setArchiveActionId(null);
    }
  };

  return (
    <div className="flex flex-col min-h-full bg-transparent text-slate-900 dark:text-slate-100 space-y-6 pb-20 min-w-0 max-w-5xl mx-auto">
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <Settings className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Settings &amp; Backups</span>
          </h1>
          <p className="ui-view-subtitle">
            Configure appearance, URL matching rules, cloud synchronization, and encrypted backups.
          </p>
        </div>
      </div>

      {savedAlert && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200 text-xs rounded-xl flex items-center gap-2 font-medium">
          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Settings updated.</span>
        </div>
      )}

      {importStatus && (
        <div className="p-3 bg-indigo-50 border border-indigo-200 text-indigo-800 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-200 text-xs rounded-xl flex items-center gap-2 font-medium">
          <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <span>{importStatus}</span>
        </div>
      )}

      {/* General Settings */}
      <div className="space-y-3">
        <h2 className="ui-section-label">Interface &amp; Appearance</h2>

        {/* Color Theme Selector */}
        <div className="p-4 ui-card flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sun className="w-4 h-4 text-amber-500" />
              <span>Theme Appearance</span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Choose between crisp Light Mode, high-contrast Dark Mode, or System preference.
            </div>
          </div>
          <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => handleSetTheme('light')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                settings.theme === 'light'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              <span>Light</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetTheme('dark')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                settings.theme === 'dark'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-indigo-400" />
              <span>Dark</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetTheme('system')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                settings.theme === 'system'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300" />
              <span>System</span>
            </button>
          </div>
        </div>

        <div className="p-4 ui-card flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Show Active Scripts Badge</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Displays the count of active matching scripts on the extension toolbar icon.
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleBadge}
            className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out ${
              settings.showBadgeCount
                ? 'bg-indigo-600 dark:bg-indigo-500'
                : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-150 ease-in-out ${
                settings.showBadgeCount ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Excel Batch Generator Websites & Auto-Load Behavior */}
      <div id="excel-hud-settings" className="space-y-3 scroll-mt-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="ui-section-label flex items-center gap-2">
            <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Excel Batch HUD Websites &amp; Loading Behavior</span>
          </h2>
          <span className="ui-badge-indigo font-mono">
            Up to {settings.excelMaxRows || EXCEL_DEFAULT_MAX_ROWS} rows / batch
          </span>
        </div>

        <div className="p-4 ui-card space-y-4">
          {/* Manual vs Auto-Load Toggle */}
          <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Auto-Open Excel HUD on Configured Websites
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                <strong>Off by default</strong> — opening ChatGPT or other sites will never load the HUD uninvited. Launch it anytime on demand from the toolbar popup or <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-300">Alt+Shift+H</code>. Turn this on only if you want it to appear automatically on the URLs below.
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleExcelAutoMount}
              aria-label="Toggle Excel Batch HUD auto-open"
              className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out mt-0.5 ${
                settings.excelBatchAutoMount
                  ? 'bg-indigo-600 dark:bg-indigo-500'
                  : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-150 ease-in-out ${
                  settings.excelBatchAutoMount ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* HIPT Property HUD Auto-Load Toggle */}
          <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Auto-Open HIPT Property HUD on Punjab Highway
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                <strong>Off by default</strong> — matches Excel HUD behavior so Punjab Highway pages never open or fill uninvited. Launch anytime from the toolbar popup; active Autonomous Bulk runs stay attached across URL transitions until you stop or close the browser.
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleHiptAutoMount}
              aria-label="Toggle HIPT Property HUD auto-open"
              className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out mt-0.5 ${
                settings.hiptHudAutoMount
                  ? 'bg-emerald-600 dark:bg-emerald-500'
                  : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-150 ease-in-out ${
                  settings.hiptHudAutoMount ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Configurable Websites / URLs */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Configured Target Websites &amp; URL Rules
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Scope where <code className="text-indigo-600 dark:text-indigo-300">Alt+Shift+H</code> and optional auto-loading apply (one domain or URL pattern per line).
                </div>
              </div>
              <button
                type="button"
                onClick={handleAddOpenWebTabUrl}
                className="ui-btn-secondary !py-1 !px-2.5"
                title="Add your most recently active open website tab"
              >
                <Plus className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                <span>Add Recent Site</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">Quick add:</span>
              {SITE_URL_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleAppendPresetPattern(preset.pattern)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 dark:bg-slate-900 dark:hover:bg-indigo-500/15 dark:text-slate-300 dark:hover:text-indigo-300 dark:border-slate-800 transition-colors cursor-pointer"
                >
                  + {preset.label}
                </button>
              ))}
            </div>

            <textarea
              value={excelUrlText}
              onChange={(e) => setExcelUrlText(e.target.value)}
              rows={4}
              spellCheck={false}
              placeholder="https://chatgpt.com/*&#10;https://claude.ai/*"
              className="ui-input font-mono"
            />
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Supports domains (<code className="text-slate-700 dark:text-slate-300">claude.ai</code>), wildcards (<code className="text-slate-700 dark:text-slate-300">https://chatgpt.com/*</code>), or specific project URLs (<code className="text-slate-700 dark:text-slate-300">https://chatgpt.com/g/g-p-…*</code>).
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleSaveExcelUrlPatterns}
                className="ui-btn-primary"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Website Rules</span>
              </button>
              <button
                type="button"
                onClick={handleResetExcelUrlPatterns}
                className="ui-btn-secondary"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Starter & Automation Template Scripts Control */}
      <div className="space-y-3">
        <h2 className="ui-section-label flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>Starter &amp; Automation Template Scripts</span>
        </h2>
        <div className="p-4 ui-card flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Enable Built-in Starter &amp; Template Scripts
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              <strong>Disabled by default</strong> — built-in starter scripts stay completely inactive unless you enable this option or remix a template into your own custom script.
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleStarterScripts}
            aria-label="Toggle built-in starter scripts"
            className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out ${
              settings.enableStarterScripts
                ? 'bg-indigo-600 dark:bg-indigo-500'
                : 'bg-slate-300 dark:bg-slate-700 ring-1 ring-inset ring-slate-400/30 dark:ring-slate-600/60'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-150 ease-in-out ${
                settings.enableStarterScripts ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Google Account Sign-In & Private Drive AppData Cloud Sync */}
      <div id="google-cloud-sync" className="space-y-3 scroll-mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="ui-section-label flex items-center gap-2">
            <Cloud className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Google Account Sign-In &amp; Cross-PC Cloud Sync</span>
          </h2>
          <span className="ui-badge-indigo font-mono">
            Google Drive Private AppData · Zero Backend Cost
          </span>
        </div>

        <div className="p-4 ui-card space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Sign in with Google so all your scripts, settings, CV profiles, macros, schedules, encrypted vault, and Excel batch sessions are stored privately inside your own Google Account (<code className="text-indigo-600 dark:text-indigo-300">drive.appdata</code> — isolated from personal Drive files). Signing in on any PC or browser automatically syncs everything to that device.
          </p>

          {googleConfig?.signedIn && googleConfig.user ? (
            <div className="space-y-3">
              {/* Signed-In Account Banner */}
              <div className="p-3.5 ui-subcard flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {googleConfig.user.picture ? (
                    <img
                      src={googleConfig.user.picture}
                      alt={googleConfig.user.name}
                      className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 flex-shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-indigo-600 text-white text-sm font-semibold flex items-center justify-center flex-shrink-0">
                      {(googleConfig.user.name || googleConfig.user.email || 'G')[0].toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {googleConfig.user.name}
                      </span>
                      <span className="ui-badge-emerald !py-0">Connected</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                      {googleConfig.user.email}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={handleGooglePush}
                    disabled={isGooglePushing}
                    className="ui-btn-primary"
                    title="Upload latest local scripts, settings & tasks to your Google Account"
                  >
                    {isGooglePushing ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>Sync Now</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleGooglePull}
                    disabled={isGooglePulling}
                    className="ui-btn-secondary"
                    title="Pull & merge latest changes from your Google Account onto this PC"
                  >
                    {isGooglePulling ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>Pull from Cloud</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleGoogleSignOut}
                    className="ui-btn-secondary hover:!text-rose-600 dark:hover:!text-rose-400"
                    title="Sign out on this browser (local scripts stay intact)"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2 cursor-pointer font-medium select-none">
                    <input
                      type="checkbox"
                      checked={googleAutoSync}
                      onChange={(e) => handleToggleGoogleAutoSync(e.target.checked)}
                      className="accent-indigo-600 rounded h-4 w-4 cursor-pointer"
                    />
                    <span>Auto-sync edits &amp; pull updates from your other PCs automatically</span>
                  </label>

                  {googleConfig.lastSyncTimestamp && (
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Last synced: {new Date(googleConfig.lastSyncTimestamp).toLocaleString()}
                    </span>
                  )}
                </div>

                <label className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2 cursor-pointer font-medium select-none">
                  <input
                    type="checkbox"
                    checked={googleSyncProcessingFiles}
                    onChange={(e) => handleToggleGoogleProcessingSync(e.target.checked)}
                    className="accent-indigo-600 rounded h-4 w-4 cursor-pointer"
                  />
                  <span>
                    Sync processing files (Excel/CSV sheets, HIPT &amp; batch status ledgers, logs, resume state) in private Drive AppData
                  </span>
                </label>

                {/* Semi-Monthly Script Archive Backups (1st & 15th) */}
                <div className="mt-3 p-3 ui-subcard space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileArchive className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Semi-Monthly Script Archives (1st &amp; 15th)
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Next: {GoogleDriveSyncEngine.getNextScriptArchiveDate().toLocaleDateString()}
                    </span>
                  </div>

                  <label className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={googleAutoScriptArchive}
                      onChange={(e) => handleToggleGoogleAutoScriptArchive(e.target.checked)}
                      className="accent-indigo-600 rounded h-4 w-4 cursor-pointer"
                    />
                    <span>
                      Auto-save accumulating <code className="font-mono">.zip</code> script backups on the 1st &amp; 15th of every month (even if unchanged)
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                      {googleConfig.lastScriptArchiveFileName
                        ? `Last: ${googleConfig.lastScriptArchiveFileName}${
                            googleConfig.lastScriptArchiveTimestamp
                              ? ` · ${new Date(googleConfig.lastScriptArchiveTimestamp).toLocaleDateString()}`
                              : ''
                          }`
                        : 'No archive created yet'}
                    </span>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        type="button"
                        onClick={handleCreateScriptArchiveNow}
                        disabled={isCreatingArchive}
                        className="ui-btn-secondary !py-1 !px-2.5"
                      >
                        {isCreatingArchive ? (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        ) : (
                          <FileArchive className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        )}
                        <span>Archive Now</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleLoadScriptArchives}
                        disabled={isLoadingArchives}
                        className="ui-btn-secondary !py-1 !px-2.5"
                      >
                        {isLoadingArchives ? (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        ) : (
                          <History className="w-3 h-3" />
                        )}
                        <span>{archivesLoaded ? 'Refresh List' : 'Load Archives'}</span>
                      </button>
                    </div>
                  </div>

                  {archivesLoaded && (
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900">
                      {scriptArchives.length === 0 ? (
                        <div className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                          No archived script ZIPs in Google Drive yet.
                        </div>
                      ) : (
                        scriptArchives.map((entry) => {
                          const busy = archiveActionId === entry.id;
                          const sizeKb = entry.size ? `${Math.max(1, Math.round(Number(entry.size) / 1024))} KB` : '';
                          return (
                            <div
                              key={entry.id}
                              className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-medium text-slate-800 dark:text-slate-100 truncate">
                                  {entry.name}
                                </div>
                                <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  {new Date(entry.modifiedTime).toLocaleString()}{sizeKb ? ` · ${sizeKb}` : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 flex-shrink-0">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDownloadScriptArchive(entry)}
                                  title="Download ZIP"
                                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-40"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleRestoreScriptArchive(entry)}
                                  title="Restore scripts from archive"
                                  className="p-1 rounded hover:bg-indigo-50 dark:hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 cursor-pointer disabled:opacity-40"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDeleteScriptArchive(entry)}
                                  title="Delete archive from Google Drive"
                                  className="p-1 rounded hover:bg-rose-50 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 cursor-pointer disabled:opacity-40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {!hasBundledGoogleClient && (
                <>
                  {/* OAuth Client ID Input & 60-Second Setup Helper (shown only on unconfigured community builds) */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="ui-label !mb-0 flex items-center gap-1.5">
                        <Key className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        <span>Google OAuth 2.0 Client ID (Web Application)</span>
                      </label>
                      <a
                        href="https://console.cloud.google.com/apis/credentials"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 font-medium"
                      >
                        <span>Open Google Cloud Credentials</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                    <input
                      type="text"
                      value={googleClientId}
                      onChange={(e) => setGoogleClientId(e.target.value)}
                      onBlur={() => GoogleDriveSyncEngine.saveConfig({ clientId: googleClientId.trim() })}
                      placeholder="1234567890-abcdefg.apps.googleusercontent.com"
                      className="ui-input font-mono"
                    />
                  </div>

                  <details className="p-3 ui-subcard text-xs space-y-2" open={!googleClientId.trim()}>
                    <summary className="cursor-pointer font-medium text-slate-800 dark:text-slate-200 select-none">
                      One-time OAuth Client ID setup (takes ~60 seconds, works on Chrome, Edge, Brave &amp; Firefox)
                    </summary>
                    <ol className="list-decimal pl-4 space-y-1.5 pt-2 text-slate-600 dark:text-slate-300 leading-relaxed">
                      <li>
                        In <strong>Google Cloud Console</strong>, enable the <strong>Google Drive API</strong>, then go to <strong>Credentials → Create Credentials → OAuth client ID</strong> and choose <strong>Web application</strong>.
                      </li>
                      <li>
                        Under <strong>Authorized redirect URIs</strong>, paste this browser’s exact Redirect URI:
                        <div className="mt-1.5 flex items-center gap-2">
                          <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-indigo-600 dark:text-indigo-300 select-all break-all">
                            {redirectUri}
                          </code>
                          <button
                            type="button"
                            onClick={handleCopyRedirectUri}
                            className="ui-btn-secondary !py-1.5 !px-2.5 flex-shrink-0"
                          >
                            {copiedRedirectUri ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedRedirectUri ? 'Copied' : 'Copy URI'}</span>
                          </button>
                        </div>
                      </li>
                      <li>
                        Copy the generated <strong>Client ID</strong> (<code className="font-mono">….apps.googleusercontent.com</code>), paste it above, and click <strong>Sign in with Google</strong>.
                      </li>
                    </ol>
                  </details>
                </>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isGoogleSigningIn}
                  className="inline-flex items-center gap-2.5 px-4 py-2 rounded-lg bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-850 text-slate-800 dark:text-white border border-slate-300 dark:border-slate-700 shadow-xs text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isGoogleSigningIn ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                  ) : (
                    <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                  )}
                  <span>{isGoogleSigningIn ? 'Signing in & syncing…' : 'Sign in with Google'}</span>
                </button>
              </div>
            </div>
          )}

          {googleStatus && (
            <div
              className={`p-3 rounded-xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                googleStatus.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {googleStatus.type === 'success' ? (
                  <Check className="w-4 h-4 flex-shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                )}
                <span>{googleStatus.message}</span>
              </div>
              {googleStatus.type === 'error' &&
                /interaction_required|expired|login_required|consent_required|not signed in/i.test(
                  googleStatus.message
                ) && (
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isGoogleSigningIn}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors flex-shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {isGoogleSigningIn ? 'Reconnecting…' : 'Reconnect Google'}
                  </button>
                )}
            </div>
          )}
        </div>
      </div>

      {/* Backup & Restore */}
      <div className="space-y-3">
        <h2 className="ui-section-label">Backup &amp; Migration</h2>
        <div className="p-4 ui-card flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Export or Import Full Autobrow Data</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Save all scripts, macros, CV profiles, and settings to JSON or restore them to another browser.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportAll(false)}
              className="ui-btn-primary"
              title="Export unencrypted complete JSON backup"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportAll(true)}
              className="ui-btn-secondary"
              title="Export AES-GCM password-encrypted backup"
            >
              <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Export Encrypted</span>
            </button>
            <label className="ui-btn-secondary">
              <Upload className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Restore Backup</span>
              <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
            </label>
          </div>
        </div>
      </div>

      {/* Store-Safe Local Mode Notice (replaced GitHub Gist Sync & Outbound Webhooks) */}
      <div className="p-4 ui-card flex items-start gap-3">
        <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <strong className="text-slate-900 dark:text-slate-100">Store-Safe Local Network Policy:</strong> Arbitrary outbound webhook dispatchers, GitHub Gist uploads, remote <code className="text-indigo-600 dark:text-indigo-300">@require</code> downloads, and cross-origin <code className="text-indigo-600 dark:text-indigo-300">GM_xmlhttpRequest</code> proxying are disabled to guarantee Chrome Web Store &amp; Mozilla AMO compliance. Use <strong>Google Account Sync</strong> or local <strong>JSON Backup &amp; Restore</strong> above.
        </div>
      </div>

      {/* Version History & Release Notes */}
      <div id="version-history" className="space-y-3 scroll-mt-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="ui-section-label flex items-center gap-2">
            <History className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Version History &amp; Changelog</span>
          </h2>
          <span className="ui-badge-emerald font-mono">Current: v{extensionVersion}</span>
        </div>

        <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {VERSION_HISTORY.slice(0, MAX_VERSION_HISTORY_ENTRIES).map((release) => (
            <div key={release.version} className="p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                    v{release.version}
                  </span>
                  <span
                    className={
                      release.tag === 'Latest' ? 'ui-badge-indigo font-mono' : 'ui-badge-neutral font-mono'
                    }
                  >
                    {release.tag}
                  </span>
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    {release.title}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {release.date}
                </span>
              </div>
              <ul className="space-y-1 pl-4 list-disc text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {release.highlights.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* Manifest V3 Notice */}
      <div className="p-4 ui-subcard space-y-1.5">
        <div className="flex items-center gap-2 ui-section-label !text-indigo-600 dark:!text-indigo-400">
          <Shield className="w-3.5 h-3.5" />
          <span>Manifest V3 &amp; Firefox Compatibility</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Autobrow supports Chrome 120+ (MV3) and Firefox (MV2). Enabling <strong>Developer mode</strong> in <code className="text-indigo-600 dark:text-indigo-300">chrome://extensions</code> unlocks the native <code className="text-indigo-600 dark:text-indigo-300">chrome.userScripts</code> execution world.
        </p>
      </div>
    </div>
  );
};
