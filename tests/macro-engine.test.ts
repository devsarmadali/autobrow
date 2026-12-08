import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MacroEngine, MacroWorkflow, ElementFingerprint } from '../src/utils/automation-modules/macro-engine';

describe('Macro & Workflow Engine', () => {
  let origDocument: any;
  let origWindow: any;

  beforeEach(() => {
    origDocument = (globalThis as any).document;
    origWindow = (globalThis as any).window;
  });

  afterEach(() => {
    (globalThis as any).document = origDocument;
    (globalThis as any).window = origWindow;
  });

  it('converts visual steps into a valid executable Userscript', () => {
    const workflow: MacroWorkflow = {
      id: 'wf_test',
      name: 'Automated Job Submit',
      description: 'Test workflow',
      targetUrl: 'https://example.com/jobs',
      runAtUrlMatch: 'https://example.com/jobs/*',
      createdAt: 1000,
      updatedAt: 2000,
      steps: [
        { id: '1', type: 'wait', selector: '.apply-form', timeoutMs: 5000 },
        { id: '2', type: 'autofillCV' },
        { id: '3', type: 'type', selector: '#phone', value: '555-1234' },
        { id: '4', type: 'click', selector: 'button[type="submit"]', delayMs: 1000 },
        { id: '5', type: 'keypress', selector: 'textarea#chat', value: 'Enter', options: { ctrlKey: true } },
      ],
    };

    const code = MacroEngine.convertToUserScript(workflow);

    expect(code).toContain('// ==UserScript==');
    expect(code).toContain('// @name         Automated Job Submit');
    expect(code).toContain('// @match        https://example.com/jobs/*');
    expect(code).toContain('await autobrow.waitFor(".apply-form", 5000);');
    expect(code).toContain('await autobrow.smartFillCV();');
    expect(code).toContain('await autobrow.type("#phone", "555-1234");');
    expect(code).toContain('await autobrow.click("button[type=\\"submit\\"]");');
    expect(code).toContain('await autobrow.sleep(1000);');
    expect(code).toContain('ctrlKey: true');
    expect(code).toContain('// ==/UserScript==');
  });

  it('converts native actions: right-click, double-click, hover, and form snapshot', () => {
    const workflow: MacroWorkflow = {
      id: 'wf_native',
      name: 'Native Browser Workflow',
      description: 'Right click, double click, hover, snapshot',
      targetUrl: 'https://example.com/portal',
      runAtUrlMatch: 'https://example.com/*',
      createdAt: 1000,
      updatedAt: 2000,
      steps: [
        {
          id: 's1',
          type: 'click',
          selector: 'tr.row-item',
          options: { clickType: 'right' },
        },
        {
          id: 's2',
          type: 'click',
          selector: 'div.canvas-node',
          options: { clickType: 'double' },
        },
        {
          id: 's3',
          type: 'hover',
          selector: 'div.dropdown-menu',
          options: { coords: { x: 120, y: 340 } },
        },
        {
          id: 's4',
          type: 'snapshotFields',
          options: { fields: { '#input_name': 'Alice', '#input_email': 'alice@example.com' } },
        },
      ],
    };

    const code = MacroEngine.convertToUserScript(workflow);

    expect(code).toContain('await autobrow.rightClick(el_1);');
    expect(code).toContain('await autobrow.doubleClick(el_2);');
    expect(code).toContain('await autobrow.hover(hoverEl_3, {"x":120,"y":340});');
    expect(code).toContain('await autobrow.fillFormFields({"#input_name":"Alice","#input_email":"alice@example.com"});');
  });

  it('resolves elements using multi-strategy smart fingerprints (ID, TestID, Text, Color, Relative Coords)', () => {
    const mockElements: any[] = [
      {
        tagName: 'BUTTON',
        id: 'btn-legacy',
        getAttribute: (attr: string) => (attr === 'data-testid' ? 'submit-order-btn' : null),
        textContent: 'Confirm & Place Order',
      },
      {
        tagName: 'A',
        id: 'link-nav',
        getAttribute: (attr: string) => (attr === 'aria-label' ? 'User Profile Settings' : null),
        textContent: 'Profile',
      },
      {
        tagName: 'DIV',
        id: 'colored-badge',
        getAttribute: () => null,
        textContent: 'VIP Customer',
      },
    ];

    const mockDoc: any = {
      querySelector: (sel: string) => {
        if (sel === '#exact-match') return mockElements[0];
        if (sel.includes('data-testid="submit-order-btn"')) return mockElements[0];
        if (sel.includes('aria-label="User Profile Settings"')) return mockElements[1];
        return null;
      },
      getElementById: (id: string) => {
        return mockElements.find((el) => el.id === id) || null;
      },
      querySelectorAll: (sel: string) => {
        return mockElements;
      },
      elementFromPoint: (x: number, y: number) => {
        if (x === 500 && y === 300) return mockElements[2];
        return null;
      },
    };

    const mockWin: any = {
      innerWidth: 1000,
      innerHeight: 600,
      getComputedStyle: (el: any) => ({
        color: el.id === 'colored-badge' ? 'rgb(129, 140, 248)' : 'rgb(0, 0, 0)',
        backgroundColor: 'rgba(0, 0, 0, 0)',
      }),
    };

    (globalThis as any).document = mockDoc;
    (globalThis as any).window = mockWin;

    // Test 1: Fallback by data-testid
    const fpTestId: ElementFingerprint = {
      tagName: 'button',
      testId: 'submit-order-btn',
    };
    const found1 = MacroEngine.findElementByFingerprint('.broken-hashed-class-xyz', fpTestId);
    expect(found1).toBe(mockElements[0]);

    // Test 2: Fallback by text content substring
    const fpText: ElementFingerprint = {
      tagName: 'button',
      textContent: 'Place Order',
    };
    const found2 = MacroEngine.findElementByFingerprint('', fpText);
    expect(found2).toBe(mockElements[0]);

    // Test 3: Fallback by aria-label
    const fpAria: ElementFingerprint = {
      tagName: 'a',
      ariaLabel: 'User Profile Settings',
    };
    const found3 = MacroEngine.findElementByFingerprint('', fpAria);
    expect(found3).toBe(mockElements[1]);

    // Test 4: Fallback by computed color
    const fpColor: ElementFingerprint = {
      tagName: 'div',
      color: 'rgb(129, 140, 248)',
    };
    const found4 = MacroEngine.findElementByFingerprint('', fpColor);
    expect(found4).toBe(mockElements[2]);

    // Test 5: Fallback by relative viewport coordinates
    const fpCoords: ElementFingerprint = {
      tagName: 'div',
      bounding: { x: 500, y: 300, width: 100, height: 40, relX: 0.5, relY: 0.5 },
    };
    const found5 = MacroEngine.findElementByFingerprint('', fpCoords);
    expect(found5).toBe(mockElements[2]);
  });
});
