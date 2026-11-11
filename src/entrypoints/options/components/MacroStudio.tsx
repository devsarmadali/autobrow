import React, { useState, useEffect } from 'react';
import { MacroWorkflow, MacroStep, MacroActionType, MacroEngine } from '../../../utils/automation-modules/macro-engine';
import { storage } from '../../../utils/storage';
import {
  Workflow,
  Plus,
  Play,
  Save,
  Trash2,
  ArrowUp,
  ArrowDown,
  Code2,
  MousePointer,
  Keyboard,
  Clock,
  Sparkles,
  Download,
  Scroll,
  FileCheck,
  Check,
} from 'lucide-react';

interface MacroStudioProps {
  onConvertToScript: (scriptCode: string) => void;
}

const STORAGE_MACRO_KEY = 'autobrow_workflows';

const DEFAULT_WORKFLOW: MacroWorkflow = {
  id: 'wf_sample_app',
  name: 'Job Application One-Click Flow',
  description: 'Waits for job modal, autofills CV details, checks agreement, and scrolls to submit button.',
  targetUrl: 'https://example.com/apply',
  runAtUrlMatch: '*://*.example.com/*',
  createdAt: Date.now() - 100000,
  updatedAt: Date.now() - 100000,
  steps: [
    {
      id: 'step_1',
      type: 'wait',
      label: 'Wait for application form',
      selector: 'form.application-form, #job-application',
      timeoutMs: 10000,
      delayMs: 500,
    },
    {
      id: 'step_2',
      type: 'autofillCV',
      label: 'Autofill CV Profile Data',
      delayMs: 800,
    },
    {
      id: 'step_3',
      type: 'click',
      label: 'Check terms agreement box',
      selector: 'input[type="checkbox"][name*="terms"], #agree-check',
      delayMs: 500,
    },
    {
      id: 'step_4',
      type: 'scroll',
      label: 'Scroll to submit button',
      selector: 'button[type="submit"]',
      delayMs: 500,
    },
  ],
};

