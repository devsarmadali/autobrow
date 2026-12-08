import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ActionRecorderEngine } from '../src/utils/automation-modules/action-recorder';
import { ElementPicker } from '../src/utils/automation-modules/element-picker';
import { MacroEngine, MacroWorkflow } from '../src/utils/automation-modules/macro-engine';
import { createAutobrowHelper } from '../src/utils/automation-helpers';

class MockEvent {
  type: string;
  bubbles: boolean;
  cancelable: boolean;
  target: any = null;
  currentTarget: any = null;
  defaultPrevented = false;
  constructor(type: string, init: any = {}) {
    this.type = type;
    this.bubbles = !!init.bubbles;
    this.cancelable = !!init.cancelable;
    Object.assign(this, init);
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {}
}

class MockMouseEvent extends MockEvent {}
class MockKeyboardEvent extends MockEvent {}
class MockInputEvent extends MockEvent {}

class MockElement {
  nodeType = 1;
  tagName: string;
  id = '';
  name = '';
  className = '';
  textContent = '';
  innerText = '';
  innerHTML = '';
  href = '';
  src = '';
  attributes: Record<string, string> = {};
  children: MockElement[] = [];
  parentElement: MockElement | null = null;
  style: Record<string, string> = {};
  scrollTop = 0;
  scrollLeft = 0;
  scrollHeight = 100;
  clientHeight = 100;
  isContentEditable = false;
  listeners: Record<string, Function[]> = {};
  docRef: MockDocument | null = null;

  classList = {
    contains: (cls: string) => this.className.split(/\s+/).includes(cls),
    add: (cls: string) => {
      if (!this.classList.contains(cls)) this.className = `${this.className} ${cls}`.trim();
    },
    remove: (cls: string) => {
      this.className = this.className
        .split(/\s+/)
        .filter((c) => c !== cls)
        .join(' ');
    },
    [Symbol.iterator]: () => this.className.split(/\s+/).filter(Boolean)[Symbol.iterator](),
  };

