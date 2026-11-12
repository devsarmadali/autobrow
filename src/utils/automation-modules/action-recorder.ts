/**
 * Visual Action Recorder & Script Synthesizer Module for Autobrow.
 * Captures user interactions (clicks, typing, dropdown selects, scrolls, keypresses)
 * on any live website and synthesizes clean, robust, and commented Autobrow userscript
 * code or Macro workflows with human delays and resilient CSS selectors.
 */

import { FormAutomationEngine } from './form-engine';
import { MacroWorkflow, MacroStep } from './macro-engine';

export type ActionType = 'click' | 'type' | 'select' | 'scroll' | 'navigate' | 'wait' | 'keypress';

export interface RecordedAction {
  id: string;
  type: ActionType;
  selector: string;
  value?: string;
  key?: string;
  timestamp: number;
  delayFromPreviousMs: number;
  elementInfo?: {
    tagName: string;
    text?: string;
    placeholder?: string;
    inputType?: string;
    href?: string;
  };
}

export interface ActionRecorderConfig {
  captureClicks?: boolean;
  captureTyping?: boolean;
  captureSelects?: boolean;
  captureScrolls?: boolean;
  minScrollDelta?: number;
  humanizeDelays?: boolean;
  showFloatingControl?: boolean;
  onActionCaptured?: (action: RecordedAction) => void;
  onFinish?: (scriptCode: string, actions: RecordedAction[]) => void;
}

export class ActionRecorderEngine {
  private static isRecording = false;
  private static isPaused = false;
  private static actions: RecordedAction[] = [];
  private static startTime = 0;
  private static lastActionTime = 0;
  private static config: ActionRecorderConfig = {};

  // DOM Elements
  private static controlHost: HTMLElement | null = null;
  private static shadowRoot: ShadowRoot | null = null;
  private static timerInterval: any = null;

  // Typing debounce buffer
  private static typingTimeout: any = null;
  private static currentTypingAction: RecordedAction | null = null;

  /**
   * Starts recording user actions on the current webpage.
   */
  static start(config: ActionRecorderConfig = {}): boolean {
    if (this.isRecording) return false;

    this.isRecording = true;
    this.isPaused = false;
    this.actions = [];
    this.startTime = Date.now();
    this.lastActionTime = this.startTime;
    this.config = {
      captureClicks: true,
      captureTyping: true,
      captureSelects: true,
      captureScrolls: true,
      minScrollDelta: 250,
      humanizeDelays: true,
      showFloatingControl: true,
      ...config,
    };

    this.bindDOMEvents();

    if (this.config.showFloatingControl !== false && typeof document !== 'undefined') {
      this.createFloatingControl();
    }

    // Capture initial page state / navigation
    if (typeof window !== 'undefined' && window.location) {
      const pageHref = window.location.href || 'https://example.com';
      this.recordAction({
        id: 'act_' + Date.now() + '_0',
        type: 'navigate',
        selector: 'window',
        value: pageHref,
        timestamp: Date.now(),
        delayFromPreviousMs: 0,
        elementInfo: {
          tagName: 'window',
          href: pageHref,
          text: (typeof document !== 'undefined' ? document.title : '') || 'Page Load',
        },
      });
    }

    return true;
  }

  /**
   * Pauses action recording without destroying state or UI.
   */
  static pause(): void {
    if (!this.isRecording) return;
    this.flushTypingBuffer();
    this.isPaused = true;
    this.updateControlUI();
  }

  /**
   * Resumes action recording.
   */
  static resume(): void {
    if (!this.isRecording) return;
    this.isPaused = false;
    this.lastActionTime = Date.now();
    this.updateControlUI();
  }

  /**
   * Stops recording, tears down UI & listeners, and returns captured actions.
   */
  static stop(): RecordedAction[] {
    if (!this.isRecording) return [...this.actions];

    this.flushTypingBuffer();
    this.isRecording = false;
    this.isPaused = false;

    this.unbindDOMEvents();
    this.removeFloatingControl();

    const finalActions = [...this.actions];

    if (this.config.onFinish && finalActions.length > 0) {
      const code = this.generateUserScript(finalActions);
      this.config.onFinish(code, finalActions);
    }

    return finalActions;
  }

  /**
   * Checks if recording is currently active.
   */
  static isCurrentlyRecording(): boolean {
    return this.isRecording;
  }

  /**
   * Returns current list of recorded actions.
   */
  static getActions(): RecordedAction[] {
    return [...this.actions];
  }