export const MacroStudio: React.FC<MacroStudioProps> = ({ onConvertToScript }) => {
  const [workflows, setWorkflows] = useState<MacroWorkflow[]>([]);
  const [activeWorkflow, setActiveWorkflow] = useState<MacroWorkflow>(DEFAULT_WORKFLOW);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    loadWorkflows();
  }, []);

  const loadWorkflows = async () => {
    const loaded = await storage.get<MacroWorkflow[]>(STORAGE_MACRO_KEY, [DEFAULT_WORKFLOW]);
    setWorkflows(loaded);
    if (loaded.length > 0) setActiveWorkflow(loaded[0]);
  };

  const handleSaveWorkflow = async () => {
    const updatedList = workflows.some((w) => w.id === activeWorkflow.id)
      ? workflows.map((w) => (w.id === activeWorkflow.id ? activeWorkflow : w))
      : [...workflows, activeWorkflow];

    await storage.set(STORAGE_MACRO_KEY, updatedList);
    setWorkflows(updatedList);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2000);
  };

  const handleAddStep = (type: MacroActionType) => {
    const newStep: MacroStep = {
      id: 'step_' + Math.random().toString(36).slice(2, 9),
      type,
      label: `New ${type} step`,
      selector: type === 'autofillCV' ? undefined : '',
      value: '',
      delayMs: 500,
    };
    setActiveWorkflow((prev) => ({
      ...prev,
      steps: [...prev.steps, newStep],
    }));
  };

  const handleUpdateStep = (id: string, updates: Partial<MacroStep>) => {
    setActiveWorkflow((prev) => ({
      ...prev,
      steps: prev.steps.map((s) => (s.id === id ? { ...s, ...updates } : s)),
    }));
  };

  const handleDeleteStep = (id: string) => {
    setActiveWorkflow((prev) => ({
      ...prev,
      steps: prev.steps.filter((s) => s.id !== id),
    }));
  };

  const handleMoveStep = (index: number, direction: 'up' | 'down') => {
    const steps = [...activeWorkflow.steps];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= steps.length) return;

    const temp = steps[index];
    steps[index] = steps[targetIdx];
    steps[targetIdx] = temp;

    setActiveWorkflow((prev) => ({ ...prev, steps }));
  };

  const handleConvert = () => {
    const userScriptCode = MacroEngine.convertToUserScript(activeWorkflow);
    onConvertToScript(userScriptCode);
  };

  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Workflow className="w-5 h-5 text-indigo-400" />
            Visual Macro & Workflow Studio
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Build multi-step automated workflows with visual action blocks. Convert any macro into a high-performance Userscript with one click.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {saveSuccess && (
            <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium bg-emerald-950/60 border border-emerald-800/40 px-3 py-1.5 rounded-lg">
              <Check className="w-3.5 h-3.5" /> Saved!
            </span>
          )}
          <button
            onClick={handleConvert}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-lg text-xs font-semibold border border-indigo-700/50 shadow-sm transition-colors"
          >
            <Code2 className="w-3.5 h-3.5 text-indigo-400" /> Convert to Userscript
          </button>

          <button
            onClick={handleSaveWorkflow}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors shadow-indigo-600/20"
          >
            <Save className="w-3.5 h-3.5" /> Save Workflow
          </button>
        </div>
      </div>

      {/* Workflow Meta Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 py-3 border-b border-slate-800 text-xs">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Workflow Title</label>
          <input
            type="text"
            value={activeWorkflow.name}
            onChange={(e) => setActiveWorkflow((w) => ({ ...w, name: e.target.value }))}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Target @match Pattern</label>
          <input
            type="text"
            value={activeWorkflow.runAtUrlMatch}
            onChange={(e) => setActiveWorkflow((w) => ({ ...w, runAtUrlMatch: e.target.value }))}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">Description</label>
          <input
            type="text"
            value={activeWorkflow.description}
            onChange={(e) => setActiveWorkflow((w) => ({ ...w, description: e.target.value }))}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Main Steps Canvas */}
      <div className="flex-1 overflow-y-auto py-4 space-y-3">
        <div className="flex items-center justify-between pb-1">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
            Workflow Steps ({activeWorkflow.steps.length})
          </span>

          {/* Add Step Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-slate-400 mr-1">Add Action:</span>
            <button
              onClick={() => handleAddStep('click')}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[11px] flex items-center gap-1 border border-slate-700"
            >
              <MousePointer className="w-3 h-3 text-indigo-400" /> Click
            </button>
            <button
              onClick={() => handleAddStep('type')}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[11px] flex items-center gap-1 border border-slate-700"
            >
              <Keyboard className="w-3 h-3 text-emerald-400" /> Type
            </button>
            <button
              onClick={() => handleAddStep('wait')}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[11px] flex items-center gap-1 border border-slate-700"
            >
              <Clock className="w-3 h-3 text-amber-400" /> Wait
            </button>
            <button
              onClick={() => handleAddStep('autofillCV')}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[11px] flex items-center gap-1 border border-slate-700"
            >
              <Sparkles className="w-3 h-3 text-indigo-400" /> Autofill CV
            </button>
            <button
              onClick={() => handleAddStep('scroll')}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[11px] flex items-center gap-1 border border-slate-700"
            >
              <Scroll className="w-3 h-3 text-blue-400" /> Scroll
            </button>
          </div>
        </div>

        {activeWorkflow.steps.map((step, index) => (
          <div
            key={step.id}
            className="p-3.5 bg-slate-850 rounded-xl border border-slate-800 flex items-center gap-3 transition-colors hover:border-slate-700"
          >
            {/* Step Number Badge */}
            <div className="w-6 h-6 rounded-full bg-slate-800 text-slate-300 font-mono text-xs flex items-center justify-center font-bold flex-shrink-0">
              {index + 1}
            </div>

            {/* Action Type Badge */}
            <div className="w-24 flex-shrink-0">
              <span className="text-[11px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-indigo-950/80 border border-indigo-800/40 text-indigo-300">
                {step.type}
              </span>
            </div>

            {/* Dynamic Step Configuration Fields */}
            <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="Step label / description"
                value={step.label || ''}
                onChange={(e) => handleUpdateStep(step.id, { label: e.target.value })}
                className="bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-xs text-white focus:outline-none focus:border-indigo-500"
              />

              {step.type !== 'sleep' && step.type !== 'autofillCV' && (
                <input
                  type="text"
                  placeholder="CSS Selector (e.g. #submit-btn)"
                  value={step.selector || ''}
                  onChange={(e) => handleUpdateStep(step.id, { selector: e.target.value })}
                  className="bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              )}

              {(step.type === 'type' || step.type === 'select' || step.type === 'download') && (
                <input
                  type="text"
                  placeholder={step.type === 'download' ? 'URL or file name' : 'Text value to input'}
                  value={step.value || ''}
                  onChange={(e) => handleUpdateStep(step.id, { value: e.target.value })}
                  className="bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              )}

              {step.type === 'autofillCV' && (
                <div className="text-xs text-indigo-300 flex items-center gap-1 font-medium">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Uses configured Autobrow CV Profile
                </div>
              )}
            </div>

            {/* Delay input */}
            <div className="w-20 flex-shrink-0">
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <input
                  type="number"
                  step="100"
                  min="0"
                  value={step.delayMs || 500}
                  onChange={(e) => handleUpdateStep(step.id, { delayMs: Number(e.target.value) })}
                  className="w-14 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-white text-right font-mono focus:outline-none focus:border-indigo-500"
                />
                <span>ms</span>
              </div>
            </div>

            {/* Reorder and Delete Controls */}
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                onClick={() => handleMoveStep(index, 'up')}
                disabled={index === 0}
                className="p-1 text-slate-400 hover:text-white disabled:opacity-30 rounded"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleMoveStep(index, 'down')}
                disabled={index === activeWorkflow.steps.length - 1}
                className="p-1 text-slate-400 hover:text-white disabled:opacity-30 rounded"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleDeleteStep(step.id)}
                className="p-1 text-slate-400 hover:text-rose-400 rounded"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
