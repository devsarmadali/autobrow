import React, { useState, useEffect } from 'react';
import { storage, ExtensionSettings } from '../../../utils/storage';
import { WebhookDispatcher, WebhookLogEntry } from '../../../utils/automation-modules/webhook-dispatcher';
import {
  Settings,
  Shield,
  Download,
  Upload,
  Check,
  AlertCircle,
  Bell,
  Send,
  Key,
  Activity,
  RefreshCw,
  Lock,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';

export const SettingsView: React.FC = () => {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [savedAlert, setSavedAlert] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  // Webhook Tester State
  const [testWebhookUrl, setTestWebhookUrl] = useState('https://webhook.site/test-autobrow-endpoint');
  const [testSecret, setTestSecret] = useState('');
  const [isSendingWebhook, setIsSendingWebhook] = useState(false);
  const [webhookResult, setWebhookResult] = useState<{
    success: boolean;
    statusText: string;
    durationMs: number;
    signature?: string;
  } | null>(null);
  const [deliveryLogs, setDeliveryLogs] = useState<WebhookLogEntry[]>([]);

  useEffect(() => {
    storage.getSettings().then(setSettings);
    refreshWebhookLogs();
  }, []);

  function refreshWebhookLogs() {
    setDeliveryLogs(WebhookDispatcher.getDeliveryLogs());
  }

  async function handleSendTestWebhook() {
    if (!testWebhookUrl.trim()) return;
    setIsSendingWebhook(true);
    setWebhookResult(null);

    try {
      const config = {
        id: 'test_webhook',
        name: 'Settings Test Dispatcher',
        url: testWebhookUrl.trim(),
        secret: testSecret.trim() || undefined,
        enabled: true,
        events: ['manual_test' as const],
      };

      const payload = {
        event: 'manual_test' as const,
        timestamp: Date.now(),
        status: 'info' as const,
        source: 'Autobrow Settings Panel',
        data: {
          browser: typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown',
          testId: 'wh_test_' + Math.random().toString(36).slice(2, 8),
          timestampIso: new Date().toISOString(),
        },
      };

      const result = await WebhookDispatcher.dispatch(config, payload);
      setWebhookResult({
        success: result.success,
        statusText: result.success
          ? `HTTP ${result.statusCode || 200} OK`
          : result.error || `HTTP ${result.statusCode || 'Failed'}`,
        durationMs: result.durationMs,
        signature: result.signature,
      });
      refreshWebhookLogs();
    } catch (err: any) {
      setWebhookResult({
        success: false,
        statusText: err.message || 'Dispatch error',
        durationMs: 0,
      });
    } finally {
      setIsSendingWebhook(false);
    }
  }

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
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Interface & Appearance</h3>

        {/* Color Theme Selector */}
        <div className="p-4 bg-slate-850 rounded-xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white flex items-center gap-2">
              <Sun className="w-4 h-4 text-amber-500" />
              <span>Theme Appearance</span>
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              Choose between clean, crisp Light Mode or modern Soft Dark Mode.
            </div>
          </div>
          <div className="flex items-center gap-1.5 bg-slate-800 p-1 rounded-xl border border-slate-700/60">
            <button
              type="button"
              onClick={() => handleSetTheme('light')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                settings.theme === 'light'
                  ? 'bg-white text-amber-600 shadow-sm font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetTheme('dark')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                settings.theme === 'dark'
                  ? 'bg-slate-900 text-indigo-400 shadow-sm font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetTheme('system')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                settings.theme === 'system'
                  ? 'bg-indigo-600 text-white shadow-sm font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>System</span>
            </button>
          </div>
        </div>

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

      {/* Outbound Webhooks & Alerting */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-2">
            <Bell className="w-3.5 h-3.5 text-indigo-400" />
            Outbound Webhook Tester & Cryptographic Signer
          </h3>
          <button
            onClick={refreshWebhookLogs}
            className="text-[11px] text-slate-400 hover:text-indigo-300 flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" /> Refresh Logs
          </button>
        </div>

        <div className="p-4 bg-slate-850 rounded-xl border border-slate-800 space-y-4">
          <p className="text-xs text-slate-300">
            Configure external endpoints (Discord, Slack, local API) to receive real-time notifications for automated batch pipelines and scheduled runs.
            Each outbound request is signed with a 256-bit HMAC key in the <code className="text-indigo-300">X-Autobrow-Signature</code> header.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Webhook Target URL</label>
              <input
                type="url"
                value={testWebhookUrl}
                onChange={(e) => setTestWebhookUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/... or https://webhook.site/..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1 flex items-center gap-1">
                <Lock className="w-3 h-3 text-amber-400" />
                HMAC-SHA256 Signing Secret (Optional)
              </label>
              <input
                type="password"
                value={testSecret}
                onChange={(e) => setTestSecret(e.target.value)}
                placeholder="Enter secret key to cryptographically sign payload"
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              onClick={handleSendTestWebhook}
              disabled={isSendingWebhook || !testWebhookUrl.trim()}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-2 shadow-sm transition-colors"
            >
              {isSendingWebhook ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{isSendingWebhook ? 'Dispatching...' : 'Send Signed Test Ping'}</span>
            </button>

            {webhookResult && (
              <div
                className={`text-xs px-3 py-1.5 rounded-lg flex items-center gap-2 font-mono ${
                  webhookResult.success
                    ? 'bg-emerald-950 border border-emerald-800 text-emerald-300'
                    : 'bg-rose-950 border border-rose-800 text-rose-300'
                }`}
              >
                {webhookResult.success ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5" />
                )}
                <span>
                  {webhookResult.statusText} ({webhookResult.durationMs}ms)
                </span>
                {webhookResult.signature && (
                  <span className="text-[10px] text-emerald-400/80">
                    • Sig: {webhookResult.signature.slice(0, 12)}...
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Delivery Audit History */}
          {deliveryLogs.length > 0 && (
            <div className="mt-3 pt-3 border-t border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold text-slate-400">Recent Webhook Deliveries</div>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1 font-mono text-[10px]">
                {deliveryLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="p-2 bg-slate-900 border border-slate-800 rounded flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2 truncate max-w-[80%]">
                      <span
                        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                          log.success ? 'bg-emerald-400' : 'bg-rose-500'
                        }`}
                      />
                      <span className="text-slate-300 font-semibold">{log.event}</span>
                      <span className="text-slate-500 truncate">{log.url}</span>
                    </div>
                    <span className="text-slate-400 flex-shrink-0">
                      {log.durationMs}ms • {log.statusCode ? `HTTP ${log.statusCode}` : 'Failed'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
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
