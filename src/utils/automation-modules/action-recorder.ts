/**
 * Visual Action Recorder & Script Synthesizer Module for Autobrow.
 * Captures user interactions (left/right/double clicks, typing, dropdown selects,
 * scrolls, keypresses, mouse hover, form field snapshots) on any live website
 * and synthesizes clean, robust, and commented Autobrow userscripts or Macro workflows
 * with multi-strategy element fingerprinting (ID, class, text, aria, color, relative coords).
 */

import { FormAutomationEngine } from './form-engine';
import { MacroEngine, MacroWorkflow, MacroStep, ElementFingerprint } from './macro-engine';
import { sendRuntimeMessage, storageLocalGet, storageLocalRemove, storageLocalSet } from '../webext';
import { DraggableController, makeElementDraggable } from '../ui-draggable';

export type ActionType =
  | 'click'
  | 'hover'
  | 'type'
  | 'select'
  | 'scroll'
  | 'navigate'
  | 'wait'
  | 'keypress'
  | 'snapshotFields';

export interface RecordedAction {
  id: string;
  type: ActionType;
  selector: string;
  value?: string;
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  clickType?: 'left' | 'right' | 'double';
  coords?: { x: number; y: number; relX: number; relY: number };
  scrollX?: number;
  scrollY?: number;
  timestamp: number;
  delayFromPreviousMs: number;
  fingerprint?: ElementFingerprint;
  elementInfo?: {
    tagName: string;
    text?: string;
    placeholder?: string;
    inputType?: string;
    href?: string;
    color?: string;
    backgroundColor?: string;
  };
  fields?: Record<string, string>;
}

export interface ActionRecorderConfig {
  captureClicks?: boolean;
  captureRightClicks?: boolean;
  captureHover?: boolean;
  captureTyping?: boolean;
  captureSelects?: boolean;
  captureScrolls?: boolean;
  minScrollDelta?: number;
  ctrlCaptureEnabled?: boolean;
  humanizeDelays?: boolean;
  showFloatingControl?: boolean;
  onActionCaptured?: (action: RecordedAction) => void;
  onFinish?: (scriptCode: string, actions: RecordedAction[]) => void;
}

export class ActionRecorderEngine {
  private static readonly SESSION_STORAGE_KEY = 'autobrow_active_recording_session';
  private static isRecording = false;
  private static isPaused = false;
  private static isInspecting = false;
  private static ctrlCaptureEnabled = true;
  private static actions: RecordedAction[] = [];
  private static startTime = 0;
  private static lastActionTime = 0;
  private static config: ActionRecorderConfig = {};

  // DOM Elements
  private static controlHost: HTMLElement | null = null;
  private static shadowRoot: ShadowRoot | null = null;
  private static timerInterval: any = null;
  private static inspectOverlay: HTMLElement | null = null;

  // Typing debounce buffer
  private static typingTimeout: any = null;
  private static currentTypingAction: RecordedAction | null = null;

  // Hover & Keyboard-Pick tracking
  private static hoverTimeout: any = null;
  private static lastHoverElement: Element | null = null;
  private static currentHoveredElement: HTMLElement | null = null;
  private static lastMousePos: { x: number; y: number } = { x: 0, y: 0 };
  private static ctrlKeyDownSolo = false;
  private static ctrlDownTimestamp = 0;

  // Double click detection
  private static lastClickTimestamp = 0;
  private static lastClickElement: Element | null = null;

  // Scroll tracking
  private static scrollTimeout: any = null;
  private static lastScrollPos: { x: number; y: number } = { x: 0, y: 0 };

