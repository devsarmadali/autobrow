import React, { useEffect, useState } from 'react';
import { storage } from '../../utils/storage';
import { doesScriptMatchUrl } from '../../utils/matcher';
import { UserScript } from '../../types/script';
import { Settings, Plus, Play, Sparkles, ExternalLink, Power, Check, AlertCircle } from 'lucide-react';

export default function PopupApp() {
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [currentHost, setCurrentHost] = useState<string>('');
  const [scripts, setScripts] = useState<UserScript[]>([]);
  const [matchingScripts, setMatchingScripts] = useState<UserScript[]>([]);
  const [extensionEnabled, setExtensionEnabled] = useState<boolean>(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    // Get current tab URL
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs[0];
        if (tab?.url) {
          setCurrentUrl(tab.url);
          try {
            const parsed = new URL(tab.url);
            setCurrentHost(parsed.hostname);
          } catch {
            setCurrentHost(tab.url);
          }
        }
      });
    }

    const allScripts = await storage.getScripts();
    setScripts(allScripts);

    const settings = await storage.getSettings();
    setExtensionEnabled(settings.showBadgeCount);
  }

  useEffect(() => {
    if (currentUrl && scripts.length > 0) {
      const matched = scripts.filter((s) => doesScriptMatchUrl(s, currentUrl));
      setMatchingScripts(matched);
    }
  }, [currentUrl, scripts]);

  async function handleToggleScript(script: UserScript) {
    const updated = !script.enabled;
    await storage.toggleScript(script.id, updated);
    setScripts((prev) =>
      prev.map((s) => (s.id === script.id ? { ...s, enabled: updated } : s))
    );
    flashMessage(`"${script.name}" ${updated ? 'enabled' : 'disabled'}`);
  }

  async function handleTriggerAutofill() {
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
        const tabId = tabs[0]?.id;
        if (!tabId) return;

        try {
          const profile = await storage.getCVProfiles().then((p) => p[0]);
          if (!profile) {
            flashMessage('No CV profile configured! Open Dashboard to add one.');
            return;
          }

          // Execute smart fill in the active tab
          chrome.scripting.executeScript({
            target: { tabId },
            func: (cvData: any) => {
              const p = cvData.personal;
              const fieldMap: Record<string, string> = {
                firstname: p.firstName,
                fname: p.firstName,
                first_name: p.firstName,
                lastname: p.lastName,
                lname: p.lastName,
                last_name: p.lastName,
                fullname: p.fullName,
                name: p.fullName,
                email: p.email,
                phone: p.phone,
                tel: p.phone,
                address: p.address,
                city: p.city,
                state: p.state,
                zip: p.postalCode,
                country: p.country,
                linkedin: p.linkedin,
                github: p.github,
                portfolio: p.portfolio,
                summary: p.summary,
              };

              if (cvData.customFields) {
                for (const [k, v] of Object.entries(cvData.customFields)) {
                  fieldMap[k.toLowerCase().replace(/[\s-_]+/g, '')] = v as string;
                }
              }

              const inputs = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
                'input:not([type="hidden"]):not([type="submit"]):not([disabled]), textarea:not([disabled])'
              ));

              let count = 0;
              for (const input of inputs) {
                const id = (input.id || '').toLowerCase();
                const name = (input.name || '').toLowerCase();
                const placeholder = (input.placeholder || '').toLowerCase();
                const tokens = [name, id, placeholder].filter(Boolean);

                for (const [key, value] of Object.entries(fieldMap)) {
                  if (!value) continue;
                  const match = tokens.some((t) => t.includes(key) || key.includes(t));
                  if (match && !input.value) {
                    input.value = value;
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                    count++;
                    break;
                  }
                }
              }
              return count;
            },
            args: [profile],
          }, (results) => {
            const count = results?.[0]?.result || 0;
            flashMessage(`Autofilled ${count} fields on this page!`);
          });
        } catch (err: any) {
          flashMessage(`Error: ${err.message || 'Cannot inject into this page'}`);
        }
      });
    }
  }

  function openDashboard(view?: string, matchDomain?: string) {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      if (matchDomain) {
        chrome.storage.local.set({ 'autobrow_new_script_match': `*://${matchDomain}/*` }, () => {
          chrome.runtime.openOptionsPage();
        });
      } else {
        chrome.runtime.openOptionsPage();
      }
    }
  }

  function flashMessage(msg: string) {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3000);
  }

  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-950 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white shadow-md shadow-indigo-600/30">
            A
          </div>
          <div>
            <div className="font-semibold text-sm tracking-tight text-white flex items-center gap-1.5">
              Autobrow
              <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded font-mono font-medium">v1.0</span>
            </div>
          </div>
        </div>

        <button
          onClick={() => openDashboard()}
          title="Open Dashboard & Script Editor"
          className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md transition-colors"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      {/* Target Site Banner */}
      <div className="px-4 py-2 bg-slate-850/80 border-b border-slate-800 flex items-center justify-between text-xs">
        <div className="truncate max-w-[240px] text-slate-300 font-mono" title={currentUrl}>
          {currentHost || 'Browser Page'}
        </div>
        <span className="text-[11px] font-medium text-indigo-400 bg-indigo-950/60 border border-indigo-800/40 px-2 py-0.5 rounded-full">
          {matchingScripts.filter((s) => s.enabled).length} active
        </span>
      </div>

      {/* Status Alert */}
      {statusMessage && (
        <div className="mx-3 mt-2 px-3 py-1.5 bg-indigo-950 border border-indigo-500/40 text-indigo-200 text-xs rounded-lg flex items-center gap-2 animate-fadeIn">
          <Check className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {/* Matched Scripts List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
        <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-1 pt-1">
          Scripts on this Page ({matchingScripts.length})
        </div>

        {matchingScripts.length === 0 ? (
          <div className="py-6 text-center text-slate-400 text-xs space-y-2 bg-slate-950/30 rounded-lg border border-dashed border-slate-800 p-4">
            <p>No scripts currently matched to this URL.</p>
            {currentHost && (
              <button
                onClick={() => openDashboard('editor', currentHost)}
                className="inline-flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-medium hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Create script for {currentHost}
              </button>
            )}
          </div>
        ) : (
          matchingScripts.map((script) => (
            <div
              key={script.id}
              className="p-2.5 bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 rounded-lg flex items-center justify-between transition-colors"
            >
              <div className="min-w-0 flex-1 pr-2">
                <div className="text-xs font-medium text-slate-200 truncate flex items-center gap-1.5">
                  {script.name}
                  <span className="text-[10px] text-slate-400 font-mono">v{script.version}</span>
                </div>
                {script.description && (
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">{script.description}</div>
                )}
              </div>

              {/* Toggle Switch */}
              <button
                onClick={() => handleToggleScript(script)}
                className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  script.enabled ? 'bg-indigo-600' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    script.enabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Quick Automation Actions */}
      <div className="p-3 bg-slate-950 border-t border-slate-800 space-y-2">
        <button
          onClick={handleTriggerAutofill}
          className="w-full py-2 px-3 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-all shadow-indigo-900/30 active:scale-[0.99]"
        >
          <Sparkles className="w-3.5 h-3.5 text-indigo-200" />
          <span>Smart Autofill Form / CV</span>
        </button>

        <div className="flex gap-2">
          {currentHost && (
            <button
              onClick={() => openDashboard('editor', currentHost)}
              className="flex-1 py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors border border-slate-700"
            >
              <Plus className="w-3 h-3 text-indigo-400" />
              <span>New Script</span>
            </button>
          )}

          <button
            onClick={() => openDashboard()}
            className="flex-1 py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors border border-slate-700"
          >
            <ExternalLink className="w-3 h-3 text-slate-400" />
            <span>Dashboard</span>
          </button>
        </div>
      </div>
    </div>
  );
}
