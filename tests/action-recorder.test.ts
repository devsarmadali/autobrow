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
});