  /**
   * Starts recording user actions on the current webpage.
   */
  static start(config: ActionRecorderConfig = {}): boolean {
    if (this.isRecording) return false;

    this.isRecording = true;
    this.isPaused = false;
    this.isInspecting = false;
    this.ctrlCaptureEnabled = config.ctrlCaptureEnabled !== false;
    this.actions = [];
    this.startTime = Date.now();
    this.lastActionTime = this.startTime;
    this.lastMousePos = { x: 0, y: 0 };
    this.currentHoveredElement = null;
    this.ctrlKeyDownSolo = false;
    this.lastScrollPos = {
      x: typeof window !== 'undefined' ? (window.scrollX ?? window.pageXOffset ?? 0) : 0,
      y: typeof window !== 'undefined' ? (window.scrollY ?? window.pageYOffset ?? 0) : 0,
    };
    this.config = {
      captureClicks: true,
      captureRightClicks: true,
      captureHover: false, // Default off to avoid flooding steps unless toggled
      captureTyping: true,
      captureSelects: true,
      captureScrolls: true,
      minScrollDelta: 120,
      ctrlCaptureEnabled: true,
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

    this.persistSession();
    return true;
  }

  /**
   * Pauses action recording. While paused, all user interactions (clicks, typing, scrolls)
   * are completely ignored, enabling users to perform unrelated side actions.
   */
  static pause(): void {
    if (!this.isRecording) return;
    this.flushTypingBuffer();
    this.isPaused = true;
    this.persistSession();
    this.updateControlUI();
    this.updateActionFeedback('⏸ Recording Paused (Side actions skipped)');
  }

  /**
   * Resumes action recording.
   */
  static resume(): void {
    if (!this.isRecording) return;
    this.isPaused = false;
    this.lastActionTime = Date.now();
    this.lastScrollPos = {
      x: typeof window !== 'undefined' ? (window.scrollX ?? window.pageXOffset ?? 0) : 0,
      y: typeof window !== 'undefined' ? (window.scrollY ?? window.pageYOffset ?? 0) : 0,
    };
    this.persistSession();
    this.updateControlUI();
    this.updateActionFeedback('▶ Resumed Recording');
  }

  /**
   * Toggles zero-click Ctrl-Tap capture mode (hover mouse + tap Ctrl to capture without clicking the page).
   */
  static toggleCtrlCaptureMode(enabled?: boolean): boolean {
    this.ctrlCaptureEnabled = enabled !== undefined ? enabled : !this.ctrlCaptureEnabled;
    this.config.ctrlCaptureEnabled = this.ctrlCaptureEnabled;
    this.persistSession();
    this.updateControlUI();
    this.updateActionFeedback(
      this.ctrlCaptureEnabled
        ? '⌨ Ctrl-Tap Capture ON (Hover & tap Ctrl)'
        : '⌨ Ctrl-Tap Capture OFF'
    );
    return this.ctrlCaptureEnabled;
  }

  /**
   * Checks if zero-click Ctrl-Tap mode is enabled.
   */
  static isCtrlCaptureEnabled(): boolean {
    return this.ctrlCaptureEnabled;
  }

  /**
   * Stops recording, tears down UI & listeners, clears persisted navigation session, and returns captured actions.
   */
  static stop(): RecordedAction[] {
    if (!this.isRecording) {
      this.clearPersistedSession();
      return [...this.actions];
    }

    this.flushTypingBuffer();
    this.stopInspecting();
    this.isRecording = false;
    this.isPaused = false;
    this.ctrlKeyDownSolo = false;

    this.unbindDOMEvents();
    this.removeFloatingControl();
    this.clearPersistedSession();

    const finalActions = [...this.actions];

    if (this.config.onFinish && finalActions.length > 0) {
      const code = this.generateUserScript(finalActions);
      this.config.onFinish(code, finalActions);
    }

    return finalActions;
  }

  /**
   * Suspends in-memory listeners without clearing storage (used during sub-URL unload/navigation).
   */
  static persistForNavigation(): void {
    this.flushTypingBuffer();
    this.persistSession();
  }

  /**
   * Simulates page teardown during navigation by resetting in-memory state and listeners
   * while keeping the persisted recording session intact for cross-page resumption.
   */
  static suspendMemoryForNavigation(): void {
    this.persistForNavigation();
    this.isRecording = false;
    this.isPaused = false;
    this.ctrlKeyDownSolo = false;
    this.actions = [];
    this.unbindDOMEvents();
    this.removeFloatingControl();
  }

  /**
   * Resumes an active recording session automatically after clicking a link or form that navigates
   * to a sub-URL within the same domain/subdomain.
   */
  static async restoreSessionIfActive(): Promise<boolean> {
    if (this.isRecording) return true;
    if (typeof window === 'undefined' || !window.location) return false;

    const currentHref = window.location.href || '';
    const currentHost = window.location.hostname || '';
    let session: any = null;

    try {
      const raw = window.sessionStorage?.getItem(this.SESSION_STORAGE_KEY);
      if (raw) session = JSON.parse(raw);
    } catch {}

    if (!session) {
      try {
        const res = await storageLocalGet([this.SESSION_STORAGE_KEY]);
        session = res?.[this.SESSION_STORAGE_KEY] || null;
      } catch {}
    }

    if (!session || session.isRecording !== true) return false;

    const ageMs = Date.now() - (session.lastActionTime || session.startTime || 0);
    if (ageMs > 30 * 60 * 1000) {
      this.clearPersistedSession();
      return false;
    }

    if (session.originHost && currentHost && !this.sharesRootDomain(session.originHost, currentHost)) {
      return false;
    }

    this.isRecording = true;
    this.isPaused = !!session.isPaused;
    this.ctrlCaptureEnabled = session.ctrlCaptureEnabled !== false;
    this.startTime = session.startTime || Date.now();
    this.lastActionTime = session.lastActionTime || Date.now();
    this.actions = Array.isArray(session.actions) ? session.actions : [];
    this.config = {
      captureClicks: true,
      captureRightClicks: true,
      captureHover: false,
      captureTyping: true,
      captureSelects: true,
      captureScrolls: true,
      minScrollDelta: 120,
      ctrlCaptureEnabled: true,
      humanizeDelays: true,
      showFloatingControl: true,
      ...(session.config || {}),
    };
    this.lastScrollPos = {
      x: window.scrollX ?? window.pageXOffset ?? 0,
      y: window.scrollY ?? window.pageYOffset ?? 0,
    };

    this.bindDOMEvents();

    if (this.config.showFloatingControl !== false && typeof document !== 'undefined' && document.body) {
      this.createFloatingControl();
      this.updateControlUI();
      this.updateTimerDisplay();
    }

    if (currentHref && session.lastUrl && currentHref !== session.lastUrl) {
      const now = Date.now();
      this.recordAction({
        id: 'act_' + now + '_' + this.actions.length,
        type: 'navigate',
        selector: 'window',
        value: currentHref,
        timestamp: now,
        delayFromPreviousMs: Math.max(150, now - this.lastActionTime),
        elementInfo: {
          tagName: 'window',
          href: currentHref,
          text: (typeof document !== 'undefined' ? document.title : '') || 'Sub-URL Navigation',
        },
      });
      this.updateActionFeedback(`🔗 Sub-URL Resumed (${this.actions.length} steps)`);
    } else {
      this.persistSession();
      this.updateActionFeedback(`▶ Session Resumed (${this.actions.length} steps)`);
    }

    return true;
  }

  /**
   * Captures an action (click / hover position) on the currently mouse-hovered element using
   * keyboard controls (Ctrl-tap / F2 / F4 / Space) WITHOUT firing a native mouse click on the webpage.
   */
  static captureHoveredElementAction(
    actionType: 'click' | 'hover' = 'click',
    clickType: 'left' | 'right' | 'double' = 'left'
  ): RecordedAction | null {
    const pointed =
      typeof document !== 'undefined' && typeof document.elementFromPoint === 'function'
        ? (document.elementFromPoint(this.lastMousePos.x, this.lastMousePos.y) as HTMLElement | null)
        : null;
    const rawTarget = pointed && !this.isWidgetElement(pointed) ? pointed : this.currentHoveredElement;
    if (!rawTarget || this.isWidgetElement(rawTarget)) {
      this.updateActionFeedback('⚠ Move mouse over target element first');
      return null;
    }

    if (this.isInspecting) {
      const sel = this.computeSelector(rawTarget);
      navigator.clipboard?.writeText(sel).catch(() => {});
      this.highlightElement(rawTarget);
      this.updateActionFeedback(`🎯 Picked (Ctrl): ${sel}`);
      this.stopInspecting();
      if (!this.isRecording || this.isPaused) {
        return null;
      }
    }

    if (!this.isRecording || this.isPaused) return null;

    this.flushTypingBuffer();

    const target =
      actionType === 'click'
        ? ((rawTarget.closest?.('button, a, label, select, input, textarea, [role="button"], [contenteditable="true"]') as HTMLElement) ||
            rawTarget)
        : rawTarget;

    const selector = this.computeSelector(target);
    const now = Date.now();
    const fp = this.captureFingerprint(target);
    const rect = target.getBoundingClientRect?.() || { left: 0, top: 0, width: 100, height: 30 };
    const x = Math.round(this.lastMousePos.x || rect.left + rect.width / 2);
    const y = Math.round(this.lastMousePos.y || rect.top + rect.height / 2);
    const coords = {
      x,
      y,
      relX: Number(((x - rect.left) / Math.max(1, rect.width)).toFixed(2)),
      relY: Number(((y - rect.top) / Math.max(1, rect.height)).toFixed(2)),
    };

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: actionType,
      clickType: actionType === 'click' ? clickType : undefined,
      selector,
      coords,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        text: target.innerText?.trim()?.slice(0, 40) || target.textContent?.trim()?.slice(0, 40),
        inputType: (target as HTMLInputElement).type,
        href: (target as HTMLAnchorElement).href,
        color: fp.color,
        backgroundColor: fp.backgroundColor,
      },
    };

