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
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      {/* Header */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-indigo-400" />
            Encrypted Credential Vault
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Store sensitive passwords, Bearer tokens, and API keys encrypted with AES-GCM 256-bit encryption. Access them safely in scripts without hardcoding secrets.
          </p>
        </div>

        {alertMsg && (
          <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium bg-emerald-950/60 border border-emerald-800/40 px-3 py-1.5 rounded-lg animate-fadeIn">
            <Check className="w-3.5 h-3.5" /> {alertMsg}
          </span>
        )}
      </div>

      {/* Add Secret Form */}
      <div className="p-4 my-4 bg-slate-850 rounded-xl border border-slate-800 space-y-3">
        <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5 text-indigo-400" /> Store New Secret
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            placeholder="Secret Key ID (e.g. workday_password)"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
          />

          <input
            type="text"
            placeholder="Friendly Label (optional)"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
          />

          <input
            type="password"
            placeholder="Secret Value (API key, password)"
            value={newVal}
            onChange={(e) => setNewVal(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
          />
        </div>

        <div className="flex justify-end">
          <button
            onClick={handleAddSecret}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors shadow-indigo-600/20"
          >
            <ShieldCheck className="w-4 h-4" /> Encrypt & Save Secret
          </button>
        </div>
      </div>

      {/* Stored Secrets List */}
      <div className="flex-1 overflow-y-auto space-y-3 pb-4">
        <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
          Encrypted Vault Entries ({records.length})
        </div>

        {records.length === 0 ? (
          <div className="py-12 text-center text-slate-500 text-xs border border-dashed border-slate-800 rounded-xl p-6 bg-slate-950/20">
            No secrets stored in the vault yet. Add credentials above to protect them.
          </div>
        ) : (
          records.map((rec) => (
            <div
              key={rec.key}
              className="p-3 bg-slate-850/80 rounded-xl border border-slate-800 flex items-center justify-between gap-4 transition-colors hover:border-slate-700"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-indigo-300">{rec.key}</span>
                  {rec.label && rec.label !== rec.key && (
                    <span className="text-[11px] text-slate-400 font-medium">({rec.label})</span>
                  )}
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-950/80 border border-emerald-800/40 text-emerald-300">
                    AES-GCM-256
                  </span>
                </div>

                <div className="text-xs font-mono text-slate-400 mt-1 truncate">
                  {revealedKeys[rec.key] ? (
                    <span className="text-emerald-300 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                      {revealedKeys[rec.key]}
                    </span>
                  ) : (
                    <span>••••••••••••••••••••••••••••••••</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  onClick={() => handleToggleReveal(rec.key)}
                  title={revealedKeys[rec.key] ? 'Hide Secret' : 'Reveal Secret'}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
                >
                  {revealedKeys[rec.key] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>

                <button
                  onClick={() => handleCopy(rec.key)}
                  title="Copy Decrypted Secret to Clipboard"
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
                >
                  <Copy className="w-4 h-4" />
                </button>

                <button
                  onClick={() => handleDelete(rec.key)}
                  title="Delete Secret"
                  className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}

        {/* Script Usage Guide Callout */}
        <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-2 mt-4">
          <div className="text-xs font-bold text-indigo-400 flex items-center gap-1.5 uppercase tracking-wider">
            <Code className="w-4 h-4" /> How to Access Vault in Userscripts:
          </div>
          <pre className="p-3 bg-slate-900 rounded font-mono text-xs text-emerald-300 overflow-x-auto border border-slate-800">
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
