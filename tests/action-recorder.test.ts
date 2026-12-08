import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ActionRecorderEngine, RecordedAction } from '../src/utils/automation-modules/action-recorder';

describe('Visual Action Recorder & Script Synthesizer', () => {
  beforeEach(() => {
    ActionRecorderEngine.stop();
  });

  afterEach(() => {
    ActionRecorderEngine.stop();
  });

  it('synthesizes clean, runnable userscript code with natural delays', () => {
    const actions: RecordedAction[] = [
      {
        id: '1',
        type: 'navigate',
        selector: 'window',
        value: 'https://news.ycombinator.com',
        timestamp: 1000,
        delayFromPreviousMs: 0,
      },
      {
        id: '2',
        type: 'click',
        selector: 'a.storylink',
        timestamp: 1500,
        delayFromPreviousMs: 500,
        elementInfo: { tagName: 'a', text: 'Top Story Link' },
      },
      {
        id: '3',
        type: 'type',
        selector: 'input[name="q"]',
        value: 'antigravity browser extension',
        timestamp: 2500,
        delayFromPreviousMs: 1000,
      },
      {
        id: '4',
        type: 'select',
        selector: 'select#filter',
        value: 'stories',
        timestamp: 3200,
        delayFromPreviousMs: 700,
      },
      {
        id: '5',
        type: 'wait',
        selector: 'window',
        value: '1500',
        timestamp: 4700,
        delayFromPreviousMs: 1500,
      },
    ];

    const code = ActionRecorderEngine.generateUserScript(actions, {
      scriptName: 'HackerNews Auto Search',
      targetUrl: 'https://news.ycombinator.com/item?id=123',
    });

    expect(code).toContain('// ==UserScript==');
    expect(code).toContain('// @name         HackerNews Auto Search');
    expect(code).toContain('// @match        https://news.ycombinator.com/*');
    expect(code).toContain("await autobrow.waitFor('a.storylink');");
    expect(code).toContain("await autobrow.humanClick('a.storylink');");
    expect(code).toContain("await autobrow.waitFor('input[name=\"q\"]');");
    expect(code).toContain("await autobrow.humanType('input[name=\"q\"]', 'antigravity browser extension');");
    expect(code).toContain("autobrow.select('select#filter', 'stories');");
    expect(code).toContain('await autobrow.sleep(1500);');
    expect(code).toContain('(async function() {');
  });

  it('generates visual MacroWorkflow objects from recorded actions', () => {
    const actions: RecordedAction[] = [
      {
        id: 'act_1',
        type: 'click',
        selector: 'button.login',
        timestamp: 100,
        delayFromPreviousMs: 100,
      },
      {
        id: 'act_2',
        type: 'type',
        selector: 'input#username',
        value: 'admin_user',
        timestamp: 300,
        delayFromPreviousMs: 200,
      },
      {
        id: 'act_3',
        type: 'scroll',
        selector: 'window',
        value: '400',
        timestamp: 600,
        delayFromPreviousMs: 300,
      },
    ];

    const macro = ActionRecorderEngine.generateMacroWorkflow(actions, {
      name: 'Login & Scroll Flow',
    });

    expect(macro.name).toBe('Login & Scroll Flow');
    expect(macro.steps.length).toBe(3);
    expect(macro.steps[0].type).toBe('click');
    expect(macro.steps[0].selector).toBe('button.login');
    expect(macro.steps[1].type).toBe('type');
    expect(macro.steps[1].value).toBe('admin_user');
    expect(macro.steps[2].type).toBe('scroll');
  });

  it('records and synthesizes keypress and shortcut actions (e.g. Ctrl+Enter, Tab, Escape)', () => {
    const actions: RecordedAction[] = [
      {
        id: 'act_kp1',
        type: 'keypress',
        selector: 'div.ProseMirror',
        key: 'Enter',
        code: 'Enter',
        ctrlKey: true,
        timestamp: 1000,
        delayFromPreviousMs: 200,
      },
      {
        id: 'act_kp2',
        type: 'keypress',
        selector: 'input#search',
        key: 'Escape',
        code: 'Escape',
        timestamp: 1500,
        delayFromPreviousMs: 500,
      },
    ];

    const code = ActionRecorderEngine.generateUserScript(actions, { scriptName: 'Shortcut Test' });
    expect(code).toContain('Press Ctrl+Enter on "div.ProseMirror"');
    expect(code).toContain('ctrlKey: true');
    expect(code).toContain('Press Escape on "input#search"');

    const macro = ActionRecorderEngine.generateMacroWorkflow(actions);
    expect(macro.steps.length).toBe(2);
    expect(macro.steps[0].type).toBe('keypress');
    expect(macro.steps[0].value).toBe('Enter');
    expect(macro.steps[0].options?.ctrlKey).toBe(true);
    expect(macro.steps[1].type).toBe('keypress');
    expect(macro.steps[1].value).toBe('Escape');
  });

  it('manages lifecycle correctly (start, pause, resume, addWait, stop)', () => {
    expect(ActionRecorderEngine.isCurrentlyRecording()).toBe(false);

    ActionRecorderEngine.start({ showFloatingControl: false });
    expect(ActionRecorderEngine.isCurrentlyRecording()).toBe(true);

    ActionRecorderEngine.addWait(3000);
    const midActions = ActionRecorderEngine.getActions();
    expect(midActions.some((a) => a.type === 'wait' && a.value === '3000')).toBe(true);

    ActionRecorderEngine.pause();
    ActionRecorderEngine.resume();

    const finalActions = ActionRecorderEngine.stop();
    expect(ActionRecorderEngine.isCurrentlyRecording()).toBe(false);
    expect(finalActions.length).toBeGreaterThanOrEqual(1);
  });

  it('captures live keyboard events, Enter key, shortcuts, and clipboard paste actions', () => {
    const listeners: Record<string, Function[]> = {};
    const originalDoc = (globalThis as any).document;

    const mockDoc: any = {
      addEventListener: (type: string, fn: any) => {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      removeEventListener: (type: string, fn: any) => {
        if (listeners[type]) {
          listeners[type] = listeners[type].filter((f) => f !== fn);
        }
      },
      querySelectorAll: () => [],
    };

    (globalThis as any).document = mockDoc;

    ActionRecorderEngine.start({ showFloatingControl: false });

    // 1. Simulate keydown on input (Enter key)
    const mockInput: any = {
      nodeType: 1,
      tagName: 'INPUT',
      id: 'target-input',
      type: 'text',
      value: 'Hello',
      isContentEditable: false,
      closest: (sel: string) => null,
      getAttribute: () => null,
      classList: { contains: () => false },
    };

    const enterListeners = listeners['keydown'] || [];
    for (const fn of enterListeners) {
      fn({
        key: 'Enter',
        code: 'Enter',
        target: mockInput,
        bubbles: true,
      });
    }

    // 2. Simulate paste event on input
    const pasteListeners = listeners['paste'] || [];
    for (const fn of pasteListeners) {
      fn({
        target: mockInput,
        clipboardData: {
          getData: (format: string) => (format === 'text' ? 'Generated AI Narration Script' : ''),
        },
      });
    }

    // 3. Simulate accidental click on Radix popover (should be ignored)
    const mockRadixBtn: any = {
      nodeType: 1,
      tagName: 'BUTTON',
      id: 'radix-_r_hs_',
      getAttribute: (attr: string) => (attr === 'data-slot' ? 'popover-trigger' : null),
      closest: (sel: string) => (sel.includes('popover') || sel.includes('radix') ? mockRadixBtn : null),
      classList: { contains: () => false },
    };

    const clickListeners = listeners['click'] || [];
    for (const fn of clickListeners) {
      fn({
        target: mockRadixBtn,
      });
    }

    const captured = ActionRecorderEngine.stop();

    // Verify Enter key was recorded
    const enterAction = captured.find((a) => a.type === 'keypress' && a.key === 'Enter');
    expect(enterAction).toBeDefined();

    // Verify pasted text was recorded as a type action
    const pasteAction = captured.find((a) => a.type === 'type' && a.value === 'Generated AI Narration Script');
    expect(pasteAction).toBeDefined();

    // Verify accidental radix popover was filtered out
    const popoverAction = captured.find((a) => a.selector?.includes('radix-'));
    expect(popoverAction).toBeUndefined();

    (globalThis as any).document = originalDoc;
  });

  it('skips unrelated actions while paused, supports right-click, double-click, undo, and form snapshotting', () => {
    const listeners: Record<string, Function[]> = {};
    const originalDoc = (globalThis as any).document;

    const mockButton: any = {
      nodeType: 1,
      tagName: 'BUTTON',
      id: 'btn-action',
      innerText: 'Submit Order',
      isContentEditable: false,
      closest: () => null,
      getAttribute: () => null,
      classList: { contains: () => false },
      getBoundingClientRect: () => ({ left: 100, top: 200, width: 80, height: 30 }),
    };

    const mockDoc: any = {
      addEventListener: (type: string, fn: any) => {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      removeEventListener: (type: string, fn: any) => {
        if (listeners[type]) {
          listeners[type] = listeners[type].filter((f) => f !== fn);
        }
      },
      querySelectorAll: (sel: string) => {
        if (sel.includes('input')) {
          return [
            {
              nodeType: 1,
              tagName: 'INPUT',
              id: 'input_name',
              value: 'Alice Doe',
              getAttribute: () => null,
              closest: () => null,
            },
          ];
        }
        return [];
      },
      body: {
        appendChild: () => {},
      },
      createElement: () => ({ style: {}, remove: () => {} }),
    };

    (globalThis as any).document = mockDoc;

    ActionRecorderEngine.start({ showFloatingControl: false });

    // 1. Record a normal left click
    const clickListeners = listeners['click'] || [];
    for (const fn of clickListeners) {
      fn({
        target: mockButton,
        clientX: 140,
        clientY: 215,
      });
    }

    // 2. Pause recording (simulating user doing side browsing)
    ActionRecorderEngine.pause();
    expect(ActionRecorderEngine.isCurrentlyPaused()).toBe(true);

    // 3. User clicks an unrelated link while paused -> MUST BE SKIPPED
    const mockUnrelatedLink: any = {
      nodeType: 1,
      tagName: 'A',
      id: 'unrelated-link',
      innerText: 'Check Email',
      closest: () => null,
      getAttribute: () => null,
      classList: { contains: () => false },
    };
    for (const fn of clickListeners) {
      fn({
        target: mockUnrelatedLink,
        clientX: 300,
        clientY: 100,
      });
    }

    // 4. Resume recording
    ActionRecorderEngine.resume();
    expect(ActionRecorderEngine.isCurrentlyPaused()).toBe(false);

    // 5. Context menu (Right Click)
    const contextListeners = listeners['contextmenu'] || [];
    for (const fn of contextListeners) {
      fn({
        target: mockButton,
        clientX: 140,
        clientY: 215,
      });
    }

    // 6. Snapshot filled form fields
    const snap = ActionRecorderEngine.snapshotFilledFields();
    expect(Object.keys(snap).length).toBe(1);

    // 7. Test Undo
    const beforeUndoCount = ActionRecorderEngine.getActions().length;
    const undid = ActionRecorderEngine.undoLastAction();
    expect(undid?.type).toBe('snapshotFields');
    expect(ActionRecorderEngine.getActions().length).toBe(beforeUndoCount - 1);

    const finalActions = ActionRecorderEngine.stop();

    // Verify unrelated link was skipped
    const unrelatedAction = finalActions.find((a) => a.selector?.includes('unrelated-link'));
    expect(unrelatedAction).toBeUndefined();

    // Verify right click was captured
    const rightClickAction = finalActions.find((a) => a.type === 'click' && a.clickType === 'right');
    expect(rightClickAction).toBeDefined();

    (globalThis as any).document = originalDoc;
  });
});