    this.highlightElement(target);
    this.recordAction(action);
    const label =
      actionType === 'hover'
        ? `⌨ Hover/Pos (${coords.x},${coords.y})`
        : clickType === 'right'
        ? `⌨ Ctrl Right-Click: ${target.tagName.toLowerCase()}`
        : `⌨ Ctrl Capture: ${target.tagName.toLowerCase()} (${coords.x},${coords.y})`;
    this.updateActionFeedback(label);
    return action;
  }

  private static sharesRootDomain(hostA: string, hostB: string): boolean {
    const a = hostA.toLowerCase().trim();
    const b = hostB.toLowerCase().trim();
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.endsWith('.' + b) || b.endsWith('.' + a)) return true;
    const partsA = a.split('.');
    const partsB = b.split('.');
    if (partsA.length >= 2 && partsB.length >= 2) {
      const rootA = partsA.slice(-2).join('.');
      const rootB = partsB.slice(-2).join('.');
      return rootA === rootB;
    }
    return false;
  }

  private static persistSession(): void {
    if (!this.isRecording) return;
    const { onActionCaptured: _a, onFinish: _b, ...serializableConfig } = this.config;
    const payload = {
      isRecording: this.isRecording,
      isPaused: this.isPaused,
      ctrlCaptureEnabled: this.ctrlCaptureEnabled,
      startTime: this.startTime,
      lastActionTime: this.lastActionTime,
      originHost: typeof window !== 'undefined' ? window.location?.hostname || '' : '',
      lastUrl: typeof window !== 'undefined' ? window.location?.href || '' : '',
      actions: this.actions,
      config: serializableConfig,
    };

    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(this.SESSION_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {}

    storageLocalSet({ [this.SESSION_STORAGE_KEY]: payload });
  }

  private static clearPersistedSession(): void {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(this.SESSION_STORAGE_KEY);
      }
    } catch {}

    storageLocalRemove([this.SESSION_STORAGE_KEY]);
  }

  /**
   * Checks if recording is currently active.
   */
  static isCurrentlyRecording(): boolean {
    return this.isRecording;
  }

  /**
   * Checks if recording is paused.
   */
  static isCurrentlyPaused(): boolean {
    return this.isPaused;
  }

  /**
   * Returns current list of recorded actions.
   */
  static getActions(): RecordedAction[] {
    return [...this.actions];
  }

  /**
   * Removes the last recorded action (Undo).
   */
  static undoLastAction(): RecordedAction | null {
    if (this.actions.length === 0) return null;
    const removed = this.actions.pop() || null;
    this.persistSession();
    this.updateControlUI();
    this.updateActionFeedback(`⎌ Undid: ${removed?.type || 'action'}`);
    return removed;
  }

  /**
   * Snapshots all visible inputs, textareas, and selects with values currently on the page
   * and records them as a single `snapshotFields` step.
   */
  static snapshotFilledFields(): Record<string, string> {
    if (typeof document === 'undefined') return {};
    this.flushTypingBuffer();

    const fields: Record<string, string> = {};
    const inputs = document.querySelectorAll('input:not([type="hidden"]):not([type="password"]), textarea, select');
    inputs.forEach((input) => {
      const el = input as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      if (this.isWidgetElement(el)) return;
      const val = el.value?.trim();
      if (val) {
        const sel = this.computeSelector(el);
        fields[sel] = val;
      }
    });

    const count = Object.keys(fields).length;
    if (count > 0) {
      const now = Date.now();
      const action: RecordedAction = {
        id: 'act_' + now + '_' + this.actions.length,
        type: 'snapshotFields',
        selector: 'form',
        timestamp: now,
        delayFromPreviousMs: Math.max(100, now - this.lastActionTime),
        fields,
        elementInfo: {
          tagName: 'form',
          text: `Snapshot ${count} filled fields`,
        },
      };
      this.recordAction(action);
      this.updateActionFeedback(`📸 Snapshot ${count} form field${count === 1 ? '' : 's'}`);
    } else {
      this.updateActionFeedback('⚠ No filled form fields found');
    }

    return fields;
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
   * Toggles element inspect mode. In inspect mode, clicking an element captures its
   * CSS selector, ID, class, text, and computed color without firing unwanted page actions.
   */
  static toggleInspectMode(): boolean {
    if (this.isInspecting) {
      this.stopInspecting();
      return false;
    } else {
      this.startInspecting();
      return true;
    }
  }

  private static startInspecting() {
    this.isInspecting = true;
    this.updateActionFeedback('🎯 Inspector: Hover & tap Ctrl or Click to pick');
    if (typeof document !== 'undefined') {
      if (!this.inspectOverlay) {
        this.inspectOverlay = document.createElement('div');
        this.inspectOverlay.id = 'autobrow-rec-inspect-overlay';
        this.inspectOverlay.style.cssText = `
          position: fixed;
          pointer-events: none;
          border: 2px dashed #a855f7;
          background: rgba(168, 85, 247, 0.15);
          z-index: 2147483646;
          transition: all 0.05s ease-out;
          display: none;
          border-radius: 4px;
        `;
        document.body.appendChild(this.inspectOverlay);
      }
    }
  }

  private static stopInspecting() {
    this.isInspecting = false;
    if (this.inspectOverlay) {
      this.inspectOverlay.remove();
      this.inspectOverlay = null;
    }
    this.updateActionFeedback('Ready');
  }

  /**
   * Generates a multi-strategy element fingerprint capturing ID, class, text,
   * aria-label, placeholder, computed color, and relative coordinates.
   */
  static captureFingerprint(el: Element, mouseEvent?: MouseEvent): ElementFingerprint {
    const tagName = el.tagName?.toLowerCase() || 'div';
    const id = el.id ? el.id.trim() : undefined;
    const name = el.getAttribute?.('name') || undefined;
    const className = typeof el.className === 'string' ? el.className.trim() : undefined;
    const classList = el.classList ? Array.from(el.classList).slice(0, 5) : undefined;
    const textContent = el.textContent ? el.textContent.trim().slice(0, 80) : undefined;
    const ariaLabel = el.getAttribute?.('aria-label') || el.getAttribute?.('title') || undefined;
    const placeholder = el.getAttribute?.('placeholder') || undefined;
    const role = el.getAttribute?.('role') || undefined;
    const type = el.getAttribute?.('type') || undefined;
    const testId = el.getAttribute?.('data-testid') || el.getAttribute?.('data-qa') || el.getAttribute?.('data-cy') || undefined;
    const href = (el as HTMLAnchorElement).href || undefined;
    const alt = el.getAttribute?.('alt') || undefined;
    const title = el.getAttribute?.('title') || undefined;

    let color: string | undefined;
    let backgroundColor: string | undefined;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        const cs = window.getComputedStyle(el);
        color = cs.color;
        backgroundColor = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : undefined;
      } catch {}
    }

    let bounding: ElementFingerprint['bounding'];
    if (typeof el.getBoundingClientRect === 'function' && typeof window !== 'undefined') {
      const rect = el.getBoundingClientRect();
      const winW = window.innerWidth || 1;
      const winH = window.innerHeight || 1;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      bounding = {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        relX: Number((centerX / winW).toFixed(3)),
        relY: Number((centerY / winH).toFixed(3)),
      };
    }

    // XPath generation
    let xpath: string | undefined;
    try {
      const paths: string[] = [];
      let current: Element | null = el;
      while (current && current.nodeType === Node.ELEMENT_NODE && paths.length < 4) {
        let index = 1;
        let sibling = current.previousElementSibling;
        while (sibling) {
          if (sibling.tagName === current.tagName) index++;
          sibling = sibling.previousElementSibling;
        }
        const tag = current.tagName.toLowerCase();
        paths.unshift(`${tag}[${index}]`);
        current = current.parentElement;
      }
      xpath = '/' + paths.join('/');
    } catch {}

    return {
      tagName,
      id,
      name,
      className,
      classList,
      textContent,
      ariaLabel,
      placeholder,
      role,
      type,
      color,
      backgroundColor,
      bounding,
      xpath,
      href,
      alt,
      title,
      testId,
    };
  }

  private static escapeSelector(sel: string): string {
    return (sel || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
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
      originMatch = `${parsed.protocol}//${parsed.host}/*`;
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
    lines.push("  const log = typeof GM_log === 'function' ? GM_log : console.log.bind(console, '[Autobrow]');");
    lines.push(`  log('[Autobrow] Starting recorded flow execution: ${scriptName}');`);
    lines.push('');
    lines.push('  const safeQuery = function(sel) {');
    lines.push('    if (!sel || typeof sel !== \'string\') return null;');
    lines.push('    try {');
    lines.push('      return document.querySelector(sel);');
    lines.push('    } catch (e) {');
    lines.push('      try {');
    lines.push('        const cleaned = sel.replace(/\\.[*:][^ >+~]+/g, \'\').replace(/:focused/g, \'\').replace(/\\.ProseMirror-focused/g, \'.ProseMirror\').trim();');
    lines.push('        if (cleaned) {');
    lines.push('          const el = document.querySelector(cleaned);');
    lines.push('          if (el) return el;');
    lines.push('        }');
    lines.push('      } catch (e2) {}');
    lines.push('      if (sel.includes(\'ProseMirror\') || sel.includes(\'ComposerLayout\')) {');
    lines.push('        return document.querySelector(\'#prompt-textarea, [contenteditable="true"], .ProseMirror\');');
    lines.push('      }');
    lines.push('      return null;');
    lines.push('    }');
    lines.push('  };');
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
        case 'navigate': {
          if (i > 0 && action.value) {
            lines.push(`  // Step ${stepNum}: Sub-URL transition -> ${action.value}`);
            lines.push(`  await autobrow.sleep(800);`);
          }
          break;
        }

        case 'click': {
          const clickType = action.clickType || 'left';
          const desc = action.elementInfo?.text ? ` (${action.elementInfo.text.slice(0, 30).trim()})` : '';
          lines.push(`  // Step ${stepNum}: Click "${action.selector}"${desc}`);
          lines.push(`  await autobrow.waitFor('${this.escapeSelector(action.selector)}');`);
          if (clickType === 'right') {
            lines.push(`  await autobrow.rightClick('${this.escapeSelector(action.selector)}');`);
          } else if (clickType === 'double') {
            lines.push(`  await autobrow.doubleClick('${this.escapeSelector(action.selector)}');`);
          } else {
            lines.push(`  await autobrow.humanClick('${this.escapeSelector(action.selector)}');`);
          }
          break;
        }

        case 'hover': {
          lines.push(`  // Step ${stepNum}: Hover "${action.selector}"`);
          lines.push(`  await autobrow.waitFor('${this.escapeSelector(action.selector)}');`);
          lines.push(`  await autobrow.hover('${this.escapeSelector(action.selector)}');`);
          break;
        }

        case 'type': {
          const valEscaped = (action.value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
          lines.push(`  // Step ${stepNum}: Type into "${action.selector}"`);
          lines.push(`  await autobrow.waitFor('${this.escapeSelector(action.selector)}');`);
          lines.push(`  await autobrow.humanType('${this.escapeSelector(action.selector)}', '${valEscaped}');`);
          break;
        }

        case 'snapshotFields': {
          const fieldsJson = JSON.stringify(action.fields || {});
          lines.push(`  // Step ${stepNum}: Snapshot form fields`);
          lines.push(`  autobrow.fillFormFields(${fieldsJson});`);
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
          lines.push(`  // Step ${stepNum}: Scroll window`);
          lines.push(`  window.scrollBy({ top: ${scrollY}, behavior: 'smooth' });`);
          break;
        }

        case 'wait': {
          const dur = action.value || '1000';
          lines.push(`  // Step ${stepNum}: Explicit wait`);
          lines.push(`  await autobrow.sleep(${dur});`);
          break;
        }

        case 'keypress': {
          const keyParts = [];
          if (action.ctrlKey) keyParts.push('Ctrl');
          if (action.altKey) keyParts.push('Alt');
          if (action.shiftKey) keyParts.push('Shift');
          if (action.metaKey) keyParts.push('Meta');
          keyParts.push(action.key || 'Enter');
          const comboName = keyParts.join('+');

          lines.push(`  // Step ${stepNum}: Press ${comboName} on "${action.selector}"`);
          lines.push(`  const el_${stepNum} = safeQuery('${this.escapeSelector(action.selector)}') || document.body;`);
          lines.push(`  if (el_${stepNum}) {`);
          lines.push(`    el_${stepNum}.focus();`);
          lines.push(`    const ev_${stepNum} = { key: '${action.key || 'Enter'}', code: '${action.code || action.key || 'Enter'}', bubbles: true, cancelable: true, ctrlKey: ${!!action.ctrlKey}, shiftKey: ${!!action.shiftKey}, altKey: ${!!action.altKey}, metaKey: ${!!action.metaKey} };`);
          lines.push(`    el_${stepNum}.dispatchEvent(new KeyboardEvent('keydown', ev_${stepNum}));`);
          lines.push(`    el_${stepNum}.dispatchEvent(new KeyboardEvent('keyup', ev_${stepNum}));`);
          lines.push('  }');
          break;
        }
      }

      lines.push('');
    }

    lines.push('  autobrow.toast(\'Recorded flow completed successfully! 🚀\');');
    lines.push('  log(\'[Autobrow] Flow finished.\');');
    lines.push('})();');

    return lines.join('\n');
  }

  /**
   * Transforms recorded actions into a structured MacroWorkflow with native actions and fingerprints.
   */
  static generateMacroWorkflow(
    actions: RecordedAction[],
    options: {
      name?: string;
      description?: string;
      targetUrl?: string;
    } = {}
  ): MacroWorkflow {
    const currentLoc = typeof window !== 'undefined' && window.location?.href ? window.location.href : 'https://example.com';
    const targetUrl = options.targetUrl || currentLoc;
    let runAtUrlMatch = '*://*/*';
    try {
      const parsed = new URL(targetUrl);
      runAtUrlMatch = `${parsed.protocol}//${parsed.host}/*`;
    } catch {
      runAtUrlMatch = targetUrl;
    }

    const steps: MacroStep[] = [];

    for (let i = 0; i < actions.length; i++) {
      const act = actions[i];
      if (act.type === 'navigate') {
        if (i > 0 && act.value) {
          steps.push({
            id: 'step_' + Math.random().toString(36).slice(2, 9),
            type: 'sleep',
            label: `Wait for sub-URL load (${act.value.slice(0, 60)})`,
            delayMs: 800,
          });
        }
        continue;
      }

      const cleanSel = FormAutomationEngine.cleanCssSelector(act.selector);
      const fp = act.fingerprint;
      const stepId = 'step_' + Math.random().toString(36).slice(2, 9);

      if (act.type === 'click') {
        const clickType = act.clickType || 'left';
        const typeLabel = clickType === 'right' ? 'Right Click' : clickType === 'double' ? 'Double Click' : 'Click';
        steps.push({
          id: stepId,
          type: 'click',
          selector: cleanSel,
          label: `${typeLabel}: ${act.elementInfo?.text || act.elementInfo?.tagName || cleanSel}`,
          delayMs: Math.min(2500, Math.max(300, act.delayFromPreviousMs)),
          fingerprint: fp,
          options: {
            clickType,
            coords: act.coords,
          },
        });
      } else if (act.type === 'hover') {
        steps.push({
          id: stepId,
          type: 'hover',
          selector: cleanSel,
          label: `Hover over ${act.elementInfo?.text || cleanSel}`,
          delayMs: Math.min(2000, Math.max(200, act.delayFromPreviousMs)),
          fingerprint: fp,
          options: {
            coords: act.coords,
          },
        });
      } else if (act.type === 'type') {
        steps.push({
          id: stepId,
          type: 'type',
          selector: cleanSel,
          value: act.value || '',
          label: `Type "${(act.value || '').slice(0, 20)}" into ${cleanSel}`,
          delayMs: Math.min(2000, Math.max(200, act.delayFromPreviousMs)),
          fingerprint: fp,
          options: {
            clearFirst: true,
          },
        });
      } else if (act.type === 'snapshotFields') {
        steps.push({
          id: stepId,
          type: 'snapshotFields',
          selector: cleanSel,
          label: `Fill Form Snapshot (${Object.keys(act.fields || {}).length} fields)`,
          delayMs: Math.min(2000, Math.max(300, act.delayFromPreviousMs)),
          options: {
            fields: act.fields,
          },
        });
      } else if (act.type === 'select') {
        steps.push({
          id: stepId,
          type: 'select',
          selector: cleanSel,
          value: act.value || '',
          label: `Select "${act.elementInfo?.text || act.value}" in ${cleanSel}`,
          delayMs: Math.min(2000, Math.max(300, act.delayFromPreviousMs)),
          fingerprint: fp,
        });
      } else if (act.type === 'wait') {
        steps.push({
          id: stepId,
          type: 'sleep',
          delayMs: parseInt(act.value || '1000', 10),
          label: `Pause ${act.value || 1000}ms`,
        });
      } else if (act.type === 'scroll') {
        steps.push({
          id: stepId,
          type: 'scroll',
          selector: cleanSel !== 'window' ? cleanSel : undefined,
          value: act.value || '500',
          label: cleanSel !== 'window' ? `Scroll ${cleanSel}` : 'Scroll window',
          fingerprint: fp,
          options: {
            scrollType: cleanSel !== 'window' ? 'element' : 'window',
            scrollX: act.scrollX ?? 0,
            scrollY: act.scrollY ?? parseInt(act.value || '500', 10),
          },
        });
      } else if (act.type === 'keypress') {
        const keyParts = [];
        if (act.ctrlKey) keyParts.push('Ctrl');
        if (act.altKey) keyParts.push('Alt');
        if (act.shiftKey) keyParts.push('Shift');
        if (act.metaKey) keyParts.push('Meta');
        keyParts.push(act.key || 'Enter');
        const comboName = keyParts.join('+');

        steps.push({
          id: stepId,
          type: 'keypress',
          selector: cleanSel,
          value: act.key || 'Enter',
          label: `Press ${comboName} on ${cleanSel}`,
          fingerprint: fp,
          options: {
            code: act.code,
            ctrlKey: act.ctrlKey,
            shiftKey: act.shiftKey,
            altKey: act.altKey,
            metaKey: act.metaKey,
          },
        });
      }
    }

    return {
      id: 'macro_' + Date.now(),
      name: options.name || 'Recorded Macro Flow',
      description: options.description || `Generated from ${actions.length} recorded actions with smart fingerprints`,
      targetUrl,
      runAtUrlMatch,
      steps,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  // --- Private Event Handlers & DOM Listeners ---

  private static bindDOMEvents() {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('scroll', this.handleScroll, true);
      window.addEventListener('beforeunload', this.handlePageUnload, true);
      window.addEventListener('pagehide', this.handlePageUnload, true);
      window.addEventListener('popstate', this.handleUrlChange, true);
      window.addEventListener('hashchange', this.handleUrlChange, true);
    }
    if (typeof document === 'undefined') return;
    document.addEventListener('click', this.handleClick, true);
    document.addEventListener('contextmenu', this.handleContextMenu, true);
    document.addEventListener('dblclick', this.handleDoubleClick, true);
    document.addEventListener('mousemove', this.handleMouseMove, true);
    document.addEventListener('input', this.handleInput, true);
    document.addEventListener('change', this.handleChange, true);
    document.addEventListener('keydown', this.handleKeyDown, true);
    document.addEventListener('keyup', this.handleKeyUp, true);
    document.addEventListener('paste', this.handlePaste, true);
    document.addEventListener('scroll', this.handleScroll, true);
  }

  private static unbindDOMEvents() {
    clearTimeout(this.hoverTimeout);
    clearTimeout(this.scrollTimeout);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('scroll', this.handleScroll, true);
      window.removeEventListener('beforeunload', this.handlePageUnload, true);
      window.removeEventListener('pagehide', this.handlePageUnload, true);
      window.removeEventListener('popstate', this.handleUrlChange, true);
      window.removeEventListener('hashchange', this.handleUrlChange, true);
    }
    if (typeof document === 'undefined') return;
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('contextmenu', this.handleContextMenu, true);
    document.removeEventListener('dblclick', this.handleDoubleClick, true);
    document.removeEventListener('mousemove', this.handleMouseMove, true);
    document.removeEventListener('input', this.handleInput, true);
    document.removeEventListener('change', this.handleChange, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);
    document.removeEventListener('keyup', this.handleKeyUp, true);
    document.removeEventListener('paste', this.handlePaste, true);
    document.removeEventListener('scroll', this.handleScroll, true);
  }

  private static handleClick = (e: MouseEvent) => {
    // If in inspect mode, prevent default and capture selector
    if (this.isInspecting) {
      e.preventDefault();
      e.stopPropagation();
      const target = e.target as HTMLElement;
      if (target && !this.isWidgetElement(target)) {
        const sel = this.computeSelector(target);
        navigator.clipboard?.writeText(sel).catch(() => {});
        this.updateActionFeedback(`🎯 Picked: ${sel} (Copied!)`);
        this.highlightElement(target);
      }
      this.stopInspecting();
      return;
    }

    // If recording is paused or inactive, completely ignore event
    if (!this.isRecording || this.isPaused) return;

    const rawTarget = e.target as HTMLElement;
    if (!rawTarget || this.isWidgetElement(rawTarget)) return;

    // Filter out accidental clicks on model-picker / thinking difficulty popovers (e.g. #radix-_r_hs_)
    const isModelPopover =
      rawTarget.closest?.('[data-slot="popover-trigger"], [id^="radix-"], button[aria-haspopup="dialog"], [aria-controls*="radix"]') !== null &&
      !rawTarget.closest?.('[data-composer-trailing-controls], button[aria-label="Send"], button[data-testid="send-button"]');
    if (isModelPopover) {
      console.debug('[Autobrow Recorder] Ignored model/thinking popover click');
      return;
    }

    this.flushTypingBuffer();

    const clickable = (rawTarget.closest?.('button, a, label, select, input, textarea, [role="button"], [contenteditable="true"]') as HTMLElement) || rawTarget;
    const target = clickable;
    const selector = this.computeSelector(target);
    const now = Date.now();
    const fp = this.captureFingerprint(target, e);

    const rect = target.getBoundingClientRect();
    const coords = {
      x: e.clientX,
      y: e.clientY,
      relX: Number(((e.clientX - rect.left) / Math.max(1, rect.width)).toFixed(2)),
      relY: Number(((e.clientY - rect.top) / Math.max(1, rect.height)).toFixed(2)),
    };

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'click',
      clickType: 'left',
      selector,
      coords,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        text: target.innerText?.trim()?.slice(0, 40),
        inputType: (target as HTMLInputElement).type,
        href: (target as HTMLAnchorElement).href,
        color: fp.color,
        backgroundColor: fp.backgroundColor,
      },
    };

    this.lastClickTimestamp = now;
    this.lastClickElement = target;

    this.highlightElement(target);
    this.recordAction(action);
    this.updateActionFeedback(`👆 Click: ${target.tagName.toLowerCase()}`);
  };

  private static handleContextMenu = (e: MouseEvent) => {
    if (!this.isRecording || this.isPaused || !this.config.captureRightClicks) return;

    const rawTarget = e.target as HTMLElement;
    if (!rawTarget || this.isWidgetElement(rawTarget)) return;

    this.flushTypingBuffer();

    const target = rawTarget;
    const selector = this.computeSelector(target);
    const now = Date.now();
    const fp = this.captureFingerprint(target, e);

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'click',
      clickType: 'right',
      selector,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        text: target.innerText?.trim()?.slice(0, 40),
        color: fp.color,
      },
    };

    this.highlightElement(target);
    this.recordAction(action);
    this.updateActionFeedback(`🖱 Right Click: ${target.tagName.toLowerCase()}`);
  };

  private static handleDoubleClick = (e: MouseEvent) => {
    if (!this.isRecording || this.isPaused) return;

    const rawTarget = e.target as HTMLElement;
    if (!rawTarget || this.isWidgetElement(rawTarget)) return;

    const target = rawTarget;

    // Check if the immediately preceding action was a single click on the same target
    const lastAction = this.actions[this.actions.length - 1];
    if (lastAction && lastAction.type === 'click' && lastAction.clickType === 'left') {
      // Upgrade preceding click to double click
      lastAction.clickType = 'double';
      this.updateActionFeedback(`👆👆 Double Click: ${target.tagName.toLowerCase()}`);
      return;
    }

    const selector = this.computeSelector(target);
    const now = Date.now();
    const fp = this.captureFingerprint(target, e);

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'click',
      clickType: 'double',
      selector,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        text: target.innerText?.trim()?.slice(0, 40),
      },
    };

    this.highlightElement(target);
    this.recordAction(action);
    this.updateActionFeedback(`👆👆 Double Click: ${target.tagName.toLowerCase()}`);
  };

  private static handleMouseMove = (e: MouseEvent) => {
    this.lastMousePos = { x: e.clientX, y: e.clientY };

    const pointed =
      this.isInspecting && typeof document !== 'undefined' && typeof document.elementFromPoint === 'function'
        ? document.elementFromPoint(e.clientX, e.clientY)
        : null;
    const hoveredTarget =
      pointed ||
      (e.target && (e.target as any).nodeType === 1 ? (e.target as Element) : null) ||
      (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function'
        ? document.elementFromPoint(e.clientX, e.clientY)
        : null);

    if (hoveredTarget && !this.isWidgetElement(hoveredTarget)) {
      this.currentHoveredElement = hoveredTarget as HTMLElement;
    }

    // If inspecting, update overlay position
    if (this.isInspecting && this.inspectOverlay) {
      if (hoveredTarget && !this.isWidgetElement(hoveredTarget)) {
        const rect = hoveredTarget.getBoundingClientRect();
        this.inspectOverlay.style.display = 'block';
        this.inspectOverlay.style.top = `${rect.top}px`;
        this.inspectOverlay.style.left = `${rect.left}px`;
        this.inspectOverlay.style.width = `${rect.width}px`;
        this.inspectOverlay.style.height = `${rect.height}px`;
      }
      return;
    }

    if (!this.isRecording || this.isPaused || !this.config.captureHover) return;

    const target = hoveredTarget;
    if (!target || this.isWidgetElement(target)) return;

    const isInteractive = typeof target.matches === 'function' && target.matches('button, a, input, select, [role="button"], .hover-target');
    if (!isInteractive || target === this.lastHoverElement) return;

    clearTimeout(this.hoverTimeout);
    this.hoverTimeout = setTimeout(() => {
      if (!this.isRecording || this.isPaused) return;

      this.lastHoverElement = target;
      const selector = this.computeSelector(target);
      const now = Date.now();
      const fp = this.captureFingerprint(target, e);

      const action: RecordedAction = {
        id: 'act_' + now + '_' + this.actions.length,
        type: 'hover',
        selector,
        coords: { x: e.clientX, y: e.clientY, relX: 0.5, relY: 0.5 },
        timestamp: now,
        delayFromPreviousMs: Math.max(100, now - this.lastActionTime),
        fingerprint: fp,
        elementInfo: {
          tagName: target.tagName.toLowerCase(),
          text: target.textContent?.trim()?.slice(0, 30),
        },
      };

      this.recordAction(action);
      this.updateActionFeedback(`Hover: ${target.tagName.toLowerCase()}`);
    }, 600);
  };

  private static handleInput = (e: Event) => {
    if (!this.isRecording || this.isPaused) return;

    const rawTarget = e.target as HTMLElement;
    if (!rawTarget) return;

    const isContentEditable =
      rawTarget.isContentEditable ||
      rawTarget.getAttribute?.('contenteditable') === 'true' ||
      rawTarget.closest?.('[contenteditable="true"]') != null;

    const target: HTMLElement = isContentEditable
      ? ((rawTarget.closest?.('[contenteditable="true"]') as HTMLElement) || rawTarget)
      : rawTarget;

    if (!target || this.isWidgetElement(target)) return;

    clearTimeout(this.typingTimeout);
    const selector = this.computeSelector(target);
    const now = Date.now();
    const fp = this.captureFingerprint(target);

    const inputVal = ('value' in target)
      ? (target as HTMLInputElement).value
      : (target.innerText || target.textContent || '');

    this.currentTypingAction = {
      id: this.currentTypingAction?.id || 'act_' + now + '_' + this.actions.length,
      type: 'type',
      selector,
      value: inputVal,
      timestamp: now,
      delayFromPreviousMs: this.currentTypingAction?.delayFromPreviousMs ?? Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        placeholder: (target as HTMLInputElement).placeholder || target.getAttribute?.('data-placeholder') || undefined,
        inputType: (target as HTMLInputElement).type || (isContentEditable ? 'contenteditable' : undefined),
        color: fp.color,
      },
    };

    this.updateActionFeedback(`⌨ Type: "${inputVal.slice(0, 15)}..."`);

    this.typingTimeout = setTimeout(() => {
      this.flushTypingBuffer();
    }, 750);
  };

  private static handlePaste = (e: ClipboardEvent) => {
    if (!this.isRecording || this.isPaused) return;

    const rawTarget = e.target as HTMLElement;
    if (!rawTarget || this.isWidgetElement(rawTarget)) return;

    const isContentEditable =
      rawTarget.isContentEditable ||
      rawTarget.getAttribute?.('contenteditable') === 'true' ||
      rawTarget.closest?.('[contenteditable="true"]') != null;

    const target: HTMLElement = isContentEditable
      ? ((rawTarget.closest?.('[contenteditable="true"]') as HTMLElement) || rawTarget)
      : rawTarget;

    const pastedText = e.clipboardData?.getData('text') || '';
    if (!pastedText) return;

    this.flushTypingBuffer();
    const selector = this.computeSelector(target);
    const now = Date.now();
    const fp = this.captureFingerprint(target);

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'type',
      selector,
      value: pastedText,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
        inputType: isContentEditable ? 'contenteditable' : (target as HTMLInputElement).type,
        color: fp.color,
      },
    };

    this.highlightElement(target);
    this.recordAction(action);
    this.updateActionFeedback(`📋 Pasted (${pastedText.length} chars)`);
  };

  private static handleChange = (e: Event) => {
    if (!this.isRecording || this.isPaused) return;

    const target = e.target as HTMLElement;
    if (!target || this.isWidgetElement(target)) return;

    if (target instanceof HTMLSelectElement) {
      this.flushTypingBuffer();
      const selector = this.computeSelector(target);
      const now = Date.now();
      const fp = this.captureFingerprint(target);

      const action: RecordedAction = {
        id: 'act_' + now + '_' + this.actions.length,
        type: 'select',
        selector,
        value: target.value,
        timestamp: now,
        delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
        fingerprint: fp,
        elementInfo: {
          tagName: 'select',
          text: target.options[target.selectedIndex]?.text,
        },
      };

      this.highlightElement(target);
      this.recordAction(action);
      this.updateActionFeedback(`Option: ${target.value}`);
    }
  };

  private static handleKeyDown = (e: KeyboardEvent) => {
    // Track solo Ctrl tap for zero-click element & position capture
    if (e.key === 'Control') {
      if (!e.repeat) {
        this.ctrlKeyDownSolo = true;
        this.ctrlDownTimestamp = Date.now();
      }
      return;
    }

    // Any other key cancels solo Ctrl-tap (e.g. Ctrl+C, Ctrl+V, Ctrl+Enter)
    this.ctrlKeyDownSolo = false;

    // Keyboard capture hotkeys work while inspecting or actively recording
    if (this.isInspecting || (this.isRecording && !this.isPaused)) {
      if (e.key === 'F2' || (e.ctrlKey && (e.code === 'Space' || e.key === ' '))) {
        e.preventDefault?.();
        e.stopPropagation?.();
        this.captureHoveredElementAction('click', e.shiftKey ? 'right' : 'left');
        return;
      }

      if (e.key === 'F4' || (e.altKey && !e.shiftKey && (e.key === 'h' || e.key === 'H' || e.code === 'KeyH'))) {
        e.preventDefault?.();
        e.stopPropagation?.();
        this.captureHoveredElementAction('hover');
        return;
      }
    }

    if (this.isRecording && (e.key === 'F8' || (e.altKey && !e.shiftKey && (e.key === 'p' || e.key === 'P' || e.code === 'KeyP')))) {
      e.preventDefault?.();
      e.stopPropagation?.();
      if (this.isPaused) this.resume();
      else this.pause();
      return;
    }

    if (!this.isRecording || this.isPaused) return;

    const isModifierKey = ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key);
    if (isModifierKey) return;

    const rawTarget = e.target as HTMLElement;
    if (!rawTarget) return;

    const isContentEditable =
      rawTarget.isContentEditable ||
      rawTarget.getAttribute?.('contenteditable') === 'true' ||
      rawTarget.closest?.('[contenteditable="true"]') != null;

    const target: HTMLElement = isContentEditable
      ? ((rawTarget.closest?.('[contenteditable="true"]') as HTMLElement) || rawTarget)
      : rawTarget;

    if (!target || this.isWidgetElement(target)) return;

    const isInput =
      (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement) ||
      (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement) ||
      target.tagName?.toLowerCase() === 'input' ||
      target.tagName?.toLowerCase() === 'textarea' ||
      isContentEditable;

    const isShortcut = e.ctrlKey || e.metaKey || e.altKey;
    const isSpecialKey =
      [
        'Enter',
        'Tab',
        'Escape',
        'Backspace',
        'Delete',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'PageUp',
        'PageDown',
        'Home',
        'End',
        'Insert',
        'Space',
        ' ',
      ].includes(e.key) || /^F\d{1,2}$/.test(e.key);

    if (!isShortcut && !isSpecialKey && isInput) {
      return;
    }

    this.flushTypingBuffer();
    const selector = this.computeSelector(target);
    const now = Date.now();
    const fp = this.captureFingerprint(target);

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'keypress',
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      selector,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: target.tagName.toLowerCase(),
      },
    };

    const keyName = e.ctrlKey ? `Ctrl+${e.key}` : e.key;
    this.updateActionFeedback(`⌨ Key: ${keyName}`);
    this.recordAction(action);
  };

  private static handleKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'Control' && this.ctrlKeyDownSolo) {
      this.ctrlKeyDownSolo = false;
      const heldMs = Date.now() - this.ctrlDownTimestamp;
      if (heldMs <= 700 && (this.isInspecting || (this.isRecording && !this.isPaused && this.ctrlCaptureEnabled))) {
        e.preventDefault?.();
        e.stopPropagation?.();
        this.captureHoveredElementAction(e.shiftKey ? 'hover' : 'click', e.altKey ? 'right' : 'left');
      }
    }
  };

  private static handlePageUnload = () => {
    if (!this.isRecording) return;
    this.persistForNavigation();
  };

  private static handleUrlChange = () => {
    if (!this.isRecording || this.isPaused || typeof window === 'undefined' || !window.location?.href) return;
    const newUrl = window.location.href;
    const lastNav = [...this.actions].reverse().find((a) => a.type === 'navigate');
    if (lastNav?.value === newUrl) return;

    const now = Date.now();
    this.recordAction({
      id: 'act_' + now + '_' + this.actions.length,
      type: 'navigate',
      selector: 'window',
      value: newUrl,
      timestamp: now,
      delayFromPreviousMs: Math.max(100, now - this.lastActionTime),
      elementInfo: {
        tagName: 'window',
        href: newUrl,
        text: (typeof document !== 'undefined' ? document.title : '') || 'Sub-URL Navigation',
      },
    });
    this.updateActionFeedback(`🔗 Sub-URL captured`);
  };

  private static handleScroll = (e: Event) => {
    if (!this.isRecording || this.isPaused || this.isInspecting || !this.config.captureScrolls) return;

    const rawTarget = e.target as any;
    const isWindowScroll =
      !rawTarget ||
      rawTarget === window ||
      rawTarget === document ||
      rawTarget === document.documentElement ||
      rawTarget === document.body ||
      !(typeof HTMLElement !== 'undefined' && rawTarget instanceof HTMLElement);

    if (!isWindowScroll && rawTarget instanceof Element && this.isWidgetElement(rawTarget)) {
      return;
    }

    const scrollX = Math.round(
      isWindowScroll
        ? (typeof window !== 'undefined' ? (window.scrollX ?? window.pageXOffset ?? 0) : 0)
        : (rawTarget.scrollLeft || 0)
    );
    const scrollY = Math.round(
      isWindowScroll
        ? (typeof window !== 'undefined' ? (window.scrollY ?? window.pageYOffset ?? 0) : 0)
        : (rawTarget.scrollTop || 0)
    );

    const delta = Math.abs(scrollY - this.lastScrollPos.y) + Math.abs(scrollX - this.lastScrollPos.x);
    const minDelta = this.config.minScrollDelta ?? 120;
    if (delta < minDelta && (scrollY > 0 || scrollX > 0)) {
      return;
    }
    if (delta === 0) return;

    this.lastScrollPos = { x: scrollX, y: scrollY };
    this.flushTypingBuffer();

    const selector = isWindowScroll ? 'window' : this.computeSelector(rawTarget);
    const now = Date.now();
    const fp = !isWindowScroll && rawTarget instanceof Element ? this.captureFingerprint(rawTarget) : undefined;

    const action: RecordedAction = {
      id: 'act_' + now + '_' + this.actions.length,
      type: 'scroll',
      selector,
      value: String(scrollY),
      scrollX,
      scrollY,
      timestamp: now,
      delayFromPreviousMs: Math.max(50, now - this.lastActionTime),
      fingerprint: fp,
      elementInfo: {
        tagName: isWindowScroll ? 'window' : rawTarget.tagName.toLowerCase(),
        text: isWindowScroll ? `Scroll to (${scrollX}, ${scrollY})` : `Scroll container to ${scrollY}px`,
      },
    };

    this.updateActionFeedback(`📜 Scroll: ${scrollY}px`);
    this.recordAction(action);
  };

  private static flushTypingBuffer() {
    clearTimeout(this.typingTimeout);
    if (this.currentTypingAction) {
      this.recordAction(this.currentTypingAction);
      this.currentTypingAction = null;
    }
  }

  private static recordAction(action: RecordedAction) {
    const lastAction = this.actions[this.actions.length - 1];
    if (action.type === 'scroll' && lastAction && lastAction.type === 'scroll' && lastAction.selector === action.selector) {
      lastAction.scrollX = action.scrollX;
      lastAction.scrollY = action.scrollY;
      lastAction.value = action.value;
      lastAction.timestamp = action.timestamp;
      if (lastAction.elementInfo && action.elementInfo) {
        lastAction.elementInfo.text = action.elementInfo.text;
      }
      this.lastActionTime = action.timestamp;
      this.persistSession();
      this.updateControlUI();
      return;
    }

    this.actions.push(action);
    this.lastActionTime = action.timestamp;
    this.persistSession();
    this.updateControlUI();

    if (this.config.onActionCaptured) {
      this.config.onActionCaptured(action);
    }
  }

  static computeSelector(el: Element): string {
    return FormAutomationEngine.generateCssSelector(el);
  }

  private static isWidgetElement(el: Element): boolean {
    return (
      el.id === 'autobrow-recorder-host' ||
      el.id === 'autobrow-rec-inspect-overlay' ||
      el.closest('#autobrow-recorder-host') !== null ||
      el.closest('#autobrow-hud-host') !== null ||
      el.closest('#autobrow-excel-hud') !== null
    );
  }

  private static highlightElement(el: HTMLElement) {
    if (!el || typeof el.getBoundingClientRect !== 'function' || typeof document === 'undefined' || typeof document.createElement !== 'function') return;

    const highlight = document.createElement('div');
    const rect = el.getBoundingClientRect();
    highlight.style.cssText = `
      position: fixed;
      top: ${rect.top}px;
      left: ${rect.left}px;
      width: ${rect.width}px;
      height: ${rect.height}px;
      border: 2px solid #a855f7;
      background: rgba(168, 85, 247, 0.25);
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
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
    `;

    this.shadowRoot = this.controlHost.attachShadow({ mode: 'open' });
    this.renderControlMarkup();
    document.body.appendChild(this.controlHost);

    this.timerInterval = setInterval(() => {
      this.updateTimerDisplay();
    }, 1000);
  }

  private static dragController: DraggableController | null = null;

  private static renderControlMarkup() {
    if (!this.shadowRoot || !this.controlHost) return;

    this.dragController?.destroy();
    this.dragController = null;
    if (typeof (this.shadowRoot as any).replaceChildren === 'function') {
      (this.shadowRoot as any).replaceChildren();
    } else {
      while (this.shadowRoot.firstChild) {
        this.shadowRoot.removeChild(this.shadowRoot.firstChild);
      }
    }

    const style = document.createElement('style');
    style.textContent = `
      .recorder-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        background: #090d16;
        color: #f1f5f9;
        border: 1px solid #4338ca;
        padding: 8px 14px;
        border-radius: 9999px;
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.7), 0 8px 10px -6px rgba(0, 0, 0, 0.7);
        font-size: 12px;
        user-select: none;
        cursor: grab;
      }
      .grip {
        color: #64748b;
        font-size: 12px;
        line-height: 1;
        letter-spacing: -1px;
        padding-right: 2px;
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
        transition: all 0.15s;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .btn:hover {
        background: #334155;
        color: #ffffff;
      }
      .btn-pause {
        background: #2e1065;
        border-color: #6b21a8;
        color: #e9d5ff;
      }
      .btn-pause:hover {
        background: #3b0764;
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
    `;

    const bar = document.createElement('div');
    bar.className = 'recorder-bar';
    bar.title = 'Drag to move · Double-click to reset position';

    const grip = document.createElement('span');
    grip.className = 'grip';
    grip.textContent = '⋮⋮';

    const dot = document.createElement('div');
    dot.id = 'rec-dot';
    dot.className = 'dot';

    const timer = document.createElement('div');
    timer.id = 'rec-timer';
    timer.className = 'timer';
    timer.textContent = '00:00';

    const countBadge = document.createElement('div');
    countBadge.id = 'rec-count';
    countBadge.className = 'badge';
    countBadge.textContent = '0 actions';

    const feedback = document.createElement('div');
    feedback.id = 'rec-feedback';
    feedback.style.cssText =
      'color:#38bdf8;font-size:11px;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;';
    feedback.textContent = 'Hover & tap Ctrl';

    const mkBtn = (id: string, className: string, label: string, title?: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = className;
      b.textContent = label;
      if (title) b.title = title;
      return b;
    };

    const btnPause = mkBtn('btn-pause', 'btn btn-pause', '⏸ Pause', 'Pause / Resume recording (F8 / Alt+P)');
    const btnCtrl = mkBtn(
      'btn-ctrl-mode',
      'btn',
      '⌨ Ctrl: ON',
      'Move mouse & tap Ctrl to capture Left Click, Shift+Ctrl for Hover/Pos, Alt+Ctrl for Right Click without clicking the page'
    );
    const btnUndo = mkBtn('btn-undo', 'btn', '⎌ Undo', 'Undo last action');
    const btnInspect = mkBtn('btn-inspect', 'btn', '🎯 Pick', 'Inspect & copy selector (Click or tap Ctrl)');
    const btnSnapshot = mkBtn('btn-snapshot', 'btn', '📸 Snapshot', 'Snapshot all filled form fields');
    const btnWait = mkBtn('btn-wait', 'btn', '+ Wait', 'Add 2 second wait');
    const btnFinish = mkBtn('btn-finish', 'btn btn-finish', 'Finish & Save');
    const btnCancel = mkBtn('btn-cancel', 'btn btn-cancel', 'Cancel');

    bar.append(
      grip,
      dot,
      timer,
      countBadge,
      feedback,
      btnPause,
      btnCtrl,
      btnUndo,
      btnInspect,
      btnSnapshot,
      btnWait,
      btnFinish,
      btnCancel
    );
    this.shadowRoot.appendChild(style);
    this.shadowRoot.appendChild(bar);

    this.dragController = makeElementDraggable({
      target: this.controlHost,
      handle: bar,
      storageKey: 'autobrow_pos_recorder_bar',
    });

    btnPause.addEventListener('click', () => {
      if (this.isPaused) this.resume();
      else this.pause();
    });
    btnCtrl.addEventListener('click', () => this.toggleCtrlCaptureMode());
    btnUndo.addEventListener('click', () => this.undoLastAction());
    btnInspect.addEventListener('click', () => this.toggleInspectMode());
    btnSnapshot.addEventListener('click', () => this.snapshotFilledFields());
    btnWait.addEventListener('click', () => this.addWait(2000));
    btnFinish.addEventListener('click', () => {
      const recorded = this.stop();
      const code = this.generateUserScript(recorded);
      const macroWorkflow = this.generateMacroWorkflow(recorded);
      sendRuntimeMessage({
        type: 'FINISH_RECORDING_SESSION',
        scriptCode: code,
        macroWorkflow,
        actions: recorded,
      });
    });
    btnCancel.addEventListener('click', () => this.stop());
  }

  private static updateActionFeedback(msg: string) {
    if (!this.shadowRoot) return;
    const fb = this.shadowRoot.getElementById('rec-feedback');
    if (fb) {
      fb.innerText = msg;
      fb.style.opacity = '1';
      clearTimeout((fb as any)._timeout);
      (fb as any)._timeout = setTimeout(() => {
        if (fb) fb.innerText = this.isPaused ? 'Paused' : 'Ready';
      }, 2500);
    }
  }

  private static updateControlUI() {
    if (!this.shadowRoot) return;

    const dot = this.shadowRoot.getElementById('rec-dot');
    const pauseBtn = this.shadowRoot.getElementById('btn-pause');
    const ctrlBtn = this.shadowRoot.getElementById('btn-ctrl-mode');
    const countBadge = this.shadowRoot.getElementById('rec-count');

    if (dot) {
      if (this.isPaused) dot.classList.add('paused');
      else dot.classList.remove('paused');
    }

    if (pauseBtn) {
      pauseBtn.innerText = this.isPaused ? '▶ Resume' : '⏸ Pause';
    }

    if (ctrlBtn) {
      ctrlBtn.innerText = this.ctrlCaptureEnabled ? '⌨ Ctrl: ON' : '⌨ Ctrl: OFF';
      ctrlBtn.style.borderColor = this.ctrlCaptureEnabled ? '#6366f1' : '#334155';
      ctrlBtn.style.color = this.ctrlCaptureEnabled ? '#c7d2fe' : '#94a3b8';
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
    this.dragController?.destroy();
    this.dragController = null;
    this.controlHost?.remove();
    this.controlHost = null;
    this.shadowRoot = null;
    this.stopInspecting();
  }
}