  /**
   * Records a manual wait / pause action into the sequence.
   */
  static addWait(durationMs: number = 2000): void {
    if (!this.isRecording) return;
    this.flushTypingBuffer();

    const now = Date.now();
    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'wait',
      selector: 'window',
      value: String(durationMs),
      timestamp: now,
      delayFromPreviousMs: Math.max(100, now - this.lastActionTime),
      elementInfo: {
        tagName: 'timer',
        text: `Wait ${durationMs}ms`,
      },
    };

    this.recordAction(action);
  }

  /**
   * Synthesizes clean, runnable Autobrow userscript source code from recorded actions.
   */
  static generateUserScript(
    actions: RecordedAction[],
    options: {
      scriptName?: string;
      targetUrl?: string;
      version?: string;
    } = {}
  ): string {
    const currentLoc = (typeof window !== 'undefined' && window.location?.href) ? window.location.href : 'https://example.com/*';
    const targetUrl = options.targetUrl || currentLoc;
    let originMatch = '*://*/*';
    try {
      const parsed = new URL(targetUrl);
      originMatch = `${parsed.protocol}//${parsed.hostname}/*`;
    } catch {
      originMatch = targetUrl;
    }

    const scriptName = options.scriptName || 'Recorded Automation Flow';
    const lines: string[] = [];

    // Header metadata
    lines.push('// ==UserScript==');
    lines.push(`// @name         ${scriptName}`);
    lines.push('// @namespace    autobrow.recorded');
    lines.push(`// @version      ${options.version || '1.0.0'}`);
    lines.push(`// @description  Automated user flow recorded on ${new Date().toLocaleDateString()}`);
    lines.push(`// @match        ${originMatch}`);
    lines.push('// @run-at       document-idle');
    lines.push('// @grant        GM_log');
    lines.push('// @grant        GM_notification');
    lines.push('// ==/UserScript==');
    lines.push('');
    lines.push('(async function() {');
    lines.push("  'use strict';");
    lines.push("  GM_log('[Autobrow] Starting recorded flow execution: " + scriptName + "');");
    lines.push('');

    // Step comments and code execution
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      const stepNum = i + 1;

      // Insert reasonable delay based on recorded timing
      if (i > 0 && action.delayFromPreviousMs > 150) {
        const cappedDelay = Math.min(Math.max(action.delayFromPreviousMs, 300), 3000);
        lines.push(`  // Natural pause`);
        lines.push(`  await autobrow.sleep(${cappedDelay});`);
      }

      switch (action.type) {
        case 'click': {
          const desc = action.elementInfo?.text ? ` (${action.elementInfo.text.slice(0, 30).trim()})` : '';
          lines.push(`  // Step ${stepNum}: Click "${action.selector}"${desc}`);
          lines.push(`  await autobrow.waitFor('${this.escapeSelector(action.selector)}');`);
          lines.push(`  await autobrow.humanClick('${this.escapeSelector(action.selector)}');`);
          break;
        }

        case 'type': {
          const valEscaped = (action.value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
          lines.push(`  // Step ${stepNum}: Type into "${action.selector}"`);
          lines.push(`  await autobrow.waitFor('${this.escapeSelector(action.selector)}');`);
          lines.push(`  await autobrow.humanType('${this.escapeSelector(action.selector)}', '${valEscaped}');`);
          break;
        }

        case 'select': {
          const valEscaped = (action.value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
          lines.push(`  // Step ${stepNum}: Select option "${valEscaped}" in "${action.selector}"`);
          lines.push(`  await autobrow.waitFor('${this.escapeSelector(action.selector)}');`);
          lines.push(`  autobrow.select('${this.escapeSelector(action.selector)}', '${valEscaped}');`);
          break;
        }

        case 'scroll': {
          const scrollY = action.value || '500';
          lines.push(`  // Step ${stepNum}: Scroll page`);
          lines.push(`  window.scrollBy({ top: ${scrollY}, behavior: 'smooth' });`);
          break;
        }

        case 'wait': {
          const waitMs = action.value || '2000';
          lines.push(`  // Step ${stepNum}: Explicit wait`);
          lines.push(`  await autobrow.sleep(${waitMs});`);
          break;
        }

        case 'keypress': {
          if (action.key === 'Enter') {
            lines.push(`  // Step ${stepNum}: Press Enter on "${action.selector}"`);
            lines.push(`  const el_${i} = document.querySelector('${this.escapeSelector(action.selector)}');`);
            lines.push(`  if (el_${i}) {`);
            lines.push(`    el_${i}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));`);
            lines.push(`    el_${i}.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));`);
            lines.push(`  }`);
          }
          break;
        }

        case 'navigate': {
          // Navigations at the beginning can be verified with location checks
          if (i === 0) {
            lines.push(`  // Verification: Ensure target host`);
            lines.push(`  GM_log('[Autobrow] Flow calibrated for URL: ' + window.location.href);`);
          }
          break;
        }
      }
      lines.push('');
    }

    lines.push("  GM_log('[Autobrow] Flow execution finished successfully.');");
    lines.push('})();');

    return lines.join('\n');
  }

  /**
   * Translates recorded actions into an Autobrow visual MacroWorkflow object.
   */
  static generateMacroWorkflow(
    actions: RecordedAction[],
    options: { name?: string; description?: string; targetUrl?: string } = {}
  ): MacroWorkflow {
    const steps: MacroStep[] = [];
    const currentLoc = (typeof window !== 'undefined' && window.location?.href) ? window.location.href : 'https://example.com';
    const targetUrl = options.targetUrl || currentLoc;
    let runAtUrlMatch = '<all_urls>';
    try {
      const parsed = new URL(targetUrl);
      runAtUrlMatch = `${parsed.protocol}//${parsed.hostname}/*`;
    } catch {
      runAtUrlMatch = targetUrl;
    }

    for (const act of actions) {
      if (act.type === 'click') {
        steps.push({
          id: 'step_' + Math.random().toString(36).slice(2, 9),
          type: 'click',
          selector: act.selector,
          label: `Click ${act.selector}`,
        });
      } else if (act.type === 'type') {
        steps.push({
          id: 'step_' + Math.random().toString(36).slice(2, 9),
          type: 'type',
          selector: act.selector,
          value: act.value || '',
          label: `Type into ${act.selector}`,
        });
      } else if (act.type === 'select') {
        steps.push({
          id: 'step_' + Math.random().toString(36).slice(2, 9),
          type: 'select',
          selector: act.selector,
          value: act.value || '',
          label: `Select option in ${act.selector}`,
        });
      } else if (act.type === 'wait') {
        steps.push({
          id: 'step_' + Math.random().toString(36).slice(2, 9),
          type: 'wait',
          value: act.value || '1000',
          label: `Wait ${act.value || 1000}ms`,
        });
      } else if (act.type === 'scroll') {
        steps.push({
          id: 'step_' + Math.random().toString(36).slice(2, 9),
          type: 'scroll',
          value: act.value || '500',
          label: 'Scroll window',
        });
      }
    }

    return {
      id: 'macro_' + Date.now(),
      name: options.name || 'Recorded Macro Flow',
      description: options.description || `Generated from ${actions.length} recorded actions`,
      targetUrl,
      runAtUrlMatch,
      steps,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  // --- Private Event Handlers & DOM Listeners ---

  private static bindDOMEvents() {
    if (typeof document === 'undefined') return;
    document.addEventListener('click', this.handleClick, true);
    document.addEventListener('input', this.handleInput, true);
    document.addEventListener('change', this.handleChange, true);
    document.addEventListener('keydown', this.handleKeyDown, true);
  }

  private static unbindDOMEvents() {
    if (typeof document === 'undefined') return;
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('input', this.handleInput, true);
    document.removeEventListener('change', this.handleChange, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);
  }

  private static handleClick = (e: MouseEvent) => {
    if (!this.isRecording || this.isPaused) return;

    const target = e.target as HTMLElement;
    if (!target || this.isWidgetElement(target)) return;

    this.flushTypingBuffer();

    const selector = this.computeSelector(target);
    const now = Date.now();

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'click',
      selector,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        text: target.innerText?.trim()?.slice(0, 40),
        inputType: (target as HTMLInputElement).type,
        href: (target as HTMLAnchorElement).href,
      },
    };

    this.highlightElement(target);
    this.recordAction(action);
  };

  private static handleInput = (e: Event) => {
    if (!this.isRecording || this.isPaused) return;

    const target = e.target as HTMLInputElement | HTMLTextAreaElement;
    if (!target || this.isWidgetElement(target)) return;

    // We debounce typing inputs so sequential characters aggregate into a single string
    clearTimeout(this.typingTimeout);
    const selector = this.computeSelector(target);
    const now = Date.now();

    this.currentTypingAction = {
      id: this.currentTypingAction?.id || 'act_' + now + '_' + this.actions.length,
      type: 'type',
      selector,
      value: target.value,
      timestamp: now,
      delayFromPreviousMs: this.currentTypingAction?.delayFromPreviousMs ?? Math.max(50, now - this.lastActionTime),
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        placeholder: target.placeholder,
        inputType: target.type,
      },
    };

    this.typingTimeout = setTimeout(() => {
      this.flushTypingBuffer();
    }, 750);
  };

  private static handleChange = (e: Event) => {
    if (!this.isRecording || this.isPaused) return;

    const target = e.target as HTMLElement;
    if (!target || this.isWidgetElement(target)) return;

    if (target instanceof HTMLSelectElement) {
      this.flushTypingBuffer();
      const selector = this.computeSelector(target);
      const now = Date.now();

      const action: RecordedAction = {
        id: 'act_' + now + '_' + this.actions.length,
        type: 'select',
        selector,
        value: target.value,
        timestamp: now,
        delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
        elementInfo: {
          tagName: 'select',
          text: target.options[target.selectedIndex]?.text,
        },
      };

      this.highlightElement(target);
      this.recordAction(action);
    }
  };

  private static handleKeyDown = (e: KeyboardEvent) => {
    if (!this.isRecording || this.isPaused) return;

    if (e.key === 'Enter') {
      const target = e.target as HTMLElement;
      if (!target || this.isWidgetElement(target)) return;

      this.flushTypingBuffer();
      const selector = this.computeSelector(target);
      const now = Date.now();

      const action: RecordedAction = {
        id: 'act_' + now + '_' + this.actions.length,
        type: 'keypress',
        key: 'Enter',
        selector,
        timestamp: now,
        delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
        elementInfo: {
          tagName: target.tagName.toLowerCase(),
        },
      };

      this.recordAction(action);
    }
  };

  private static flushTypingBuffer() {
    clearTimeout(this.typingTimeout);
    if (this.currentTypingAction) {
      this.recordAction(this.currentTypingAction);
      this.currentTypingAction = null;
    }
  }

  private static recordAction(action: RecordedAction) {
    this.actions.push(action);
    this.lastActionTime = action.timestamp;
    this.updateControlUI();

    if (this.config.onActionCaptured) {
      this.config.onActionCaptured(action);
    }
  }

  /**
   * Robust selector generation with fallback hierarchy.
   */
  static computeSelector(el: Element): string {
    return FormAutomationEngine.generateCssSelector(el);
  }

  private static escapeSelector(sel: string): string {
    return sel.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  private static isWidgetElement(el: Element): boolean {
    return (
      el.id === 'autobrow-recorder-host' ||
      el.closest('#autobrow-recorder-host') !== null ||
      el.closest('#autobrow-hud-host') !== null
    );
  }

  /**
   * Briefly flashes a purple highlight ring around the captured element.
   */
  private static highlightElement(el: HTMLElement) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return;

    const highlight = document.createElement('div');
    const rect = el.getBoundingClientRect();
    highlight.style.cssText = `
      position: fixed;
      top: ${rect.top}px;
      left: ${rect.left}px;
      width: ${rect.width}px;
      height: ${rect.height}px;
      border: 2px solid #818cf8;
      background: rgba(99, 102, 241, 0.2);
      border-radius: 4px;
      z-index: 2147483645;
      pointer-events: none;
      transition: all 0.4s ease-out;
    `;
    document.body.appendChild(highlight);
    setTimeout(() => {
      highlight.style.opacity = '0';
      highlight.style.transform = 'scale(1.05)';
      setTimeout(() => highlight.remove(), 400);
    }, 250);
  }

  // --- Shadow-DOM Floating Control UI ---

  private static createFloatingControl() {
    this.removeFloatingControl();

    this.controlHost = document.createElement('div');
    this.controlHost.id = 'autobrow-recorder-host';
    this.controlHost.style.cssText = `
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    `;

    this.shadowRoot = this.controlHost.attachShadow({ mode: 'open' });
    this.renderControlMarkup();
    document.body.appendChild(this.controlHost);

    // Live timer
    this.timerInterval = setInterval(() => {
      this.updateTimerDisplay();
    }, 1000);
  }

  private static renderControlMarkup() {
    if (!this.shadowRoot) return;

    this.shadowRoot.innerHTML = `
      <style>
        .recorder-bar {
          display: flex;
          align-items: center;
          gap: 12px;
          background: #090d16;
          color: #f1f5f9;
          border: 1px solid #4338ca;
          padding: 8px 14px;
          border-radius: 9999px;
          box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.7), 0 8px 10px -6px rgba(0, 0, 0, 0.7);
          font-size: 12px;
          user-select: none;
        }
        .dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
          background: #ef4444;
          box-shadow: 0 0 10px #ef4444;
          animation: pulse 1.5s infinite;
        }
        .dot.paused {
          background: #f59e0b;
          box-shadow: 0 0 8px #f59e0b;
          animation: none;
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(0.85); }
        }
        .timer {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-weight: 600;
          color: #e2e8f0;
          font-size: 11px;
        }
        .badge {
          background: #1e1b4b;
          color: #a5b4fc;
          border: 1px solid #3730a3;
          padding: 2px 7px;
          border-radius: 12px;
          font-size: 10px;
          font-weight: 600;
        }
        .btn {
          background: #1e293b;
          color: #cbd5e1;
          border: 1px solid #334155;
          padding: 4px 10px;
          border-radius: 6px;
          cursor: pointer;
          font-size: 11px;
          font-weight: 500;
          transition: background 0.15s;
        }
        .btn:hover {
          background: #334155;
          color: #ffffff;
        }
        .btn-finish {
          background: #4f46e5;
          border-color: #6366f1;
          color: #ffffff;
          font-weight: 600;
        }
        .btn-finish:hover {
          background: #4338ca;
        }
        .btn-cancel {
          background: transparent;
          border-color: transparent;
          color: #94a3b8;
        }
        .btn-cancel:hover {
          color: #f87171;
        }
      </style>

      <div class="recorder-bar">
        <div id="rec-dot" class="dot"></div>
        <div id="rec-timer" class="timer">00:00</div>
        <div id="rec-count" class="badge">0 actions</div>

        <button id="btn-pause" class="btn">Pause</button>
        <button id="btn-wait" class="btn" title="Add 2 second wait">+ Wait</button>
        <button id="btn-finish" class="btn btn-finish">Finish & Save</button>
        <button id="btn-cancel" class="btn btn-cancel">Cancel</button>
      </div>
    `;

    this.shadowRoot.getElementById('btn-pause')?.addEventListener('click', () => {
      if (this.isPaused) this.resume();
      else this.pause();
    });

    this.shadowRoot.getElementById('btn-wait')?.addEventListener('click', () => {
      this.addWait(2000);
    });

    this.shadowRoot.getElementById('btn-finish')?.addEventListener('click', () => {
      const recorded = this.stop();
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const code = this.generateUserScript(recorded);
        chrome.runtime.sendMessage({
          type: 'FINISH_RECORDING_SESSION',
          scriptCode: code,
          actions: recorded,
        }).catch(() => {});
      }
    });

    this.shadowRoot.getElementById('btn-cancel')?.addEventListener('click', () => {
      this.stop();
    });
  }

  private static updateControlUI() {
    if (!this.shadowRoot) return;

    const dot = this.shadowRoot.getElementById('rec-dot');
    const pauseBtn = this.shadowRoot.getElementById('btn-pause');
    const countBadge = this.shadowRoot.getElementById('rec-count');

    if (dot) {
      if (this.isPaused) dot.classList.add('paused');
      else dot.classList.remove('paused');
    }

    if (pauseBtn) {
      pauseBtn.innerText = this.isPaused ? 'Resume' : 'Pause';
    }

    if (countBadge) {
      const count = this.actions.length;
      countBadge.innerText = `${count} action${count === 1 ? '' : 's'}`;
    }
  }

  private static updateTimerDisplay() {
    if (!this.shadowRoot || !this.isRecording || this.isPaused) return;

    const timerEl = this.shadowRoot.getElementById('rec-timer');
    if (!timerEl) return;

    const elapsedSeconds = Math.floor((Date.now() - this.startTime) / 1000);
    const mins = Math.floor(elapsedSeconds / 60).toString().padStart(2, '0');
    const secs = (elapsedSeconds % 60).toString().padStart(2, '0');
    timerEl.innerText = `${mins}:${secs}`;
  }

  private static removeFloatingControl() {
    clearInterval(this.timerInterval);
    this.timerInterval = null;
    this.controlHost?.remove();
    this.controlHost = null;
    this.shadowRoot = null;
  }
}