  constructor(tagName: string, attrs: Record<string, any> = {}, docRef?: MockDocument) {
    this.tagName = tagName.toUpperCase();
    this.docRef = docRef || null;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'id') this.id = v;
      else if (k === 'className' || k === 'class') this.className = v;
      else if (k === 'textContent') {
        this.textContent = v;
        this.innerText = v;
      } else if (k === 'name') {
        this.name = v;
        this.attributes.name = v;
      } else if (k === 'href') {
        this.href = v;
        this.attributes.href = v;
      } else if (k === 'style') {
        this.style = { ...v };
      } else if (k === 'rect') {
        this._rect = v;
      } else {
        this.attributes[k] = String(v);
      }
    }
  }

  _rect = { left: 100, top: 100, width: 120, height: 36, right: 220, bottom: 136 };

  getBoundingClientRect() {
    return this._rect;
  }

  getAttribute(key: string): string | null {
    if (key === 'id') return this.id || null;
    if (key === 'class') return this.className || null;
    if (key === 'name') return this.name || this.attributes.name || null;
    if (key === 'href') return this.href || this.attributes.href || null;
    return this.attributes[key] ?? null;
  }

  setAttribute(key: string, val: string) {
    this.attributes[key] = String(val);
    if (key === 'id') this.id = String(val);
    if (key === 'class') this.className = String(val);
    if (key === 'name') this.name = String(val);
  }

  appendChild(child: MockElement) {
    child.parentElement = this;
    child.docRef = this.docRef;
    this.children.push(child);
    return child;
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
  }

  addEventListener(type: string, fn: Function) {
    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(fn);
  }

  removeEventListener(type: string, fn: Function) {
    if (this.listeners[type]) {
      this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
    }
  }

  dispatchEvent(ev: any): boolean {
    if (!ev.target) ev.target = this;
    ev.currentTarget = this;

    // Fire capture listeners on document first (mimicking browser event propagation)
    if (this.docRef) {
      this.docRef._fireCaptureListeners(ev);
    }

    const handlers = this.listeners[ev.type] || [];
    for (const h of handlers) {
      h.call(this, ev);
    }

    if (ev.bubbles && this.parentElement) {
      this.parentElement.dispatchEventBubbleOnly(ev);
    }
    return !ev.defaultPrevented;
  }

  dispatchEventBubbleOnly(ev: any) {
    ev.currentTarget = this;
    const handlers = this.listeners[ev.type] || [];
    for (const h of handlers) h.call(this, ev);
    if (ev.bubbles && this.parentElement) this.parentElement.dispatchEventBubbleOnly(ev);
  }

  matches(sel: string): boolean {
    return sel.split(',').some((part) => this._matchesSingle(part.trim()));
  }

  _matchesSingle(sel: string): boolean {
    if (!sel) return false;
    if (sel === '*') return true;

    let remaining = sel;

    // :not(...) MUST be evaluated and stripped before top-level attribute/class checks
    const notMatches = [...remaining.matchAll(/:not\(([^)]+)\)/g)];
    for (const m of notMatches) {
      if (this._matchesSingle(m[1])) return false;
      remaining = remaining.replace(m[0], '');
    }

    // Attribute checks [k="v"] or [k]
    const attrMatches = [...remaining.matchAll(/\[([^\]=]+)(?:=["']([^"']*)["'])?\]/g)];
    for (const m of attrMatches) {
      const attrName = m[1].trim();
      const attrVal = m[2];
      const actual = this.getAttribute(attrName) ?? (this as any)[attrName];
      if (attrVal !== undefined) {
        if (String(actual ?? '') !== attrVal) return false;
      } else if (actual == null) {
        return false;
      }
      remaining = remaining.replace(m[0], '');
    }

    // ID checks
    const idMatch = remaining.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (this.id !== idMatch[1]) return false;
      remaining = remaining.replace(idMatch[0], '');
    }

    // Class checks
    const clsMatches = [...remaining.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    for (const m of clsMatches) {
      if (!this.classList.contains(m[1])) return false;
      remaining = remaining.replace(m[0], '');
    }

    // Tag check
    const tag = remaining.trim().toUpperCase();
    if (tag && tag !== this.tagName) return false;

    return true;
  }

  closest(sel: string): MockElement | null {
    let curr: MockElement | null = this;
    while (curr) {
      if (curr.matches(sel)) return curr;
      curr = curr.parentElement;
    }
    return null;
  }

  querySelector(sel: string): MockElement | null {
    for (const child of this.children) {
      if (child.matches(sel)) return child;
      const deep = child.querySelector(sel);
      if (deep) return deep;
    }
    return null;
  }

  querySelectorAll(sel: string): MockElement[] {
    const out: MockElement[] = [];
    const walk = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matches(sel)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  focus() {}
  blur() {}
  scrollIntoView() {}
}

class MockHTMLElement extends MockElement {}

class MockHTMLInputElement extends MockHTMLElement {
  _value = '';
  type = 'text';
  placeholder = '';
  constructor(attrs: Record<string, any> = {}, docRef?: MockDocument) {
    super('INPUT', attrs, docRef);
    if (attrs.value != null) this._value = String(attrs.value);
    if (attrs.type) this.type = attrs.type;
    if (attrs.placeholder) this.placeholder = attrs.placeholder;
  }
  get value() {
    return this._value;
  }
  set value(v: string) {
    this._value = String(v);
  }
  getAttribute(key: string): string | null {
    if (key === 'type') return this.type;
    if (key === 'placeholder') return this.placeholder || null;
    return super.getAttribute(key);
  }
}

class MockHTMLTextAreaElement extends MockHTMLInputElement {
  constructor(attrs: Record<string, any> = {}, docRef?: MockDocument) {
    super(attrs, docRef);
    this.tagName = 'TEXTAREA';
  }
}

class MockHTMLSelectElement extends MockHTMLElement {
  options: Array<{ value: string; text: string }> = [];
  _value = '';
  constructor(attrs: Record<string, any> = {}, options: Array<{ value: string; text: string }> = [], docRef?: MockDocument) {
    super('SELECT', attrs, docRef);
    this.options = options;
    this._value = attrs.value ?? options[0]?.value ?? '';
  }
  get value() {
    return this._value;
  }
  set value(v: string) {
    this._value = v;
  }
  get selectedIndex() {
    return Math.max(
      0,
      this.options.findIndex((o) => o.value === this._value)
    );
  }
}

class MockDocument {
  title = 'Autobrow Smoke Portal';
  documentElement: MockHTMLElement;
  body: MockHTMLElement;
  activeElement: any = null;
  listeners: Record<string, Function[]> = {};

