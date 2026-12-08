import React, { useState, useEffect } from 'react';
import { VaultEngine, EncryptedSecretRecord } from '../../../utils/automation-modules/vault';
import { KeyRound, Plus, Trash2, Copy, Eye, EyeOff, Save, Check, ShieldCheck, Code } from 'lucide-react';

export const VaultManager: React.FC = () => {
  const [records, setRecords] = useState<EncryptedSecretRecord[]>([]);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, string>>({});
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [alertMsg, setAlertMsg] = useState<string | null>(null);

  useEffect(() => {
    loadVault();
  }, []);

  const loadVault = async () => {
    const list = await VaultEngine.getAllRecords();
    setRecords(list);
  };

  const handleAddSecret = async () => {
    if (!newKey.trim() || !newVal.trim()) return;

    await VaultEngine.setSecret(newKey.trim(), newVal.trim(), 'autobrow_default_key', newLabel.trim() || newKey.trim());
    setNewKey('');
    setNewVal('');
    setNewLabel('');
    await loadVault();

    setAlertMsg('Secret safely encrypted and stored in vault! 🔐');
    setTimeout(() => setAlertMsg(null), 2500);
  };

  const handleToggleReveal = async (key: string) => {
    if (revealedKeys[key]) {
      setRevealedKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } else {
      const decrypted = await VaultEngine.getSecret(key);
      if (decrypted !== null) {
        setRevealedKeys((prev) => ({ ...prev, [key]: decrypted }));
      }
    }
  };

  const handleCopy = (key: string) => {
    VaultEngine.getSecret(key).then((val) => {
      if (val) {
        navigator.clipboard.writeText(val);
        setAlertMsg(`Secret "${key}" copied to clipboard!`);
        setTimeout(() => setAlertMsg(null), 2000);
      }
    });
  };

  const handleDelete = async (key: string) => {
    if (confirm(`Delete secret "${key}" from vault?`)) {
      await VaultEngine.deleteSecret(key);
      await loadVault();
    }
  };

  return (
    <div className="flex flex-col h-full bg-transparent text-slate-900 dark:text-slate-100 min-w-0 max-w-5xl mx-auto">
      {/* Header */}
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Encrypted Credential Vault</span>
          </h1>
          <p className="ui-view-subtitle">
            Store passwords, Bearer tokens, and API keys encrypted with AES-GCM 256-bit encryption.
          </p>
        </div>

        {alertMsg && (
          <span className="ui-badge-emerald py-1 px-2.5">
            <Check className="w-3.5 h-3.5" /> {alertMsg}
          </span>
        )}
      </div>

      {/* Add Secret Form */}
      <div className="p-4 my-4 ui-card space-y-3 flex-shrink-0">
        <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>Store New Secret</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            placeholder="Secret Key ID (e.g. workday_password)"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            className="ui-input font-mono"
          />

          <input
            type="text"
            placeholder="Friendly Label (optional)"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            className="ui-input"
          />

          <input
            type="password"
            placeholder="Secret Value (API key, password)"
            value={newVal}
            onChange={(e) => setNewVal(e.target.value)}
            className="ui-input font-mono"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleAddSecret}
            className="ui-btn-primary"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Encrypt &amp; Save Secret</span>
          </button>
        </div>
      </div>

      {/* Stored Secrets List */}
      <div className="flex-1 overflow-y-auto min-h-0 space-y-3 pb-4">
        <div className="ui-section-label">
          Vault Entries ({records.length})
        </div>

        {records.length === 0 ? (
          <div className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs border border-dashed border-slate-300 dark:border-slate-800 rounded-xl p-6 bg-white dark:bg-slate-900/40">
            No secrets stored in the vault yet. Add credentials above to protect them.
          </div>
        ) : (
          <div className="ui-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {records.map((rec) => (
              <div
                key={rec.key}
                className="px-4 py-3 flex items-center justify-between gap-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-850"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-300">{rec.key}</span>
                    {rec.label && rec.label !== rec.key && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">({rec.label})</span>
                    )}
                    <span className="ui-badge-emerald font-mono">
                      AES-GCM-256
                    </span>
                  </div>

                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1 truncate">
                    {revealedKeys[rec.key] ? (
                      <span className="text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-500/30 font-medium">
                        {revealedKeys[rec.key]}
                      </span>
                    ) : (
                      <span>••••••••••••••••••••••••••••••••</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleReveal(rec.key)}
                    title={revealedKeys[rec.key] ? 'Hide Secret' : 'Reveal Secret'}
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                  >
                    {revealedKeys[rec.key] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopy(rec.key)}
                    title="Copy Decrypted Secret to Clipboard"
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(rec.key)}
                    title="Delete Secret"
                    className="p-1.5 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Script Usage Guide Callout */}
        <div className="p-4 ui-card space-y-2 mt-4">
          <div className="ui-section-label !text-indigo-600 dark:!text-indigo-400 flex items-center gap-1.5">
            <Code className="w-3.5 h-3.5" />
            <span>How to Access Vault in Userscripts</span>
          </div>
          <pre className="p-3.5 bg-slate-950 rounded-lg font-mono text-xs text-emerald-300 overflow-x-auto border border-slate-800">
{`// Retrieve decrypted secret safely without exposing it in code:
const secretToken = await autobrow.vault.get('my_api_key');

// Use in authenticated request:
await GM_xmlhttpRequest({
  url: 'https://api.example.com/v1/jobs',
  headers: { 'Authorization': \`Bearer \${secretToken}\` },
  onload: (res) => console.log(res.responseText)
});`}
          </pre>
        </div>
      </div>
    </div>
  );
};
