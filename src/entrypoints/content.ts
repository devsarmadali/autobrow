import { defineContentScript } from 'wxt/utils/define-content-script';
import { UserScript } from '../types/script';
import { createGMBridge } from '../utils/gm-bridge';
import { createAutobrowHelper, FormAutomationEngine, ElementPicker, MutationWatcherEngine, StealthEngine } from '../utils/automation-helpers';
import { ActionRecorderEngine } from '../utils/automation-modules/action-recorder';
import { deepFreeze } from '../utils/security';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  main() {
    initContentScript();
    listenForExtensionEvents();
  },
});

function listenForExtensionEvents() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'APPLY_STEALTH') {
      const result = StealthEngine.applyStealth();
      sendResponse(result);
      return false;
    }

    if (message.type === 'START_ELEMENT_PICKER') {
      const picker = new ElementPicker();
      picker.start().then((selector) => {
        sendResponse({ selector });
      });
      return true;
    }

    if (message.type === 'EXECUTE_AUTOFILL_NOW') {
      chrome.runtime.sendMessage({ type: 'GET_CV_PROFILE' }).then((res) => {
        if (res?.profile) {
          const report = FormAutomationEngine.autofill(res.profile);
          sendResponse({ report });
        } else {
          sendResponse({ error: 'No profile found' });
        }
      });
      return true;
    }

    if (message.type === 'DISMISS_OVERLAYS_NOW') {
      const result = MutationWatcherEngine.dismissOverlays();
      sendResponse(result);
      return false;
    }

    if (message.type === 'START_RECORDING_FLOW') {
      const started = ActionRecorderEngine.start({
        showFloatingControl: true,
      });
      sendResponse({ started });
      return false;
    }

    if (message.type === 'STOP_RECORDING_FLOW') {
      const actions = ActionRecorderEngine.stop();
      const code = ActionRecorderEngine.generateUserScript(actions, {
        targetUrl: window.location.href,
        scriptName: (document.title || 'Recorded Flow').slice(0, 35) + ' Flow',
      });
      sendResponse({ actions, code });
      return false;
    }

    if (message.type === 'GET_RECORDER_STATUS') {
      sendResponse({
        isRecording: ActionRecorderEngine.isCurrentlyRecording(),
        actionsCount: ActionRecorderEngine.getActions().length,
      });
      return false;
    }
  });
}

async function initContentScript() {
  // Only run on standard web pages (http / https)
  if (!window.location.protocol.startsWith('http')) {
    return;
  }

  const currentUrl = window.location.href;

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'GET_SCRIPTS_FOR_URL',
      url: currentUrl,
    });

    if (!response || !response.scripts || response.scripts.length === 0) {
      return;
    }

    const scripts: UserScript[] = response.scripts;

    // Group scripts by run-at stage
    const startScripts = scripts.filter((s) => s.runAt === 'document-start');
    const bodyScripts = scripts.filter((s) => s.runAt === 'document-body');
    const endScripts = scripts.filter((s) => s.runAt === 'document-end');
    const idleScripts = scripts.filter((s) => s.runAt === 'document-idle' || !s.runAt);

    // 1. Execute document-start scripts immediately
    for (const script of startScripts) {
      executeScript(script);
    }

    // 2. Execute document-body scripts once <body> exists
    if (bodyScripts.length > 0) {
      waitForBody(() => {
        for (const script of bodyScripts) {
          executeScript(script);
        }
      });
    }

    // 3. Execute document-end scripts on DOMContentLoaded
    if (endScripts.length > 0) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
          for (const script of endScripts) {
            executeScript(script);
          }
        }, { once: true });
      } else {
        for (const script of endScripts) {
          executeScript(script);
        }
      }
    }

    // 4. Execute document-idle scripts on window load or idle callback
    if (idleScripts.length > 0) {
      const runIdle = () => {
        for (const script of idleScripts) {
          executeScript(script);
        }
      };

      if (document.readyState === 'complete') {
        if ('requestIdleCallback' in window) {
          (window as any).requestIdleCallback(runIdle);
        } else {
          setTimeout(runIdle, 50);
        }
      } else {
        window.addEventListener('load', () => {
          if ('requestIdleCallback' in window) {
            (window as any).requestIdleCallback(runIdle);
          } else {
            setTimeout(runIdle, 50);
          }
        }, { once: true });
      }
    }
  } catch (err) {
    console.debug('[Autobrow] Script initialization skipped or blocked:', err);
  }
}

