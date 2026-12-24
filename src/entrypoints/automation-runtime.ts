import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { UserScript } from '../types/script';
import {
  createAutobrowHelper,
  FormAutomationEngine,
  ElementPicker,
  MutationWatcherEngine,
  StealthEngine,
} from '../utils/automation-helpers';
import { MacroEngine } from '../utils/automation-modules/macro-engine';
import {
  extractMacroStepsFromRecordedCode,
  isRecordedFlowScript,
} from '../utils/recorded-script-runner';
import { sendRuntimeMessage, storageLocalSet } from '../utils/webext';

function executeUserScriptInPage(script: UserScript): void {
  try {
    const lowerName = (script.name || '').toLowerCase();
    if (script.id === 'script-cv-autofill' || lowerName.includes('cv') || lowerName.includes('autofill')) {
      sendRuntimeMessage({ type: 'GET_CV_PROFILE' }).then((res) => {
        if (res?.profile) FormAutomationEngine.autofill(res.profile);
      });
      return;
    }

    if (
      script.id === 'script-chatgpt-excel-batch' ||
      lowerName.includes('excel') ||
      (script.code || '').includes('autobrow-excel-hud')
    ) {
      sendRuntimeMessage({ type: 'INJECT_EXCEL_HUD', action: 'mount_manual' });
      return;
    }

    if (isRecordedFlowScript(script)) {
      const steps =
        Array.isArray(script.recordedSteps) && script.recordedSteps.length > 0
          ? script.recordedSteps
          : extractMacroStepsFromRecordedCode(script.code || '');
      if (steps.length === 0) {
        sendRuntimeMessage({
          type: 'LOG_MESSAGE',
          log: {
            scriptId: script.id,
            scriptName: script.name,
            level: 'warn',
            message: 'Recorded flow has no executable steps.',
            timestamp: Date.now(),
            url: window.location.href,
          },
        });
        return;
      }
      const helper = createAutobrowHelper(script.id, (msg) => sendRuntimeMessage(msg));
      MacroEngine.executeWorkflow(
        {
          id: script.macroWorkflowId || script.id,
          name: script.name,
          description: script.description || 'Recorded Automation Flow',
          targetUrl: window.location.href,
          runAtUrlMatch: script.matches?.[0] || window.location.href,
          steps,
          createdAt: script.createdAt || Date.now(),
          updatedAt: script.updatedAt || Date.now(),
        },
        helper
      )
        .then((res) => {
          helper.toast(
            res.success
              ? `Recorded flow completed (${res.executedSteps}/${res.totalSteps})`
              : `Recorded flow stopped: ${res.message}`,
            2500
          );
          sendRuntimeMessage({
            type: 'LOG_MESSAGE',
            log: {
              scriptId: script.id,
              scriptName: script.name,
              level: res.success ? 'info' : 'warn',
              message: res.message || `Executed ${res.executedSteps}/${res.totalSteps} step(s)`,
              timestamp: Date.now(),
              url: window.location.href,
            },
          });
        })
        .catch((err: any) => {
          sendRuntimeMessage({
            type: 'LOG_MESSAGE',
            log: {
              scriptId: script.id,
              scriptName: script.name,
              level: 'error',
              message: err?.message || String(err),
              timestamp: Date.now(),
              url: window.location.href,
            },
          });
        });
      return;
    }

    console.info(
      `[Autobrow] Custom JS userscript "${script.name}" executes via native chrome.userScripts API without dynamic eval/new Function.`
    );

    sendRuntimeMessage({
      type: 'LOG_MESSAGE',
      log: {
        scriptId: script.id,
        scriptName: script.name,
        level: 'info',
        message: `Script dispatched natively (${script.runAt})`,
        timestamp: Date.now(),
        url: window.location.href,
      },
    });
  } catch (err: any) {
    console.error(`[Autobrow] Failed to execute script "${script.name}":`, err);
    sendRuntimeMessage({
      type: 'LOG_MESSAGE',
      log: {
        scriptId: script.id,
        scriptName: script.name,
        level: 'error',
        message: err?.message || String(err),
        timestamp: Date.now(),
        url: window.location.href,
      },
    });
  }
}

export default defineUnlistedScript(() => {
  const w = window as any;
  if (!w.__autobrowAutomationBridge) {
    w.__autobrowAutomationBridge = {
      applyStealth: () => StealthEngine.applyStealth(),
      startElementPicker: () => new ElementPicker().start(),
      pickElementForMacro: async (
        stepId: string,
        workflowId: string,
        getRecorder: () => Promise<any>
      ) => {
        const picker = new ElementPicker();
        const picked = await picker.startWithElement();
        if (!picked) {
          return { cancelled: true };
        }
        const rec = await getRecorder();
        const fingerprint = rec?.captureFingerprint ? rec.captureFingerprint(picked.element) : undefined;
        const label =
          picked.element.textContent?.trim().slice(0, 32) ||
          picked.element.getAttribute('aria-label') ||
          picked.element.tagName.toLowerCase();
        const payload = {
          stepId,
          workflowId,
          selector: picked.selector,
          fingerprint,
          coords: picked.coords,
          label,
          timestamp: Date.now(),
        };
        await storageLocalSet({ autobrow_picked_macro_element: payload });
        const helper = createAutobrowHelper('macro_picker', (msg) => sendRuntimeMessage(msg));
        helper.toast(`🎯 Captured: ${picked.selector}`, 2500);
        return { success: true, ...payload };
      },
      executeAutofillNow: async () => {
        const res = await sendRuntimeMessage({ type: 'GET_CV_PROFILE' });
        if (res?.profile) {
          return { report: FormAutomationEngine.autofill(res.profile) };
        }
        return { error: 'No profile found' };
      },
      dismissOverlaysNow: () => MutationWatcherEngine.dismissOverlays(),
      executeMacroStep: (step: any) => {
        const helper = createAutobrowHelper('macro_test', (msg) => sendRuntimeMessage(msg));
        return MacroEngine.executeStep(step, helper);
      },
      executeMacroWorkflow: (workflow: any) => {
        const helper = createAutobrowHelper('macro_runner', (msg) => sendRuntimeMessage(msg));
        return MacroEngine.executeWorkflow(workflow, helper);
      },
      executeUserScript: (script: UserScript) => executeUserScriptInPage(script),
    };
  }
});
