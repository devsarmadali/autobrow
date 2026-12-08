import React, { useState, useEffect } from 'react';
import { MacroWorkflow, MacroStep, MacroActionType, MacroEngine, ElementFingerprint } from '../../../utils/automation-modules/macro-engine';
import { storage } from '../../../utils/storage';
import { focusWindow, storageLocalGet, storageLocalRemove, updateTabActive } from '../../../utils/webext';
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
  CornerDownLeft,
  Copy,
  Layers,
  ShieldCheck,
  Database,
  Bell,
  Sliders,
  ExternalLink,
  Target,
  FileSpreadsheet,
  AlertCircle,
  Eye,
  Camera,
  Share2,
  Upload,
  RefreshCw,
  Search,
  Globe,
  Crosshair,
  CircleDot,
  Square,
} from 'lucide-react';

interface MacroStudioProps {
  onConvertToScript: (scriptCode: string) => void;
}

interface WebTabInfo {
  id: number;
  title: string;
  url: string;
  windowId?: number;
  active?: boolean;
  lastAccessed?: number;
}

const STORAGE_MACRO_KEY = 'autobrow_workflows';

const PRESET_WORKFLOWS: MacroWorkflow[] = [
  {
    id: 'wf_chatgpt_knowsights',
    name: 'ChatGPT KnowSights Image Batch Loop',
    description: 'Enters prompts into ChatGPT composer, sends message, waits for KnowSights illustration to generate, and triggers download.',
    targetUrl: 'https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444/project',
    runAtUrlMatch: 'https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444/project*',
    createdAt: Date.now() - 50000,
    updatedAt: Date.now() - 50000,
    steps: [
      {
        id: 'step_ks_1',
        type: 'wait',
        label: 'Wait for ChatGPT prompt composer',
        selector: '#pending-conversation-input, #prompt-textarea, [contenteditable="true"], .ProseMirror',
        timeoutMs: 15000,
        delayMs: 300,
      },
      {
        id: 'step_ks_2',
        type: 'type',
        label: 'Enter high-detail illustration prompt',
        selector: '#pending-conversation-input, #prompt-textarea, [contenteditable="true"], .ProseMirror',
        value: 'Create high quality illustration: cinematic lighting, vibrant colors',
        delayMs: 400,
        options: { clearFirst: true },
      },
      {
        id: 'step_ks_3',
        type: 'click',
        label: 'Click Send button',
        selector: 'button[data-testid="send-button"], button[aria-label="Send"], [data-composer-trailing-controls] button',
        delayMs: 1500,
        options: { clickType: 'left' },
      },
      {
        id: 'step_ks_4',
        type: 'wait',
        label: 'Wait for generated artwork image',
        selector: 'img[alt*="Generated"], img[alt*="KnowSights"], div[data-message-author-role="assistant"] img, main img',
        timeoutMs: 90000,
        delayMs: 1000,
      },
      {
        id: 'step_ks_5',
        type: 'click',
        label: 'Click image download button',
        selector: 'button[aria-label*="Download"], button[title*="Download"], a[download]',
        delayMs: 2000,
        options: { clickType: 'left' },
      },
      {
        id: 'step_ks_6',
        type: 'sleep',
        label: 'Cooldown delay before next batch item',
        delayMs: 4000,
      },
    ],
  },
  {
    id: 'wf_job_apply',
    name: 'Job Application Fast Autofill & Submit',
    description: 'Waits for application form modal, autofills CV profile details, checks terms agreement checkbox, and scrolls to submit button.',
    targetUrl: 'https://example.com/apply',
    runAtUrlMatch: '*://*.example.com/*',
    createdAt: Date.now() - 100000,
    updatedAt: Date.now() - 100000,
    steps: [
      {
        id: 'step_1',
        type: 'wait',
        label: 'Wait for job application modal',
        selector: 'form.application-form, #job-application',
        timeoutMs: 10000,
        delayMs: 500,
      },
      {
        id: 'step_2',
        type: 'autofillCV',
        label: 'Smart Autofill CV Profile Data',
        delayMs: 800,
      },
      {
        id: 'step_3',
        type: 'click',
        label: 'Check Terms & Agreements checkbox',
        selector: 'input[type="checkbox"][name*="terms"], #agree-check',
        delayMs: 500,
        options: { clickType: 'left' },
      },
      {
        id: 'step_4',
        type: 'scroll',
        label: 'Scroll to Submit application button',
        selector: 'button[type="submit"]',
        delayMs: 500,
      },
      {
        id: 'step_5',
        type: 'toast',
        label: 'Notify readiness to submit',
        value: 'Application ready for review! 🚀',
      },
    ],
  },
  {
    id: 'wf_morning_routine',
    name: 'Daily Morning Browser Routine',
    description: 'Dismisses cookie banners, refreshes dashboard analytics, extracts summary metrics, and notifies completion.',
    targetUrl: 'https://example.com/dashboard',
    runAtUrlMatch: '*://*/*',
    createdAt: Date.now() - 200000,
    updatedAt: Date.now() - 200000,
    steps: [
      {
        id: 'step_m1',
        type: 'dismissOverlays',
        label: 'Auto-dismiss cookie & GDPR consent banners',
        delayMs: 600,
      },
      {
        id: 'step_m2',
        type: 'click',
        label: 'Click Refresh Analytics Data button',
        selector: 'button[aria-label*="Refresh"], button.btn-refresh, #refresh-data',
        delayMs: 1200,
      },
      {
        id: 'step_m3',
        type: 'extract',
        label: 'Extract active user count metric',
        selector: '.metric-value, [data-metric="users"], #active-users',
        value: 'active_users',
        delayMs: 500,
      },
      {
        id: 'step_m4',
        type: 'toast',
        label: 'Show morning status toast',
        value: 'Morning dashboard synchronized! ☀️',
      },
    ],
  },
];

