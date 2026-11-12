import React, { useEffect, useState } from 'react';
import { storage } from '../../utils/storage';
import { doesScriptMatchUrl } from '../../utils/matcher';
import { UserScript } from '../../types/script';
import {
  Settings,
  Plus,
  Sparkles,
  ExternalLink,
  Check,
  Crosshair,
  Layers,
  Globe,
  EyeOff,
  ShieldCheck,
  ShieldAlert,
  CircleDot,
  Square,
  Sun,
  Moon,
} from 'lucide-react';

export default function PopupApp() {
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('light');
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [currentHost, setCurrentHost] = useState<string>('');
  const [currentTabId, setCurrentTabId] = useState<number | null>(null);
  const [scripts, setScripts] = useState<UserScript[]>([]);
  const [matchingScripts, setMatchingScripts] = useState<UserScript[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [stealthActive, setStealthActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedActionsCount, setRecordedActionsCount] = useState(0);

  useEffect(() => {
    loadData();
    storage.getSettings().then((s) => {
      const activeTheme = s?.theme || 'light';
      setTheme(activeTheme);
      applyTheme(activeTheme);
    });
  }, []);

  function applyTheme(newTheme: 'light' | 'dark' | 'system') {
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
  }

  async function handleToggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    applyTheme(next);
    await storage.saveSettings({ theme: next });
  }

  async function loadData() {
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs[0];
        if (tab?.id && tab.url) {
          setCurrentTabId(tab.id);
          setCurrentUrl(tab.url);
          try {
            const parsed = new URL(tab.url);
            setCurrentHost(parsed.hostname);
          } catch {
            setCurrentHost(tab.url);
          }

          // Check if action recorder is running on active tab
          try {
            chrome.tabs.sendMessage(tab.id, { type: 'GET_RECORDER_STATUS' }, (res) => {
              if (chrome.runtime.lastError) return;
              if (res) {
                setIsRecording(!!res.isRecording);
                setRecordedActionsCount(res.actionsCount || 0);
              }
            });
          } catch {
            // Protected tab
          }
        }
      });
    }

    const allScripts = await storage.getScripts();
    setScripts(allScripts);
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
    if (!currentTabId) return;
    setIsProcessing(true);

    try {
      chrome.tabs.sendMessage(currentTabId, { type: 'EXECUTE_AUTOFILL_NOW' }, (response) => {
        setIsProcessing(false);
        if (chrome.runtime.lastError) {
          flashMessage('Cannot autofill on this page: protected browser page');
        } else if (response?.report) {
          const count = response.report.filledCount;
          flashMessage(count > 0 ? `Autofilled ${count} fields! 🎉` : 'No matching empty inputs found on page');
        } else {
          flashMessage('Autofill finished.');
        }
      });
    } catch {
      setIsProcessing(false);
      flashMessage('Failed to trigger autofill');
    }
  }

  async function handlePickElement() {
    if (!currentTabId) return;

    try {
      chrome.tabs.sendMessage(currentTabId, { type: 'START_ELEMENT_PICKER' }, (response) => {
        if (chrome.runtime.lastError) {
          flashMessage('Cannot inspect on this page');
        } else if (response?.selector) {
          flashMessage(`Copied: ${response.selector}`);
        }
      });
      // Close popup so user can click on page
      window.close();
    } catch {
      flashMessage('Failed to start element inspector');
    }
  }

  async function handleDismissOverlays() {
    if (!currentTabId) return;

    try {
      chrome.tabs.sendMessage(currentTabId, { type: 'DISMISS_OVERLAYS_NOW' }, (response) => {
        if (chrome.runtime.lastError) {
          flashMessage('Cannot access this protected tab');
        } else if (response?.dismissedCount > 0) {
          flashMessage(`Dismissed ${response.dismissedCount} cookie / overlay banners! 🛡️`);
        } else {
          flashMessage('No blocking overlays or banners detected');
        }
      });
    } catch {
      flashMessage('Failed to scan for overlays');
    }
  }

  async function handleApplyStealth() {
    if (!currentTabId) return;

    try {
      chrome.tabs.sendMessage(currentTabId, { type: 'APPLY_STEALTH' }, (response) => {
        if (chrome.runtime.lastError) {
          flashMessage('Cannot apply stealth on this tab');
        } else if (response?.applied) {
          setStealthActive(true);
          flashMessage('Stealth ON: navigator.webdriver masked & Canvas noise applied! 🥷');
        } else {
          setStealthActive(true);
          flashMessage('Stealth mode already active on this tab.');
        }
      });
    } catch {
      flashMessage('Failed to activate stealth mode');
    }
  }

  async function handleStartRecording() {
    if (!currentTabId) return;
    try {
      chrome.tabs.sendMessage(currentTabId, { type: 'START_RECORDING_FLOW' }, (res) => {
        if (chrome.runtime.lastError) {
          flashMessage('Cannot record on this protected page');
        } else if (res?.started) {
          setIsRecording(true);
          flashMessage('Recording started! 🔴 Interact with the page');
          setTimeout(() => window.close(), 500);
        }
      });
    } catch {
      flashMessage('Failed to start recorder');
    }
  }

  async function handleStopRecording() {
    if (!currentTabId) return;
    setIsProcessing(true);
    try {
      chrome.tabs.sendMessage(currentTabId, { type: 'STOP_RECORDING_FLOW' }, async (res) => {
        setIsProcessing(false);
        if (chrome.runtime.lastError) {
          flashMessage('Error communicating with page');
        } else if (res?.code) {
          setIsRecording(false);
          await chrome.runtime.sendMessage({
            type: 'FINISH_RECORDING_SESSION',
            scriptCode: res.code,
            actions: res.actions,
          });
          flashMessage('Flow synthesized! Opening in Code Editor... ⚡');
          setTimeout(() => window.close(), 500);
        } else {
          flashMessage('No actions captured.');
        }
      });
    } catch {
      setIsProcessing(false);
      flashMessage('Failed to stop recording');
    }
  }

  function openDashboard(view?: string, matchDomain?: string) {
    if (typeof chrome !== 'undefined') {
      const open = () => {
        if (chrome.tabs?.create) {
          chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
        } else if (chrome.runtime?.openOptionsPage) {
          chrome.runtime.openOptionsPage();
        }
      };

      if (matchDomain) {
        chrome.storage.local.set({ 'autobrow_new_script_match': `*://${matchDomain}/*` }, open);
      } else {
        open();
      }
    }
  }

  function flashMessage(msg: string) {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3500);
  }

  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100 select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-950 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-600 to-indigo-500 flex items-center justify-center font-bold text-white shadow-md shadow-indigo-600/30 text-sm">
            ⚡
          </div>
          <div>
            <div className="font-bold text-sm tracking-tight text-white flex items-center gap-1.5">
              Autobrow
              <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded font-mono font-medium">v1.0</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={handleToggleTheme}
            title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md transition-colors"
          >
            {theme === 'light' ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-indigo-400" />}
          </button>
          <button
            onClick={() => openDashboard()}
            title="Open Full Dashboard & Editor"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Target Site Bar */}
      <div className="px-4 py-2 bg-slate-850 border-b border-slate-800 flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5 truncate max-w-[230px] text-slate-300 font-mono text-[11px]" title={currentUrl}>
          <Globe className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
          <span className="truncate">{currentHost || 'Browser Page'}</span>
        </div>
        <span className="text-[10px] font-semibold text-indigo-300 bg-indigo-950/80 border border-indigo-700/40 px-2 py-0.5 rounded-full">
          {matchingScripts.filter((s) => s.enabled).length} Active
        </span>
      </div>

      {/* Alert Banner */}
      {statusMessage && (
        <div className="mx-3 mt-2 px-3 py-1.5 bg-indigo-950/90 border border-indigo-500/40 text-indigo-200 text-xs rounded-lg flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {/* Matched Scripts List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1 pt-1 flex items-center justify-between">
          <span>Scripts on this Page</span>
          <span>{matchingScripts.length}</span>
        </div>

        {matchingScripts.length === 0 ? (
          <div className="py-6 text-center text-slate-400 text-xs space-y-2 bg-slate-950/40 rounded-lg border border-dashed border-slate-800 p-4">
            <Layers className="w-6 h-6 text-slate-600 mx-auto" />
            <p className="text-slate-400">No scripts active on this domain.</p>
            {currentHost && (
              <button
                onClick={() => openDashboard('editor', currentHost)}
                className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 font-medium hover:underline pt-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Create script for this site
              </button>
            )}
          </div>
        ) : (
          matchingScripts.map((script) => (
            <div
              key={script.id}
              className="p-2.5 bg-slate-800/60 hover:bg-slate-800 border border-slate-700/60 rounded-lg flex items-center justify-between transition-colors"
            >
              <div className="min-w-0 flex-1 pr-2">
                <div className="text-xs font-semibold text-slate-200 truncate flex items-center gap-1.5">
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

      {/* Quick Action Tools */}
      <div className="p-3 bg-slate-950 border-t border-slate-800 space-y-2">
        {/* Visual Action Recorder Button */}
        {isRecording ? (
          <button
            onClick={handleStopRecording}
            disabled={isProcessing}
            className="w-full py-2 px-3 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-all shadow-rose-900/30 active:scale-[0.99]"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>{isProcessing ? 'Synthesizing Flow...' : `Stop & Save Recorded Flow (${recordedActionsCount})`}</span>
          </button>
        ) : (
          <button
            onClick={handleStartRecording}
            className="w-full py-2 px-3 bg-gradient-to-r from-rose-600 via-indigo-600 to-indigo-700 hover:from-rose-500 hover:to-indigo-600 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-all shadow-indigo-900/30 active:scale-[0.99]"
          >
            <CircleDot className="w-3.5 h-3.5 text-rose-300 animate-pulse" />
            <span>Record Web Flow (Point & Click)</span>
          </button>
        )}

        <button
          onClick={handleTriggerAutofill}
          disabled={isProcessing}
          className="w-full py-2 px-3 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-all shadow-indigo-900/30 active:scale-[0.99] disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5 text-indigo-200" />
          <span>{isProcessing ? 'Processing Form...' : 'Smart Autofill Form / CV'}</span>
        </button>

        <div className="flex gap-2">
          <button
            onClick={handleDismissOverlays}
            title="Auto-detect & dismiss blocking cookie/GDPR banners"
            className="flex-1 py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors border border-slate-700"
          >
            <EyeOff className="w-3.5 h-3.5 text-amber-400" />
            <span>Dismiss Banners</span>
          </button>

          <button
            onClick={handleApplyStealth}
            title="Mask navigator.webdriver and inject canvas noise on this tab"
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors border ${
              stealthActive
                ? 'bg-emerald-950 border-emerald-700 text-emerald-300'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
            }`}
          >
            <ShieldAlert className={`w-3.5 h-3.5 ${stealthActive ? 'text-emerald-400' : 'text-indigo-400'}`} />
            <span>{stealthActive ? 'Stealth: Active' : 'Stealth Mode'}</span>
          </button>

          <button
            onClick={handlePickElement}
            title="Inspect & click elements to capture optimal CSS selector"
            className="p-1.5 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-medium flex items-center justify-center transition-colors border border-slate-700"
          >
            <Crosshair className="w-3.5 h-3.5 text-indigo-400" />
          </button>
        </div>

        <div className="flex gap-2">
          {currentHost && (
            <button
              onClick={() => openDashboard('editor', currentHost)}
              className="flex-1 py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors border border-slate-700"
            >
              <Plus className="w-3.5 h-3.5 text-indigo-400" />
              <span>New Script</span>
            </button>
          )}

          <button
            onClick={() => openDashboard()}
            className="flex-1 py-1.5 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors border border-slate-700"
            title="Open Full Dashboard"
          >
            <ExternalLink className="w-3.5 h-3.5 text-indigo-400" />
            <span>Full Dashboard</span>
          </button>
        </div>

        {/* Security & Sandbox Status Pill */}
        <div
          onClick={() => openDashboard()}
          className="pt-1 flex items-center justify-center gap-1.5 text-[10px] text-emerald-400/90 font-medium cursor-pointer hover:underline"
          title="Click to view Cyber Defense & Firewall Dashboard"
        >
          <ShieldCheck className="w-3 h-3 text-emerald-400" />
          <span>Egress Firewall & Token Rate Limiter Active</span>
        </div>
      </div>
    </div>
  );
}
