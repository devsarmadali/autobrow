import React, { useState, useEffect } from 'react';
import { UserScript, CVProfile } from '../../types/script';
import { storage } from '../../utils/storage';
import { parseUserScript, updateCodeWithMetadata } from '../../utils/parser';
import { CodeEditor } from './components/CodeEditor';
import { ScriptList } from './components/ScriptList';
import { CVProfileManager } from './components/CVProfileManager';
import { TemplateLibrary } from './components/TemplateLibrary';
import { MacroStudio } from './components/MacroStudio';
import { LogsViewer } from './components/LogsViewer';
import { SettingsView } from './components/SettingsView';
import {
  Code,
  FileText,
  User,
  Sparkles,
  Workflow,
  Terminal,
  Settings,
  Save,
  ArrowLeft,
  Check,
  Play,
  Plus,
} from 'lucide-react';

type NavigationTab = 'scripts' | 'editor' | 'cv-profiles' | 'templates' | 'macros' | 'logs' | 'settings';

export default function OptionsApp() {
  const [activeTab, setActiveTab] = useState<NavigationTab>('scripts');
  const [scripts, setScripts] = useState<UserScript[]>([]);
  const [cvProfiles, setCvProfiles] = useState<CVProfile[]>([]);
  const [currentScript, setCurrentScript] = useState<UserScript | null>(null);
  const [editorCode, setEditorCode] = useState<string>('');
  const [saveAlert, setSaveAlert] = useState<boolean>(false);

  useEffect(() => {
    loadData();
    checkPrefilledMatch();
  }, []);

  async function loadData() {
    const loadedScripts = await storage.getScripts();
    setScripts(loadedScripts);
    const loadedProfiles = await storage.getCVProfiles();
    setCvProfiles(loadedProfiles);
  }

  async function checkPrefilledMatch() {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['autobrow_new_script_match'], (result) => {
        if (result.autobrow_new_script_match) {
          handleNewScript(result.autobrow_new_script_match);
          chrome.storage.local.remove(['autobrow_new_script_match']);
        }
      });
    }
  }

  const handleNewScript = (matchUrl: string = '<all_urls>') => {
    const newScript: UserScript = {
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      name: 'New Automation Script',
      version: '1.0.0',
      matches: [matchUrl],
      includes: [],
      excludes: [],
      runAt: 'document-idle',
      grants: ['GM_log', 'GM_notification'],
      enabled: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      tags: ['custom'],
      code: `// ==UserScript==
// @name         New Automation Script
// @namespace    autobrow
// @version      1.0.0
// @description  Automates page interactions and workflows.
// @match        ${matchUrl}
// @run-at       document-idle
// @grant        GM_log
// @grant        GM_notification
// ==/UserScript==

(async function() {
  'use strict';
  GM_log('[Autobrow] Script running on: ' + window.location.href);

  // Example: Auto-fill CV profile into form fields
  // await autobrow.smartFillCV();

  // Example: Wait and click an element
  // const btn = await autobrow.waitFor('button.submit-btn');
  // if (btn) await autobrow.click(btn);
})();`,
    };

    setCurrentScript(newScript);
    setEditorCode(newScript.code);
    setActiveTab('editor');
  };

  const handleEditScript = (script: UserScript) => {
    setCurrentScript(script);
    setEditorCode(script.code);
    setActiveTab('editor');
  };

  const handleSaveEditor = async () => {
    if (!currentScript) return;

    // Parse metadata from current editor code
    const { metadata } = parseUserScript(editorCode);

    const updatedScript: UserScript = {
      ...currentScript,
      ...metadata,
      code: editorCode,
      updatedAt: Date.now(),
    };

    await storage.saveScript(updatedScript);
    setCurrentScript(updatedScript);
    await loadData();

    setSaveAlert(true);
    setTimeout(() => setSaveAlert(false), 2000);
  };

  const handleToggleScript = async (script: UserScript) => {
    const updated = !script.enabled;
    await storage.toggleScript(script.id, updated);
    setScripts((prev) =>
      prev.map((s) => (s.id === script.id ? { ...s, enabled: updated } : s))
    );
  };

  const handleDeleteScript = async (id: string) => {
    if (confirm('Are you sure you want to delete this script?')) {
      await storage.deleteScript(id);
      await loadData();
      if (currentScript?.id === id) {
        setCurrentScript(null);
        setActiveTab('scripts');
      }
    }
  };

  const handleDuplicateScript = async (script: UserScript) => {
    const duplicated: UserScript = {
      ...script,
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      name: `${script.name} (Copy)`,
      code: script.code.replace(script.name, `${script.name} (Copy)`),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await storage.saveScript(duplicated);
    await loadData();
  };

  const handleExportScript = (script: UserScript) => {
    const blob = new Blob([script.code], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${script.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}.user.js`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target?.result as string;
        const { metadata, cleanCode } = parseUserScript(text);

        const imported: UserScript = {
          id: 'script_' + Math.random().toString(36).slice(2, 10),
          ...metadata,
          code: text,
          enabled: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        await storage.saveScript(imported);
        await loadData();
        handleEditScript(imported);
      } catch (err: any) {
        alert('Failed to parse script file: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleSelectTemplate = (templateCode: string) => {
    const { metadata } = parseUserScript(templateCode);
    const templatedScript: UserScript = {
      id: 'script_' + Math.random().toString(36).slice(2, 10),
      ...metadata,
      code: templateCode,
      enabled: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setCurrentScript(templatedScript);
    setEditorCode(templateCode);
    setActiveTab('editor');
  };

  return (
    <div className="flex h-screen bg-slate-900 text-slate-100 font-sans antialiased overflow-hidden">
      {/* Left Navigation Sidebar */}
      <aside className="w-64 bg-slate-950 border-r border-slate-800 flex flex-col justify-between">
        <div>
          {/* Logo Brand Header */}
          <div className="p-4 flex items-center gap-3 border-b border-slate-800">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white shadow-lg shadow-indigo-600/30">
              A
            </div>
            <div>
              <div className="font-bold text-sm tracking-tight text-white flex items-center gap-2">
                Autobrow
                <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded font-mono font-medium">v1.0</span>
              </div>
              <div className="text-[11px] text-slate-400">Automation & Script Manager</div>
            </div>
          </div>

          {/* Nav Items */}
          <nav className="p-3 space-y-1">
            <button
              onClick={() => setActiveTab('scripts')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'scripts'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Code className="w-4 h-4" />
                <span>Installed Scripts</span>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300">
                {scripts.length}
              </span>
            </button>

            {currentScript && (
              <button
                onClick={() => setActiveTab('editor')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'editor'
                    ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5 truncate">
                  <FileText className="w-4 h-4 flex-shrink-0" />
                  <span className="truncate">{currentScript.name}</span>
                </div>
              </button>
            )}

            <button
              onClick={() => setActiveTab('cv-profiles')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'cv-profiles'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <User className="w-4 h-4 text-emerald-400" />
              <span>CV / Form Profiles</span>
            </button>

            <button
              onClick={() => setActiveTab('templates')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'templates'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>Automation Templates</span>
            </button>

            <button
              onClick={() => setActiveTab('macros')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'macros'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Workflow className="w-4 h-4 text-indigo-400" />
              <span>Macro & Workflow Studio</span>
            </button>

            <button
              onClick={() => setActiveTab('logs')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'logs'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Terminal className="w-4 h-4" />
              <span>Console & Logs</span>
            </button>

            <button
              onClick={() => setActiveTab('settings')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeTab === 'settings'
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>Settings</span>
            </button>
          </nav>
        </div>

        {/* Bottom CTA in sidebar */}
        <div className="p-3 border-t border-slate-800">
          <button
            onClick={() => handleNewScript()}
            className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors shadow-indigo-600/20"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Script</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-full bg-slate-900 overflow-hidden">
        {activeTab === 'scripts' && (
          <div className="p-6 h-full overflow-hidden">
            <ScriptList
              scripts={scripts}
              onEditScript={handleEditScript}
              onNewScript={() => handleNewScript()}
              onToggleScript={handleToggleScript}
              onDeleteScript={handleDeleteScript}
              onDuplicateScript={handleDuplicateScript}
              onExportScript={handleExportScript}
              onImportFile={handleImportFile}
            />
          </div>
        )}

        {activeTab === 'editor' && currentScript && (
          <div className="flex flex-col h-full">
            {/* Editor Top Bar */}
            <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActiveTab('scripts')}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
                  title="Back to Scripts list"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div>
                  <div className="text-xs font-bold text-white tracking-tight flex items-center gap-2">
                    {currentScript.name}
                    <span className="text-[10px] font-mono text-indigo-300 bg-indigo-950/80 px-1.5 py-0.5 rounded border border-indigo-800/40">
                      {currentScript.runAt}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {currentScript.matches.join(', ')}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {saveAlert && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium bg-emerald-950/60 border border-emerald-800/40 px-3 py-1 rounded-lg">
                    <Check className="w-3.5 h-3.5" /> Saved!
                  </span>
                )}
                <button
                  onClick={handleSaveEditor}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors shadow-indigo-600/20"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save (Ctrl+S)</span>
                </button>
              </div>
            </div>

            {/* CodeMirror Editor Area */}
            <div className="flex-1 overflow-hidden p-3 bg-slate-900">
              <CodeEditor code={editorCode} onChange={setEditorCode} />
            </div>
          </div>
        )}

        {activeTab === 'cv-profiles' && (
          <div className="p-6 h-full overflow-hidden">
            <CVProfileManager
              profiles={cvProfiles}
              onProfilesUpdated={loadData}
            />
          </div>
        )}

        {activeTab === 'templates' && (
          <div className="p-6 h-full overflow-hidden">
            <TemplateLibrary onSelectTemplate={handleSelectTemplate} />
          </div>
        )}

        {activeTab === 'macros' && (
          <div className="p-6 h-full overflow-hidden">
            <MacroStudio onConvertToScript={handleSelectTemplate} />
          </div>
        )}

        {activeTab === 'logs' && (
          <div className="p-6 h-full overflow-hidden">
            <LogsViewer />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="p-6 h-full overflow-hidden">
            <SettingsView />
          </div>
        )}
      </main>
    </div>
  );
}