const ACTION_TYPES: { type: MacroActionType; label: string; icon: any; badgeColor: string; description: string }[] = [
  { type: 'click', label: 'Click', icon: MousePointer, badgeColor: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30', description: 'Left, Right, or Double Click with coordinates' },
  { type: 'hover', label: 'Hover', icon: Target, badgeColor: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300 border-violet-200 dark:border-violet-500/30', description: 'Simulate realistic mouse movement & hover' },
  { type: 'type', label: 'Type', icon: Keyboard, badgeColor: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30', description: 'Enter text into input, textarea or ProseMirror' },
  { type: 'snapshotFields', label: 'Fill Form', icon: Camera, badgeColor: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300 border-cyan-200 dark:border-cyan-500/30', description: 'Autofill captured form field snapshot' },
  { type: 'keypress', label: 'Keypress', icon: CornerDownLeft, badgeColor: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 border-sky-200 dark:border-sky-500/30', description: 'Press Enter, Tab, Escape, or key shortcuts' },
  { type: 'wait', label: 'Wait for Element', icon: Clock, badgeColor: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 border-amber-200 dark:border-amber-500/30', description: 'Wait until element appears in DOM' },
  { type: 'sleep', label: 'Sleep Pause', icon: Clock, badgeColor: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 border-amber-200 dark:border-amber-500/30', description: 'Pause execution for milliseconds' },
  { type: 'scroll', label: 'Scroll', icon: Scroll, badgeColor: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 border-blue-200 dark:border-blue-500/30', description: 'Scroll to element, coordinates, or bottom' },
  { type: 'extract', label: 'Extract Text', icon: Database, badgeColor: 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300 border-teal-200 dark:border-teal-500/30', description: 'Scrape element text or attribute into variable' },
  { type: 'autofillCV', label: 'Autofill CV', icon: Sparkles, badgeColor: 'bg-pink-50 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300 border-pink-200 dark:border-pink-500/30', description: 'Intelligent job application profile autofill' },
  { type: 'select', label: 'Select Option', icon: Sliders, badgeColor: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 border-rose-200 dark:border-rose-500/30', description: 'Choose dropdown <select> option' },
  { type: 'download', label: 'Download', icon: Download, badgeColor: 'bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300 border-purple-200 dark:border-purple-500/30', description: 'Trigger file or media download' },
  { type: 'dismissOverlays', label: 'Dismiss Overlays', icon: ShieldCheck, badgeColor: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700', description: 'Dismiss cookie popups & GDPR dialogs' },
  { type: 'toast', label: 'Toast Alert', icon: Bell, badgeColor: 'bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 border-orange-200 dark:border-orange-500/30', description: 'Display popup in-browser notification' },
];

export const MacroStudio: React.FC<MacroStudioProps> = ({ onConvertToScript }) => {
  const [workflows, setWorkflows] = useState<MacroWorkflow[]>([]);
  const [activeWorkflow, setActiveWorkflow] = useState<MacroWorkflow>(PRESET_WORKFLOWS[0]);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [testingStepId, setTestingStepId] = useState<string | null>(null);
  const [pickingStepId, setPickingStepId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { success: boolean; message: string }>>({});
  const [isRunningWorkflow, setIsRunningWorkflow] = useState(false);
  const [runProgress, setRunProgress] = useState<string | null>(null);
  const [expandedFingerprints, setExpandedFingerprints] = useState<Record<string, boolean>>({});
  const [searchFilter, setSearchFilter] = useState('');
  const [webTabs, setWebTabs] = useState<WebTabInfo[]>([]);
  const [selectedTabId, setSelectedTabId] = useState<number | null>(null);
  const [isRecordingOnTab, setIsRecordingOnTab] = useState(false);

  useEffect(() => {
    loadWorkflows();
    refreshWebTabs();

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const handleStorageChange = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
        if (areaName !== 'local') return;
        if (changes[STORAGE_MACRO_KEY]) {
          loadWorkflows(false);
        }
        if (changes.autobrow_picked_macro_element?.newValue) {
          const picked = changes.autobrow_picked_macro_element.newValue;
          if (picked?.stepId && picked?.selector) {
            setActiveWorkflow((prev) => {
              if (picked.workflowId && prev.id !== picked.workflowId) return prev;
              return {
                ...prev,
                steps: prev.steps.map((s) =>
                  s.id === picked.stepId
                    ? {
                        ...s,
                        selector: picked.selector,
                        fingerprint: picked.fingerprint || s.fingerprint,
                        options: picked.coords ? { ...s.options, coords: picked.coords } : s.options,
                        label:
                          !s.label || s.label.startsWith('Click ') || s.label.startsWith('New ')
                            ? `${s.type}: ${picked.label || picked.selector}`
                            : s.label,
                      }
                    : s
                ),
              };
            });
            setPickingStepId(null);
            setTestResults((prev) => ({
              ...prev,
              [picked.stepId]: {
                success: true,
                message: `Captured selector "${picked.selector}" + smart fingerprint! Remember to Save Workflow.`,
              },
            }));
          }
        }
      };
      chrome.storage.onChanged.addListener(handleStorageChange);
      return () => chrome.storage.onChanged.removeListener(handleStorageChange);
    }
  }, []);

  const refreshWebTabs = async (): Promise<WebTabInfo[]> => {
    if (typeof chrome === 'undefined' || typeof chrome.tabs?.query !== 'function') return [];
    return new Promise((resolve) => {
      chrome.tabs.query({}, (tabs) => {
        const filtered: WebTabInfo[] = tabs
          .filter(
            (t): t is chrome.tabs.Tab & { id: number; url: string } =>
              typeof t.id === 'number' &&
              typeof t.url === 'string' &&
              (t.url.startsWith('http://') || t.url.startsWith('https://'))
          )
          .sort((a: any, b: any) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
          .map((t: any) => ({
            id: t.id,
            title: t.title || t.url,
            url: t.url,
            windowId: t.windowId,
            active: t.active,
            lastAccessed: t.lastAccessed,
          }));

        setWebTabs(filtered);
        setSelectedTabId((prevId) => {
          if (prevId && filtered.some((t) => t.id === prevId)) return prevId;
          if (activeWorkflow?.targetUrl) {
            try {
              const host = new URL(activeWorkflow.targetUrl).hostname;
              const match = filtered.find((t) => t.url.includes(host));
              if (match) return match.id;
            } catch {}
          }
          return filtered[0]?.id ?? null;
        });

        // Also check recorder status on the first/selected tab
        const targetId = filtered.find((t) => t.id === selectedTabId)?.id ?? filtered[0]?.id;
        if (targetId) {
          chrome.tabs.sendMessage(targetId, { type: 'GET_RECORDER_STATUS' }, (res) => {
            if (!chrome.runtime.lastError && res) {
              setIsRecordingOnTab(!!res.isRecording);
            }
          });
        }

        resolve(filtered);
      });
    });
  };

  const resolveTargetTab = async (): Promise<WebTabInfo | null> => {
    const freshTabs = await refreshWebTabs();
    if (freshTabs.length === 0) return null;
    if (selectedTabId) {
      const exact = freshTabs.find((t) => t.id === selectedTabId);
      if (exact) return exact;
    }
    if (activeWorkflow?.targetUrl) {
      try {
        const host = new URL(activeWorkflow.targetUrl).hostname;
        const hostMatch = freshTabs.find((t) => t.url.includes(host));
        if (hostMatch) return hostMatch;
      } catch {}
    }
    return freshTabs.find((t) => t.active) || freshTabs[0];
  };

  const loadWorkflows = async (selectDefault: boolean = true) => {
    const stored = await storage.get<MacroWorkflow[]>(STORAGE_MACRO_KEY, []);
    const merged = [...stored];
    for (const preset of PRESET_WORKFLOWS) {
      if (!merged.some((w) => w.id === preset.id)) {
        merged.push(preset);
      }
    }
    setWorkflows(merged);

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await storageLocalGet(['autobrow_open_workflow_id']);
      if (res?.autobrow_open_workflow_id) {
        const target = merged.find((w) => w.id === res.autobrow_open_workflow_id);
        storageLocalRemove(['autobrow_open_workflow_id']);
        if (target) {
          setActiveWorkflow(target);
          return;
        }
      }
    }

    if (selectDefault && merged.length > 0) {
      setActiveWorkflow((prev) => merged.find((w) => w.id === prev?.id) || merged[0]);
    }
  };

  const handleSaveWorkflow = async () => {
    const updatedList = workflows.some((w) => w.id === activeWorkflow.id)
      ? workflows.map((w) => (w.id === activeWorkflow.id ? { ...activeWorkflow, updatedAt: Date.now() } : w))
      : [...workflows, { ...activeWorkflow, updatedAt: Date.now() }];

    await storage.set(STORAGE_MACRO_KEY, updatedList);
    setWorkflows(updatedList);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2000);
  };

  const handleCreateNewWorkflow = () => {
    const newWf: MacroWorkflow = {
      id: 'wf_' + Date.now(),
      name: 'New Custom Automation Flow',
      description: 'Enterprise step-by-step browser workflow',
      targetUrl: 'https://example.com',
      runAtUrlMatch: '*://*/*',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      steps: [
        {
          id: 'step_' + Math.random().toString(36).slice(2, 9),
          type: 'click',
          label: 'Click element',
          selector: 'button.submit',
          delayMs: 500,
          options: { clickType: 'left' },
        },
      ],
    };
    const updated = [newWf, ...workflows];
    setWorkflows(updated);
    setActiveWorkflow(newWf);
    storage.set(STORAGE_MACRO_KEY, updated);
  };

  const handleDuplicateWorkflow = () => {
    const duplicated: MacroWorkflow = {
      ...activeWorkflow,
      id: 'wf_' + Date.now(),
      name: `${activeWorkflow.name} (Copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      steps: activeWorkflow.steps.map((s) => ({ ...s, id: 'step_' + Math.random().toString(36).slice(2, 9) })),
    };
    const updated = [duplicated, ...workflows];
    setWorkflows(updated);
    setActiveWorkflow(duplicated);
    storage.set(STORAGE_MACRO_KEY, updated);
  };

  const handleDeleteWorkflow = async (id: string) => {
    if (workflows.length <= 1) {
      alert('You must keep at least one workflow.');
      return;
    }
    const filtered = workflows.filter((w) => w.id !== id);
    setWorkflows(filtered);
    setActiveWorkflow(filtered[0]);
    await storage.set(STORAGE_MACRO_KEY, filtered);
  };

  const handleAddStep = (type: MacroActionType) => {
    const defaultLabels: Record<MacroActionType, string> = {
      click: 'Click element',
      hover: 'Hover over element',
      type: 'Type text into field',
      snapshotFields: 'Fill form snapshot',
      keypress: 'Press Enter key',
      wait: 'Wait for element to appear',
      sleep: 'Pause execution',
      scroll: 'Scroll to element / bottom',
      download: 'Download file from element or URL',
      extract: 'Extract text to variable',
      autofillCV: 'Autofill CV Profile Data',
      dismissOverlays: 'Dismiss popups & banners',
      infiniteScroll: 'Infinite scroll page',
      select: 'Select dropdown option',
      toast: 'Show popup toast alert',
    };

    const newStep: MacroStep = {
      id: 'step_' + Math.random().toString(36).slice(2, 9),
      type,
      label: defaultLabels[type] || `New ${type} step`,
      selector: ['autofillCV', 'sleep', 'dismissOverlays', 'toast'].includes(type) ? undefined : '',
      value: type === 'keypress' ? 'Enter' : type === 'sleep' ? '1000' : '',
      timeoutMs: type === 'wait' ? 10000 : undefined,
      delayMs: 500,
      options: type === 'click' ? { clickType: 'left' } : type === 'keypress' ? { ctrlKey: false } : {},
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

  const handleDuplicateStep = (index: number) => {
    const target = activeWorkflow.steps[index];
    if (!target) return;
    const cloned: MacroStep = {
      ...target,
      id: 'step_' + Math.random().toString(36).slice(2, 9),
      label: `${target.label || target.type} (Copy)`,
    };
    const nextSteps = [...activeWorkflow.steps];
    nextSteps.splice(index + 1, 0, cloned);
    setActiveWorkflow((prev) => ({ ...prev, steps: nextSteps }));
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

  const handleTestStepOnTab = async (step: MacroStep) => {
    setTestingStepId(step.id);
    if (typeof chrome !== 'undefined' && typeof chrome.tabs?.query === 'function') {
      const tab = await resolveTargetTab();
      if (!tab?.id) {
        setTestResults((prev) => ({
          ...prev,
          [step.id]: {
            success: false,
            message: 'No open webpage (http/https) tab found. Open a website tab and click Refresh Tabs.',
          },
        }));
        setTestingStepId(null);
        return;
      }

      chrome.tabs.sendMessage(tab.id, { type: 'EXECUTE_MACRO_STEP', step }, (res) => {
        if (chrome.runtime.lastError) {
          const msg = chrome.runtime.lastError.message || 'Could not connect to target tab.';
          setTestResults((prev) => ({
            ...prev,
            [step.id]: {
              success: false,
              message: msg.includes('Receiving end')
                ? `${msg} — Refresh the target tab once so Autobrow attaches.`
                : msg,
            },
          }));
        } else {
          setTestResults((prev) => ({
            ...prev,
            [step.id]: {
              success: !!res?.success,
              message: res?.message || (res?.success ? 'Step executed successfully.' : 'Execution failed.'),
            },
          }));
        }
        setTestingStepId(null);
      });
    } else {
      setTestResults((prev) => ({
        ...prev,
        [step.id]: { success: true, message: 'Simulated step test (Browser extension context needed for live test).' },
      }));
      setTestingStepId(null);
    }
  };

  const handlePickElementForStep = async (step: MacroStep) => {
    if (typeof chrome === 'undefined' || typeof chrome.tabs?.query !== 'function') return;
    const tab = await resolveTargetTab();
    if (!tab?.id) {
      setTestResults((prev) => ({
        ...prev,
        [step.id]: { success: false, message: 'Open a website (http/https) tab first to pick an element.' },
      }));
      return;
    }

    setPickingStepId(step.id);
    setTestResults((prev) => ({
      ...prev,
      [step.id]: { success: true, message: `Switching to "${tab.title}" — click the target element (or press ESC to cancel).` },
    }));

    chrome.tabs.sendMessage(
      tab.id,
      { type: 'PICK_ELEMENT_FOR_MACRO', stepId: step.id, workflowId: activeWorkflow.id },
      () => {
        if (chrome.runtime.lastError) {
          setPickingStepId(null);
          setTestResults((prev) => ({
            ...prev,
            [step.id]: {
              success: false,
              message: 'Could not open picker on target tab — try refreshing that webpage tab once.',
            },
          }));
        }
      }
    );

    if (tab.windowId) {
      focusWindow(tab.windowId);
    }
    updateTabActive(tab.id);
  };

  const handleToggleRecordingOnTab = async () => {
    if (typeof chrome === 'undefined' || typeof chrome.tabs?.query !== 'function') return;
    const tab = await resolveTargetTab();
    if (!tab?.id) {
      setRunProgress('No open webpage (http/https) tab found to record on.');
      setTimeout(() => setRunProgress(null), 4000);
      return;
    }

    if (!isRecordingOnTab) {
      chrome.tabs.sendMessage(tab.id, { type: 'START_RECORDING_FLOW' }, (res) => {
        if (chrome.runtime.lastError) {
          setRunProgress('Could not start recorder on target tab — refresh the webpage tab first.');
          setTimeout(() => setRunProgress(null), 4000);
          return;
        }
        if (res?.started) {
          setIsRecordingOnTab(true);
          setRunProgress(`🔴 Recording started on "${tab.title}"!`);
          if (tab.windowId) {
            focusWindow(tab.windowId);
          }
          updateTabActive(tab.id!);
        }
      });
    } else {
      chrome.tabs.sendMessage(tab.id, { type: 'STOP_RECORDING_FLOW' }, async (res) => {
        setIsRecordingOnTab(false);
        if (chrome.runtime.lastError) {
          setRunProgress('Error stopping recorder on target tab.');
        } else if (res?.macroWorkflow) {
          const wf: MacroWorkflow = res.macroWorkflow;
          const updated = [wf, ...workflows.filter((w) => w.id !== wf.id)];
          await storage.set(STORAGE_MACRO_KEY, updated);
          setWorkflows(updated);
          setActiveWorkflow(wf);
          setRunProgress(`🎉 Imported recorded workflow "${wf.name}" (${wf.steps.length} steps)!`);
        } else {
          setRunProgress('Recording stopped (no actions captured).');
        }
        setTimeout(() => setRunProgress(null), 4000);
      });
    }
  };

  const handleRunFullWorkflowOnTab = async () => {
    setIsRunningWorkflow(true);
    setRunProgress('Connecting to target web tab...');

    if (typeof chrome !== 'undefined' && typeof chrome.tabs?.query === 'function') {
      const tab = await resolveTargetTab();
      if (!tab?.id) {
        setRunProgress('Error: No open webpage (http/https) tab found.');
        setIsRunningWorkflow(false);
        setTimeout(() => setRunProgress(null), 4000);
        return;
      }

      setRunProgress(`Executing ${activeWorkflow.steps.length} steps on "${tab.title}"...`);
      chrome.tabs.sendMessage(tab.id, { type: 'EXECUTE_MACRO_WORKFLOW', workflow: activeWorkflow }, (res) => {
        if (chrome.runtime.lastError) {
          const msg = chrome.runtime.lastError.message || 'Connection failed';
          setRunProgress(
            msg.includes('Receiving end')
              ? `Failed: ${msg} (Refresh target tab once so Autobrow attaches)`
              : `Failed: ${msg}`
          );
        } else if (res?.success) {
          setRunProgress(`🎉 Completed: ${res.message || 'All steps executed successfully!'}`);
        } else {
          setRunProgress(`⚠ Stopped: ${res?.message || 'Execution error'}`);
        }
        setIsRunningWorkflow(false);
        setTimeout(() => setRunProgress(null), 6000);
      });
    } else {
      setRunProgress('Demo mode: Workflow executed.');
      setIsRunningWorkflow(false);
      setTimeout(() => setRunProgress(null), 3000);
    }
  };

  const handleExportJSON = () => {
    const jsonStr = JSON.stringify(activeWorkflow, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeWorkflow.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_workflow.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string);
        if (imported && Array.isArray(imported.steps)) {
          const newWf: MacroWorkflow = {
            ...imported,
            id: 'wf_' + Date.now(),
            name: imported.name || 'Imported Workflow',
            updatedAt: Date.now(),
          };
          const updated = [newWf, ...workflows];
          setWorkflows(updated);
          setActiveWorkflow(newWf);
          storage.set(STORAGE_MACRO_KEY, updated);
          alert(`Successfully imported "${newWf.name}" with ${newWf.steps.length} steps!`);
        } else {
          alert('Invalid workflow JSON file format.');
        }
      } catch {
        alert('Could not parse JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConvert = () => {
    const userScriptCode = MacroEngine.convertToUserScript(activeWorkflow);
    onConvertToScript(userScriptCode);
  };

  const toggleFingerprint = (stepId: string) => {
    setExpandedFingerprints((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  return (
    <div className="flex flex-col h-full bg-transparent text-slate-900 dark:text-slate-100 select-none min-w-0 max-w-6xl mx-auto">
      {/* Top Banner Header */}
      <div className="ui-view-header !flex-col lg:!flex-row lg:!items-center">
        <div>
          <h1 className="ui-view-title">
            <Workflow className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Macros &amp; Flows</span>
          </h1>
          <p className="ui-view-subtitle">
            Build, test, and run step-by-step browser automations with resilient element fingerprints.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {saveSuccess && (
            <span className="ui-badge-emerald py-1 px-2.5">
              <Check className="w-3.5 h-3.5" /> Saved
            </span>
          )}

          {runProgress && (
            <span className="ui-badge-indigo py-1 px-2.5 max-w-md truncate">
              {isRunningWorkflow && <RefreshCw className="w-3.5 h-3.5 animate-spin flex-shrink-0" />}
              <span className="truncate">{runProgress}</span>
            </span>
          )}

          {/* Target Web Tab Selector */}
          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 shadow-xs max-w-[260px]">
            <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
            <select
              value={selectedTabId ?? ''}
              onChange={(e) => setSelectedTabId(e.target.value ? Number(e.target.value) : null)}
              title="Select open browser tab to test, pick, record, or execute this workflow on"
              className="bg-transparent text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none truncate max-w-[190px]"
            >
              {webTabs.length === 0 ? (
                <option value="">No open web tabs</option>
              ) : (
                webTabs.map((t) => {
                  let host = '';
                  try {
                    host = new URL(t.url).hostname;
                  } catch {}
                  return (
                    <option key={t.id} value={t.id}>
                      {t.title.slice(0, 26)} ({host})
                    </option>
                  );
                })
              )}
            </select>
            <button
              type="button"
              onClick={() => refreshWebTabs()}
              title="Refresh list of open web tabs"
              className="p-0.5 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 flex-shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleRecordingOnTab}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shadow-xs transition-colors border cursor-pointer ${
              isRecordingOnTab
                ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-600 animate-pulse'
                : 'bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30'
            }`}
            title="Start or stop interactive recording directly on the selected webpage tab"
          >
            {isRecordingOnTab ? <Square className="w-3.5 h-3.5 fill-current" /> : <CircleDot className="w-3.5 h-3.5" />}
            <span>{isRecordingOnTab ? 'Stop & Import' : 'Record Tab'}</span>
          </button>

          <button
            type="button"
            onClick={handleRunFullWorkflowOnTab}
            disabled={isRunningWorkflow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-medium shadow-xs transition-colors cursor-pointer"
            title="Execute entire workflow on the selected target browser tab"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>Run on Tab</span>
          </button>

          <button
            type="button"
            onClick={handleConvert}
            className="ui-btn-secondary"
            title="Convert visual workflow to clean userscript code"
          >
            <Code2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>To Script</span>
          </button>

          <button
            type="button"
            onClick={handleCreateNewWorkflow}
            className="ui-btn-secondary"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>New</span>
          </button>

          <button
            type="button"
            onClick={handleDuplicateWorkflow}
            className="ui-btn-secondary"
          >
            <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Copy</span>
          </button>

          <button
            type="button"
            onClick={handleExportJSON}
            className="ui-btn-secondary"
            title="Export workflow definition as JSON"
          >
            <Share2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Export</span>
          </button>

          <label className="ui-btn-secondary">
            <Upload className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Import</span>
            <input type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
          </label>

          <button
            type="button"
            onClick={handleSaveWorkflow}
            className="ui-btn-primary"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
        </div>
      </div>

      {/* Workflow Meta Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 py-3.5 border-b border-slate-200 dark:border-slate-800 text-xs flex-shrink-0 min-w-0">
        <div className="min-w-0">
          <label className="ui-label">Select Workflow</label>
          <div className="flex items-center gap-1.5 min-w-0">
            <select
              value={activeWorkflow.id}
              onChange={(e) => {
                const target = workflows.find((w) => w.id === e.target.value);
                if (target) setActiveWorkflow(target);
              }}
              className="ui-select w-full truncate"
            >
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.steps.length} steps)
                </option>
              ))}
            </select>
            {workflows.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteWorkflow(activeWorkflow.id)}
                title="Delete this workflow"
                className="ui-btn-secondary !p-1.5 hover:!text-rose-600 dark:hover:!text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="min-w-0">
          <label className="ui-label">Workflow Title</label>
          <input
            type="text"
            value={activeWorkflow.name}
            onChange={(e) => setActiveWorkflow((w) => ({ ...w, name: e.target.value }))}
            className="ui-input font-medium"
          />
        </div>

        <div className="min-w-0">
          <label className="ui-label">Target @match Pattern</label>
          <input
            type="text"
            value={activeWorkflow.runAtUrlMatch}
            onChange={(e) => setActiveWorkflow((w) => ({ ...w, runAtUrlMatch: e.target.value }))}
            className="ui-input font-mono"
          />
        </div>

        <div className="min-w-0">
          <label className="ui-label">Description</label>
          <input
            type="text"
            value={activeWorkflow.description}
            onChange={(e) => setActiveWorkflow((w) => ({ ...w, description: e.target.value }))}
            className="ui-input"
          />
        </div>
      </div>

      {/* Main Steps Canvas */}
      <div className="flex-1 overflow-y-auto py-4 space-y-3 min-w-0">
        <div className="flex items-center justify-between pb-1 flex-wrap gap-2">
          <span className="ui-section-label flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Action Steps ({activeWorkflow.steps.length})</span>
          </span>

          {/* Add Step Action Palette */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1 font-medium">+ Add:</span>
            {ACTION_TYPES.map(({ type, label, icon: Icon, badgeColor, description }) => (
              <button
                key={type}
                type="button"
                onClick={() => handleAddStep(type)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium flex items-center gap-1 border transition-colors cursor-pointer ${badgeColor}`}
                title={description}
              >
                <Icon className="w-3 h-3" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {activeWorkflow.steps.map((step, index) => {
          const testResult = testResults[step.id];
          const isTesting = testingStepId === step.id;
          const hasFingerprint = !!step.fingerprint;
          const isFpExpanded = !!expandedFingerprints[step.id];

          return (
            <div
              key={step.id}
              className="p-3.5 ui-card flex flex-col gap-3 transition-colors hover:border-slate-300 dark:hover:border-slate-700 min-w-0"
            >
              <div className="flex flex-col md:flex-row items-start md:items-center gap-3 w-full min-w-0">
                {/* Step Index & Type Select */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-xs tabular-nums flex items-center justify-center font-medium border border-slate-200 dark:border-slate-700">
                    {index + 1}
                  </div>

                  <select
                    value={step.type}
                    onChange={(e) => handleUpdateStep(step.id, { type: e.target.value as MacroActionType })}
                    className="ui-select font-mono text-indigo-600 dark:text-indigo-300 cursor-pointer"
                  >
                    {ACTION_TYPES.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.label} ({t.type})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Dynamic Step Configuration Fields */}
                <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2 w-full min-w-0">
                  {/* Step Label / Intent */}
                  <div className="min-w-0 w-full">
                    <input
                      type="text"
                      placeholder="Step description / comment"
                      value={step.label || ''}
                      onChange={(e) => handleUpdateStep(step.id, { label: e.target.value })}
                      className="ui-input"
                    />
                  </div>

                  {/* CSS Selector input + Live Picker (for steps that operate on elements) */}
                  {!['sleep', 'autofillCV', 'dismissOverlays', 'toast'].includes(step.type) && (
                    <div className="flex items-center gap-1.5 min-w-0 w-full">
                      <input
                        type="text"
                        placeholder="CSS Selector (e.g. button#submit)"
                        value={step.selector || ''}
                        onChange={(e) => handleUpdateStep(step.id, { selector: e.target.value })}
                        className="ui-input flex-1 min-w-0 font-mono truncate"
                      />
                      <button
                        type="button"
                        onClick={() => handlePickElementForStep(step)}
                        title="Pick element & capture smart fingerprint from the selected webpage tab"
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 flex-shrink-0 transition-colors cursor-pointer ${
                          pickingStepId === step.id
                            ? 'bg-purple-600 text-white border-purple-600 animate-pulse'
                            : 'bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-500/15 text-purple-700 dark:text-purple-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        <Crosshair className="w-3 h-3" />
                        <span>Pick</span>
                      </button>
                    </div>
                  )}

                  {/* Native Action Options */}
                  {step.type === 'click' && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={step.options?.clickType || 'left'}
                        onChange={(e) =>
                          handleUpdateStep(step.id, {
                            options: { ...step.options, clickType: e.target.value as any },
                          })
                        }
                        className="ui-select w-full"
                      >
                        <option value="left">Left Click</option>
                        <option value="right">Right Click (Context Menu)</option>
                        <option value="double">Double Click</option>
                      </select>
                    </div>
                  )}

                  {step.type === 'hover' && (
                    <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
                      <span>Coords: {step.options?.coords ? `(${step.options.coords.x}, ${step.options.coords.y})` : 'Element Center'}</span>
                    </div>
                  )}

                  {step.type === 'type' && (
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="text"
                        placeholder="Text to type into element"
                        value={step.value || ''}
                        onChange={(e) => handleUpdateStep(step.id, { value: e.target.value })}
                        className="ui-input flex-1 min-w-0"
                      />
                      <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 font-medium flex-shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={step.options?.clearFirst !== false}
                          onChange={(e) =>
                            handleUpdateStep(step.id, {
                              options: { ...step.options, clearFirst: e.target.checked },
                            })
                          }
                          className="accent-indigo-600 rounded cursor-pointer"
                        />
                        <span>Clear</span>
                      </label>
                    </div>
                  )}

                  {step.type === 'keypress' && (
                    <div className="flex items-center gap-2 min-w-0">
                      <select
                        value={step.value || 'Enter'}
                        onChange={(e) => handleUpdateStep(step.id, { value: e.target.value })}
                        className="ui-select font-mono min-w-0"
                      >
                        <option value="Enter">Enter</option>
                        <option value="Tab">Tab</option>
                        <option value="Escape">Escape</option>
                        <option value="Space">Space</option>
                        <option value="ArrowDown">Arrow Down</option>
                        <option value="ArrowUp">Arrow Up</option>
                        <option value="Backspace">Backspace</option>
                      </select>
                      <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 flex-shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!step.options?.ctrlKey}
                          onChange={(e) =>
                            handleUpdateStep(step.id, {
                              options: { ...step.options, ctrlKey: e.target.checked },
                            })
                          }
                          className="accent-indigo-600 rounded cursor-pointer"
                        />
                        <span>Ctrl</span>
                      </label>
                      <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 flex-shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!step.options?.shiftKey}
                          onChange={(e) =>
                            handleUpdateStep(step.id, {
                              options: { ...step.options, shiftKey: e.target.checked },
                            })
                          }
                          className="accent-indigo-600 rounded cursor-pointer"
                        />
                        <span>Shift</span>
                      </label>
                    </div>
                  )}

                  {step.type === 'scroll' && (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <select
                        value={step.options?.scrollType || (step.selector ? 'element' : 'window')}
                        onChange={(e) =>
                          handleUpdateStep(step.id, {
                            options: { ...step.options, scrollType: e.target.value as any },
                          })
                        }
                        className="ui-select w-full min-w-0"
                      >
                        <option value="bottom">Scroll to Bottom</option>
                        <option value="top">Scroll to Top</option>
                        <option value="element">Scroll into View</option>
                      </select>
                    </div>
                  )}

                  {step.type === 'extract' && (
                    <input
                      type="text"
                      placeholder="Variable name (e.g. price)"
                      value={step.options?.variableName || step.value || ''}
                      onChange={(e) =>
                        handleUpdateStep(step.id, {
                          value: e.target.value,
                          options: { ...step.options, variableName: e.target.value },
                        })
                      }
                      className="ui-input font-mono"
                    />
                  )}

                  {step.type === 'toast' && (
                    <input
                      type="text"
                      placeholder="Toast message text"
                      value={step.value || ''}
                      onChange={(e) => handleUpdateStep(step.id, { value: e.target.value })}
                      className="ui-input"
                    />
                  )}

                  {step.type === 'snapshotFields' && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1">
                      <span>{Object.keys(step.options?.fields || {}).length} fields captured</span>
                    </div>
                  )}
                </div>

                {/* Delay & Timeout Adjuster */}
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <div className="flex items-center gap-1" title="Pause duration before executing next step">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="number"
                      min={0}
                      max={60000}
                      step={100}
                      value={step.delayMs ?? 500}
                      onChange={(e) => handleUpdateStep(step.id, { delayMs: parseInt(e.target.value, 10) || 0 })}
                      className="ui-input !w-16 !px-1.5 !py-1 font-mono text-center tabular-nums"
                    />
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">ms</span>
                  </div>

                  {/* Test Step Live Button */}
                  <button
                    type="button"
                    onClick={() => handleTestStepOnTab(step)}
                    disabled={isTesting}
                    title="Test this single step live on the active tab"
                    className="p-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 rounded-md border border-indigo-200 dark:border-indigo-500/30 transition-colors cursor-pointer"
                  >
                    {isTesting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Target className="w-3.5 h-3.5" />}
                  </button>

                  {/* Fingerprint Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleFingerprint(step.id)}
                    title={hasFingerprint ? 'View resilient element fingerprint' : 'Inspect element fingerprint'}
                    className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                      hasFingerprint
                        ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30'
                        : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>

                  {/* Reorder / Duplicate / Delete */}
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleMoveStep(index, 'up')}
                      disabled={index === 0}
                      className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white disabled:opacity-30 rounded cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveStep(index, 'down')}
                      disabled={index === activeWorkflow.steps.length - 1}
                      className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white disabled:opacity-30 rounded cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateStep(index)}
                      className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded cursor-pointer"
                      title="Duplicate step"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStep(step.id)}
                      className="p-1 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 rounded cursor-pointer"
                      title="Delete step"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Test Outcome Banner */}
              {testResult && (
                <div
                  className={`px-3 py-1.5 rounded-lg text-xs flex items-center justify-between border ${
                    testResult.success
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30'
                      : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    {testResult.success ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />}
                    <span>{testResult.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setTestResults((prev) => {
                        const copy = { ...prev };
                        delete copy[step.id];
                        return copy;
                      })
                    }
                    className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 text-[11px] underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Resilient Element Fingerprint Drawer */}
              {isFpExpanded && (
                <div className="p-3 bg-indigo-50/50 dark:bg-indigo-500/10 rounded-lg border border-indigo-200 dark:border-indigo-500/25 text-xs space-y-2">
                  <div className="flex items-center justify-between font-semibold text-indigo-800 dark:text-indigo-300 text-[11px] uppercase tracking-wider">
                    <span>Resilient Element Fingerprint</span>
                    <span className="font-normal normal-case text-slate-500 dark:text-slate-400">Matches even when classes or positions shift</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Tag</span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{step.fingerprint?.tagName || 'auto'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">ID / TestID</span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{step.fingerprint?.id || step.fingerprint?.testId || 'none'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Text Content</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate block">{step.fingerprint?.textContent || 'none'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Computed Color</span>
                      <div className="flex items-center gap-1.5">
                        {step.fingerprint?.color && (
                          <div className="w-3 h-3 rounded-full border border-slate-400" style={{ backgroundColor: step.fingerprint.color }} />
                        )}
                        <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200">{step.fingerprint?.color || 'default'}</span>
                      </div>
                    </div>
                  </div>
                  {step.fingerprint?.bounding && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      Relative Viewport: X {Math.round(step.fingerprint.bounding.relX * 100)}%, Y {Math.round(step.fingerprint.bounding.relY * 100)}%
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