  constructor() {
    this.documentElement = new MockHTMLElement('HTML', {}, this);
    this.body = new MockHTMLElement('BODY', {}, this);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }

  createElement(tag: string) {
    return new MockHTMLElement(tag, {}, this);
  }

  addEventListener(type: string, fn: Function) {
    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(fn);
  }

  removeEventListener(type: string, fn: Function) {
    if (this.listeners[type]) {
      this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
    }
  }

  _fireCaptureListeners(ev: any) {
    const handlers = this.listeners[ev.type] || [];
    for (const h of [...handlers]) {
      h(ev);
    }
  }

  dispatchEvent(ev: any) {
    if (!ev.target) ev.target = this;
    this._fireCaptureListeners(ev);
    return !ev.defaultPrevented;
  }

  querySelector(sel: string): MockElement | null {
    return this.body.querySelector(sel);
  }

  querySelectorAll(sel: string): MockElement[] {
    return this.body.querySelectorAll(sel);
  }

  getElementById(id: string): MockElement | null {
    return this.querySelector(`#${id}`);
  }

  elementFromPoint() {
    return null;
  }
}

describe('End-to-End Macro Recording & Browser Execution Smoke Tests', () => {
  const savedGlobals: Record<string, any> = {};
  const globalKeys = [
    'document',
    'window',
    'Element',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLTextAreaElement',
    'HTMLSelectElement',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'InputEvent',
  ];

  let doc: MockDocument;
  let win: any;

  beforeEach(() => {
    for (const k of globalKeys) {
      savedGlobals[k] = (globalThis as any)[k];
    }

    doc = new MockDocument();
    const sessionStore = new Map<string, string>();
    const winListeners: Record<string, Function[]> = {};
    win = {
      location: {
        href: 'https://app.example.com/portal',
        hostname: 'app.example.com',
      },
      sessionStorage: {
        getItem: (key: string) => (sessionStore.has(key) ? sessionStore.get(key)! : null),
        setItem: (key: string, value: string) => {
          sessionStore.set(key, String(value));
        },
        removeItem: (key: string) => {
          sessionStore.delete(key);
        },
      },
      innerWidth: 1280,
      innerHeight: 800,
      scrollX: 0,
      scrollY: 0,
      addEventListener: (type: string, fn: Function) => {
        winListeners[type] = winListeners[type] || [];
        winListeners[type].push(fn);
      },
      removeEventListener: (type: string, fn: Function) => {
        if (winListeners[type]) {
          winListeners[type] = winListeners[type].filter((f) => f !== fn);
        }
      },
      dispatchEvent: (ev: any) => {
        if (!ev.target) ev.target = win;
        for (const h of winListeners[ev.type] || []) h(ev);
      },
      scrollTo: (opts: { left?: number; top?: number } | number, y?: number) => {
        if (typeof opts === 'number') {
          win.scrollX = opts;
          win.scrollY = y ?? win.scrollY;
        } else if (opts) {
          if (opts.left != null) win.scrollX = opts.left;
          if (opts.top != null) win.scrollY = opts.top;
        }
      },
      scrollBy: (opts: { left?: number; top?: number } | number, y?: number) => {
        if (typeof opts === 'number') {
          win.scrollX += opts;
          win.scrollY += y ?? 0;
        } else if (opts) {
          win.scrollX += opts.left || 0;
          win.scrollY += opts.top || 0;
        }
      },
      getComputedStyle: (el: any) => ({
        color: el.style?.color || 'rgb(15, 23, 42)',
        backgroundColor: el.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
      }),
    };

    (globalThis as any).document = doc;
    (globalThis as any).window = win;
    (globalThis as any).Element = MockElement;
    (globalThis as any).HTMLElement = MockHTMLElement;
    (globalThis as any).HTMLInputElement = MockHTMLInputElement;
    (globalThis as any).HTMLTextAreaElement = MockHTMLTextAreaElement;
    (globalThis as any).HTMLSelectElement = MockHTMLSelectElement;
    (globalThis as any).Event = MockEvent;
    (globalThis as any).MouseEvent = MockMouseEvent;
    (globalThis as any).KeyboardEvent = MockKeyboardEvent;
    (globalThis as any).InputEvent = MockInputEvent;

    ActionRecorderEngine.stop();
  });

  afterEach(() => {
    ActionRecorderEngine.stop();
    for (const k of globalKeys) {
      (globalThis as any)[k] = savedGlobals[k];
    }
  });

  function mountSamplePortal() {
    const hoverMenu = new MockHTMLElement('BUTTON', { id: 'hover-menu', textContent: 'Actions Menu' }, doc);
    const openBtn = new MockHTMLElement(
      'BUTTON',
      { id: 'open-btn', class: 'primary-cta', textContent: 'Open Editor', 'data-testid': 'open-editor-btn' },
      doc
    );
    const rowCard = new MockHTMLElement('DIV', { id: 'row-card', class: 'data-row', textContent: 'Invoice #402' }, doc);
    const canvasNode = new MockHTMLElement('DIV', { id: 'canvas-node', class: 'node-item', textContent: 'Workflow Node' }, doc);
    const emailInput = new MockHTMLInputElement(
      { id: 'email-input', name: 'email', type: 'email', placeholder: 'Work email' },
      doc
    );
    const notesArea = new MockHTMLTextAreaElement({ id: 'notes-area', name: 'notes', placeholder: 'Notes' }, doc);
    const roleSelect = new MockHTMLSelectElement(
      { id: 'role-select', name: 'role' },
      [
        { value: 'viewer', text: 'Viewer' },
        { value: 'editor', text: 'Editor' },
        { value: 'admin', text: 'Administrator' },
      ],
      doc
    );
    const unrelatedAd = new MockHTMLElement('A', { id: 'unrelated-ad', textContent: 'Promo Banner' }, doc);
    const priceBadge = new MockHTMLElement('SPAN', { id: 'price-badge', textContent: '$249.00' }, doc);
    const downloadLink = new MockHTMLElement('A', { id: 'download-link', href: 'https://cdn.example.com/report.pdf', textContent: 'Download Report' }, doc);

    [hoverMenu, openBtn, rowCard, canvasNode, emailInput, notesArea, roleSelect, unrelatedAd, priceBadge, downloadLink].forEach((el) =>
      doc.body.appendChild(el)
    );

    return { hoverMenu, openBtn, rowCard, canvasNode, emailInput, notesArea, roleSelect, unrelatedAd, priceBadge, downloadLink };
  }

  it('smoke tests full recording lifecycle (left/right/dblclick, hover, scroll coalescing, typing, paste, select, keypress, pause/resume, undo, snapshot) -> script & MacroWorkflow', async () => {
    const dom = mountSamplePortal();

    const started = ActionRecorderEngine.start({
      showFloatingControl: false,
      captureHover: true,
      minScrollDelta: 100,
    });
    expect(started).toBe(true);

    // 1. Hover (ActionRecorder requires 600ms dwell threshold)
    dom.hoverMenu.dispatchEvent(new MockMouseEvent('mousemove', { clientX: 120, clientY: 110 }));
    await new Promise((r) => setTimeout(r, 680));

    // 2. Left click & Right click & Double click
    dom.openBtn.dispatchEvent(new MockMouseEvent('click', { bubbles: true, clientX: 140, clientY: 115 }));
    dom.rowCard.dispatchEvent(new MockMouseEvent('contextmenu', { bubbles: true, clientX: 150, clientY: 120, button: 2 }));
    dom.canvasNode.dispatchEvent(new MockMouseEvent('dblclick', { bubbles: true, clientX: 160, clientY: 130, detail: 2 }));

    // 3. Scroll window twice -> should record and coalesce consecutive window scrolls
    win.scrollY = 260;
    doc.dispatchEvent(new MockEvent('scroll'));
    win.scrollY = 520;
    doc.dispatchEvent(new MockEvent('scroll'));

    // 4. Typing, Paste, Select, Shortcut Keypress
    dom.emailInput.value = 'ops@autobrow.io';
    dom.emailInput.dispatchEvent(new MockEvent('input', { bubbles: true }));

    dom.notesArea.value = 'Monthly automation batch';
    dom.notesArea.dispatchEvent(
      new MockEvent('paste', {
        bubbles: true,
        clipboardData: { getData: () => 'Monthly automation batch' },
      })
    );

    dom.roleSelect.value = 'admin';
    dom.roleSelect.dispatchEvent(new MockEvent('change', { bubbles: true }));

    dom.emailInput.dispatchEvent(new MockKeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true }));

    // 5. Pause -> perform unrelated side action -> Resume
    ActionRecorderEngine.pause();
    dom.unrelatedAd.dispatchEvent(new MockMouseEvent('click', { bubbles: true, clientX: 20, clientY: 20 }));
    win.scrollY = 900;
    doc.dispatchEvent(new MockEvent('scroll'));
    ActionRecorderEngine.resume();

    // 6. Snapshot filled fields, test Undo, and re-capture
    const snap = ActionRecorderEngine.snapshotFilledFields();
    expect(Object.keys(snap).length).toBeGreaterThanOrEqual(2);
    const undone = ActionRecorderEngine.undoLastAction();
    expect(undone?.type).toBe('snapshotFields');
    ActionRecorderEngine.snapshotFilledFields();

    const recorded = ActionRecorderEngine.stop();

    // Assertions on recorded trace
    expect(recorded.some((a) => a.type === 'hover' && a.selector.includes('hover-menu'))).toBe(true);
    expect(recorded.some((a) => a.type === 'click' && a.clickType === 'left' && a.selector.includes('open-btn'))).toBe(true);
    expect(recorded.some((a) => a.type === 'click' && a.clickType === 'right' && a.selector.includes('row-card'))).toBe(true);
    expect(recorded.some((a) => a.type === 'click' && a.clickType === 'double' && a.selector.includes('canvas-node'))).toBe(true);

    const scrollActions = recorded.filter((a) => a.type === 'scroll');
    expect(scrollActions.length).toBe(1);
    expect(scrollActions[0].value).toBe('520');

    expect(recorded.some((a) => a.type === 'type' && a.value === 'ops@autobrow.io')).toBe(true);
    expect(recorded.some((a) => a.type === 'type' && a.value === 'Monthly automation batch')).toBe(true);
    expect(recorded.some((a) => a.type === 'select' && a.value === 'admin')).toBe(true);
    expect(recorded.some((a) => a.type === 'keypress' && a.ctrlKey && a.key === 'Enter')).toBe(true);
    expect(recorded.some((a) => a.type === 'snapshotFields')).toBe(true);

    // Paused side actions must never be recorded
    expect(recorded.some((a) => a.selector?.includes('unrelated-ad'))).toBe(false);

    // Synthesize both UserScript and visual MacroWorkflow
    const scriptCode = ActionRecorderEngine.generateUserScript(recorded, {
      scriptName: 'Portal Smoke Flow',
      targetUrl: 'https://app.example.com/portal',
    });
    expect(scriptCode).toContain('await autobrow.humanClick');
    expect(scriptCode).toContain('await autobrow.rightClick');
    expect(scriptCode).toContain('await autobrow.doubleClick');
    expect(scriptCode).toContain("window.scrollBy({ top: 520, behavior: 'smooth' });");
    expect(scriptCode).toContain('autobrow.fillFormFields(');

    const workflow = ActionRecorderEngine.generateMacroWorkflow(recorded, {
      name: 'Portal Smoke Macro',
      targetUrl: 'https://app.example.com/portal',
    });
    expect(workflow.steps.some((s) => s.type === 'scroll' && s.options?.scrollY === 520)).toBe(true);
    expect(workflow.steps.some((s) => s.type === 'click' && s.fingerprint?.testId === 'open-editor-btn')).toBe(true);
  });

  it('smoke tests live MacroEngine.executeWorkflow DOM mutations, async element wait polling, extract, and strict failure reporting', async () => {
    const dom = mountSamplePortal();

    const eventsLog: string[] = [];
    dom.openBtn.addEventListener('click', () => eventsLog.push('left-clicked'));
    dom.rowCard.addEventListener('contextmenu', () => eventsLog.push('right-clicked'));
    dom.canvasNode.addEventListener('dblclick', () => eventsLog.push('double-clicked'));
    dom.hoverMenu.addEventListener('mouseover', () => eventsLog.push('hovered'));
    dom.emailInput.addEventListener('keydown', (e: any) => {
      if (e.ctrlKey && e.key === 'Enter') eventsLog.push('ctrl-enter');
    });

    const sentMessages: any[] = [];
    const autobrow = createAutobrowHelper('smoke_runner', async (msg) => {
      sentMessages.push(msg);
      return { success: true, downloadId: 77 };
    });

    // Trigger delayed modal button insertion after 100ms to test real polling inside wait/click
    setTimeout(() => {
      const delayedBtn = new MockHTMLElement('BUTTON', { id: 'async-confirm-btn', textContent: 'Confirm Async' }, doc);
      delayedBtn.addEventListener('click', () => eventsLog.push('async-confirm-clicked'));
      doc.body.appendChild(delayedBtn);
    }, 100);

    const workflow: MacroWorkflow = {
      id: 'wf_smoke_replay',
      name: 'Smoke Replay Suite',
      description: 'Executes all native browser actions against live DOM',
      targetUrl: 'https://app.example.com/portal',
      runAtUrlMatch: 'https://app.example.com/*',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      steps: [
        { id: '1', type: 'hover', selector: '#hover-menu', delayMs: 0 },
        { id: '2', type: 'click', selector: '#open-btn', options: { clickType: 'left' }, delayMs: 0 },
        { id: '3', type: 'click', selector: '#row-card', options: { clickType: 'right' }, delayMs: 0 },
        { id: '4', type: 'click', selector: '#canvas-node', options: { clickType: 'double' }, delayMs: 0 },
        { id: '5', type: 'type', selector: '#email-input', value: 'enterprise@autobrow.dev', delayMs: 0 },
        { id: '6', type: 'select', selector: '#role-select', value: 'admin', delayMs: 0 },
        { id: '7', type: 'keypress', selector: '#email-input', value: 'Enter', options: { ctrlKey: true }, delayMs: 0 },
        {
          id: '8',
          type: 'snapshotFields',
          options: { fields: { '#notes-area': 'Snapshot Batch Payload' } },
          delayMs: 0,
        },
        { id: '9', type: 'scroll', options: { scrollY: 450 }, delayMs: 0 },
        { id: '10', type: 'wait', selector: '#async-confirm-btn', timeoutMs: 2000, delayMs: 0 },
        { id: '11', type: 'click', selector: '#async-confirm-btn', delayMs: 0 },
        {
          id: '12',
          type: 'extract',
          selector: '#price-badge',
          options: { variableName: 'totalPrice', attribute: 'text' },
          delayMs: 0,
        },
        {
          id: '13',
          type: 'extract',
          selector: '#email-input',
          options: { variableName: 'capturedEmail', attribute: 'value' },
          delayMs: 0,
        },
        {
          id: '14',
          type: 'extract',
          selector: '#download-link',
          options: { variableName: 'reportHref', attribute: 'href' },
          delayMs: 0,
        },
        { id: '15', type: 'download', selector: '#download-link', options: { filename: 'report.pdf' }, delayMs: 0 },
        { id: '16', type: 'toast', value: 'Smoke run complete!', delayMs: 0 },
      ],
    };

    const result = await MacroEngine.executeWorkflow(workflow, autobrow);

    expect(result.success).toBe(true);
    expect(result.executedSteps).toBe(workflow.steps.length);
    expect(eventsLog).toEqual([
      'hovered',
      'left-clicked',
      'right-clicked',
      'double-clicked',
      'ctrl-enter',
      'async-confirm-clicked',
    ]);
    expect(dom.emailInput.value).toBe('enterprise@autobrow.dev');
    expect(dom.roleSelect.value).toBe('admin');
    expect(dom.notesArea.value).toBe('Snapshot Batch Payload');
    expect(win.scrollY).toBe(450);
    expect(result.extractedData).toEqual({
      totalPrice: '$249.00',
      capturedEmail: 'enterprise@autobrow.dev',
      reportHref: 'https://cdn.example.com/report.pdf',
    });
    expect(sentMessages.some((m) => m.type === 'DOWNLOAD_FILE' && m.url === 'https://cdn.example.com/report.pdf')).toBe(true);
    expect(doc.getElementById('autobrow-toast-container')).not.toBeNull();

    // Verify missing elements fail loudly instead of silently passing
    const brokenWorkflow: MacroWorkflow = {
      ...workflow,
      steps: [
        { id: 'bad_1', type: 'click', label: 'Ghost button', selector: '#does-not-exist', timeoutMs: 80, delayMs: 0 },
      ],
    };
    const failedResult = await MacroEngine.executeWorkflow(brokenWorkflow, autobrow);
    expect(failedResult.success).toBe(false);
    expect(failedResult.executedSteps).toBe(0);
    expect(failedResult.message).toContain('Ghost button');
  });

  it('smoke tests self-healing execution when target element ID and classes mutate completely', async () => {
    const checkoutBtn = new MockHTMLElement(
      'BUTTON',
      {
        id: 'legacy-checkout-btn',
        class: 'btn-primary rounded-lg',
        textContent: 'Complete Order',
        style: { color: 'rgb(255, 255, 255)', backgroundColor: 'rgb(79, 70, 229)' },
      },
      doc
    );
    doc.body.appendChild(checkoutBtn);

    const fingerprint = ActionRecorderEngine.captureFingerprint(checkoutBtn as any);

    // Mutate element identity completely (simulating Tailwind/CSS refactor or SPA deploy)
    checkoutBtn.id = 'btn-obfuscated-x92k';
    checkoutBtn.className = 'css-19z8q';

    let clickedAfterMutation = false;
    checkoutBtn.addEventListener('click', () => {
      clickedAfterMutation = true;
    });

    const autobrow = createAutobrowHelper('self_heal_test', async () => ({ success: true }));
    const res = await MacroEngine.executeStep(
      {
        id: 'heal_1',
        type: 'click',
        selector: '#legacy-checkout-btn',
        fingerprint,
        timeoutMs: 0,
      },
      autobrow
    );

    expect(res.success).toBe(true);
    expect(clickedAfterMutation).toBe(true);
  });

  it('persists and auto-resumes macro recording across sub-URL domain navigation', async () => {
    const dom = mountSamplePortal();

    const started = ActionRecorderEngine.start({
      showFloatingControl: false,
      captureHover: false,
    });
    expect(started).toBe(true);
    expect(ActionRecorderEngine.isCurrentlyRecording()).toBe(true);

    // Step 1 on root portal URL
    dom.openBtn.dispatchEvent(new MockMouseEvent('click', { bubbles: true, clientX: 140, clientY: 115 }));
    expect(ActionRecorderEngine.getActions().some((a) => a.type === 'click')).toBe(true);

    // Simulate leaving current page for a sub-URL within the same domain
    ActionRecorderEngine.suspendMemoryForNavigation();
    expect(ActionRecorderEngine.isCurrentlyRecording()).toBe(false);
    expect(win.sessionStorage.getItem('autobrow_active_recording_session')).toBeTruthy();

    // Simulate new sub-URL page load
    win.location.href = 'https://app.example.com/portal/checkout/step-2';
    win.location.hostname = 'app.example.com';

    const restored = await ActionRecorderEngine.restoreSessionIfActive();
    expect(restored).toBe(true);
    expect(ActionRecorderEngine.isCurrentlyRecording()).toBe(true);

    // Step 2 on the sub-URL page
    dom.emailInput.value = 'suburl@autobrow.io';
    dom.emailInput.dispatchEvent(new MockEvent('input', { bubbles: true }));

    const actions = ActionRecorderEngine.stop();
    expect(win.sessionStorage.getItem('autobrow_active_recording_session')).toBeNull();
    expect(actions.some((a) => a.type === 'click')).toBe(true);
    expect(
      actions.some((a) => a.type === 'navigate' && a.value === 'https://app.example.com/portal/checkout/step-2')
    ).toBe(true);
    expect(actions.some((a) => a.type === 'type' && a.value === 'suburl@autobrow.io')).toBe(true);

    const generatedScript = ActionRecorderEngine.generateUserScript(actions, {
      scriptName: 'Multi-Page Sub-URL Flow',
      targetUrl: 'https://app.example.com/portal',
    });
    expect(generatedScript).toContain('https://app.example.com/portal/checkout/step-2');
    expect(generatedScript).toContain('suburl@autobrow.io');

    const generatedWorkflow = ActionRecorderEngine.generateMacroWorkflow(actions, {
      name: 'Multi-Page Sub-URL Workflow',
      targetUrl: 'https://app.example.com/portal',
    });
    expect(generatedWorkflow.steps.some((s) => s.type === 'click')).toBe(true);
    expect(
      generatedWorkflow.steps.some(
        (s) => s.type === 'sleep' && (s.label || '').includes('/portal/checkout/step-2')
      )
    ).toBe(true);
    expect(generatedWorkflow.steps.some((s) => s.type === 'type' && s.value === 'suburl@autobrow.io')).toBe(true);
  });

  it('captures hovered elements and coordinates via solo Ctrl-tap and F4 without firing DOM clicks, while keeping Ctrl+Enter working', () => {
    const dom = mountSamplePortal();
    const dangerLink = new MockHTMLElement(
      'A',
      {
        id: 'danger-link',
        href: '/logout',
        textContent: 'Sign Out',
        rect: { left: 200, top: 140, width: 120, height: 40, right: 320, bottom: 180 },
      },
      doc
    );
    let nativeDomClicks = 0;
    dangerLink.addEventListener('click', () => {
      nativeDomClicks++;
    });
    doc.body.appendChild(dangerLink);

    ActionRecorderEngine.start({
      showFloatingControl: false,
      captureHover: false,
      ctrlCaptureEnabled: true,
    });
    expect(ActionRecorderEngine.isCtrlCaptureEnabled()).toBe(true);

    // Move mouse over #danger-link and tap Control without clicking
    dangerLink.dispatchEvent(new MockMouseEvent('mousemove', { bubbles: true, clientX: 245, clientY: 165 }));
    doc.dispatchEvent(
      new MockKeyboardEvent('keydown', {
        key: 'Control',
        code: 'ControlLeft',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
    doc.dispatchEvent(
      new MockKeyboardEvent('keyup', {
        key: 'Control',
        code: 'ControlLeft',
        ctrlKey: false,
        bubbles: true,
        cancelable: true,
      })
    );

    expect(nativeDomClicks).toBe(0);

    // Move mouse over #row-card and press F4 to capture hover/position without clicking
    dom.rowCard.dispatchEvent(new MockMouseEvent('mousemove', { bubbles: true, clientX: 320, clientY: 240 }));
    doc.dispatchEvent(
      new MockKeyboardEvent('keydown', { key: 'F4', code: 'F4', bubbles: true, cancelable: true })
    );

    // Ctrl+Enter shortcut should record keypress without triggering solo Ctrl-tap click
    dom.emailInput.dispatchEvent(
      new MockKeyboardEvent('keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true, bubbles: true })
    );
    dom.emailInput.dispatchEvent(
      new MockKeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true })
    );
    dom.emailInput.dispatchEvent(
      new MockKeyboardEvent('keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false, bubbles: true })
    );

    expect(nativeDomClicks).toBe(0);

    const actions = ActionRecorderEngine.stop();
    const clickActions = actions.filter((a) => a.type === 'click');
    expect(clickActions.length).toBe(1);
    expect(clickActions[0].selector).toContain('danger-link');
    expect(clickActions[0].clickType).toBe('left');
    expect(clickActions[0].coords?.x).toBe(245);
    expect(clickActions[0].coords?.y).toBe(165);
    expect(typeof clickActions[0].coords?.relX).toBe('number');
    expect(typeof clickActions[0].coords?.relY).toBe('number');
    expect(clickActions[0].fingerprint).toBeDefined();

    const hoverAction = actions.find((a) => a.type === 'hover');
    expect(hoverAction).toBeDefined();
    expect(hoverAction?.selector).toContain('row-card');
    expect(hoverAction?.coords?.x).toBe(320);
    expect(hoverAction?.coords?.y).toBe(240);

    const keypressAction = actions.find((a) => a.type === 'keypress' && a.key === 'Enter');
    expect(keypressAction).toBeDefined();
    expect(keypressAction?.ctrlKey).toBe(true);
  });

  it('captures element selector and coordinates in ElementPicker via Ctrl key without triggering DOM click', async () => {
    const dom = mountSamplePortal();
    let openBtnDomClicks = 0;
    dom.openBtn.addEventListener('click', () => {
      openBtnDomClicks++;
    });

    const pickPromise = new ElementPicker().startWithElement();

    dom.openBtn.dispatchEvent(
      new MockMouseEvent('mousemove', { bubbles: true, clientX: 240, clientY: 180 })
    );
    doc.dispatchEvent(
      new MockKeyboardEvent('keydown', {
        key: 'Control',
        code: 'ControlLeft',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
    );

    const picked = await pickPromise;
    expect(openBtnDomClicks).toBe(0);
    expect(picked).not.toBeNull();
    expect(picked?.selector).toBe('#open-btn');
    expect(picked?.element).toBe(dom.openBtn);
    expect(picked?.coords.x).toBe(240);
    expect(picked?.coords.y).toBe(180);
    expect(typeof picked?.coords.relX).toBe('number');
    expect(typeof picked?.coords.relY).toBe('number');
  });
});
