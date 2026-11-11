import React, { useState, useEffect } from 'react';
import { storage, ExtensionSettings } from '../../../utils/storage';
import { Settings, Shield, Download, Upload, Check, AlertCircle } from 'lucide-react';

export const SettingsView: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [savedAlert, setSavedAlert] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  useEffect(() => {
    storage.getSettings().then(setSettings);
  }, []);

  if (!settings) return null;

  const handleToggleBadge = async () => {
    const updated = await storage.saveSettings({ showBadgeCount: !settings.showBadgeCount });
    setSettings(updated);
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2000);
  };

  const handleExportAll = async () => {
    const allScripts = await storage.getScripts();
    const profiles = await storage.getCVProfiles();
    const currentSettings = await storage.getSettings();

    const backup = {
      version: '1.0.0',
      timestamp: Date.now(),
      scripts: allScripts,
      cvProfiles: profiles,
      settings: currentSettings,
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autobrow-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target?.result as string;
        const data = JSON.parse(text);

        if (Array.isArray(data.scripts)) {
          for (const s of data.scripts) {
            await storage.saveScript(s);
          }
        }
        if (Array.isArray(data.cvProfiles)) {
          for (const p of data.cvProfiles) {
            await storage.saveCVProfile(p);
          }
        }
        setImportStatus('Backup restored successfully! Refreshing...');
        setTimeout(() => window.location.reload(), 1500);
      } catch (err: any) {
        setImportStatus(`Import failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100 space-y-6">
      <div className="pb-4 border-b border-slate-800">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Settings className="w-5 h-5 text-indigo-400" />
          Settings & Diagnostics
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Configure extension behaviors, manage full data backups, and review browser permissions.
        </p>
      </div>

      {savedAlert && (
        <div className="p-3 bg-emerald-950/60 border border-emerald-800/40 text-emerald-300 text-xs rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4" /> Settings updated.
        </div>
      )}

      {importStatus && (
        <div className="p-3 bg-indigo-950/60 border border-indigo-800/40 text-indigo-300 text-xs rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4" /> {importStatus}
        </div>
      )}

      {/* General Settings */}
      <div className="space-y-4">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Interface</h3>
        <div className="p-4 bg-slate-850 rounded-xl border border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-white">Show Active Scripts Badge</div>
            <div className="text-xs text-slate-400 mt-0.5">
              Displays the number of active matching scripts directly on the extension icon in your browser toolbar.
            </div>
          </div>
          <button
            onClick={handleToggleBadge}
            className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
              settings.showBadgeCount ? 'bg-indigo-600' : 'bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                settings.showBadgeCount ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Backup & Restore */}
      <div className="space-y-4">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Backup & Migration</h3>
        <div className="p-4 bg-slate-850 rounded-xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white">Export or Import Full Autobrow Data</div>
            <div className="text-xs text-slate-400 mt-0.5">
              Save all scripts, CV profiles, and settings to a JSON backup file or restore them to another machine or browser.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExportAll}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-medium transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Export All
            </button>
            <label className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium cursor-pointer border border-slate-700 transition-colors">
              <Upload className="w-3.5 h-3.5 text-slate-400" /> Restore Backup
              <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
            </label>
          </div>
        </div>
      </div>

      {/* Manifest V3 Notice */}
      <div className="p-4 bg-slate-950 rounded-xl border border-indigo-900/40 space-y-2">
        <div className="flex items-center gap-2 text-indigo-400 text-xs font-bold uppercase tracking-wider">
          <Shield className="w-4 h-4" /> Manifest V3 Compatibility
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Autobrow uses modern Manifest V3 architecture with full support for Chrome 120+ and Firefox.
          If running in Chrome Developer mode (<code className="text-indigo-300">chrome://extensions</code> &gt; toggle <strong>Developer mode</strong> on),
          Autobrow unlocks the native high-performance <code className="text-indigo-300">chrome.userScripts</code> execution world.
        </p>
      </div>
    </div>
  );
};