function waitForBody(callback: () => void) {
  if (document.body) {
    callback();
    return;
  }
  const observer = new MutationObserver(() => {
    if (document.body) {
      observer.disconnect();
      callback();
    }
  });
  observer.observe(document.documentElement, { childList: true });
}

function executeScript(script: UserScript) {
  try {
    const sendMessage = (msg: any) => chrome.runtime.sendMessage(msg);

    // Instantiate and recursively freeze bridges to prevent cyber tampering or prototype poisoning
    const gm = deepFreeze(createGMBridge(script, sendMessage));
    const autobrow = deepFreeze(createAutobrowHelper(script.id, sendMessage));

    const contextKeys = [
      'autobrow',
      'GM',
      'GM_info',
      'GM_setValue',
      'GM_getValue',
      'GM_deleteValue',
      'GM_listValues',
      'GM_addStyle',
      'GM_xmlhttpRequest',
      'GM_notification',
      'GM_setClipboard',
      'GM_openInTab',
      'GM_download',
      'GM_log',
    ];

    const contextValues = [
      autobrow,
      gm.GM,
      gm.GM_info,
      gm.GM_setValue,
      gm.GM_getValue,
      gm.GM_deleteValue,
      gm.GM_listValues,
      gm.GM_addStyle,
      gm.GM_xmlhttpRequest,
      gm.GM_notification,
      gm.GM_setClipboard,
      gm.GM_openInTab,
      gm.GM_download,
      gm.GM_log,
    ];

    let runner: Function;
    try {
      runner = new Function(
        ...contextKeys,
        `try {\n${script.code}\n} catch (err) {\n  console.error('[Autobrow: ${script.name.replace(/['"\\]/g, '')}] Error:', err);\n}`
      );
    } catch (evalErr: any) {
      // Gracefully catch Content Security Policy (CSP) dynamic code evaluation restrictions
      if (
        evalErr instanceof EvalError ||
        evalErr?.name === 'EvalError' ||
        String(evalErr).includes('Content Security Policy') ||
        String(evalErr).includes('unsafe-eval')
      ) {
        console.debug(
          `[Autobrow] Script "${script.name}" skipped on ${window.location.hostname}: host CSP forbids dynamic code evaluation (unsafe-eval).`
        );
        return;
      }
      throw evalErr;
    }

    runner.apply(window, contextValues);

    chrome.runtime.sendMessage({
      type: 'LOG_MESSAGE',
      log: {
        scriptId: script.id,
        scriptName: script.name,
        level: 'info',
        message: `Script executed (${script.runAt})`,
        timestamp: Date.now(),
        url: window.location.href,
      },
    }).catch(() => {});
  } catch (err: any) {
    if (
      err instanceof EvalError ||
      err?.name === 'EvalError' ||
      String(err).includes('Content Security Policy') ||
      String(err).includes('unsafe-eval')
    ) {
      console.debug(
        `[Autobrow] Script "${script.name}" skipped on ${window.location.hostname}: host CSP forbids dynamic code evaluation.`
      );
      return;
    }

    console.error(`[Autobrow] Failed to execute script "${script.name}":`, err);
    chrome.runtime.sendMessage({
      type: 'LOG_MESSAGE',
      log: {
        scriptId: script.id,
        scriptName: script.name,
        level: 'error',
        message: err?.message || String(err),
        timestamp: Date.now(),
        url: window.location.href,
      },
    }).catch(() => {});
  }
}
