import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ExcelBatchRunner } from '../src/utils/automation-modules/excel-runner';
import { BackgroundKeepAliveEngine } from '../src/utils/automation-modules/background-keepalive';

describe('ExcelBatchRunner - Prompt Suffix, Post-Batch Audit Prompt & Anti-Loop Guard', () => {
  const originalDocument = (globalThis as any).document;
  const originalWindow = (globalThis as any).window;
  const originalLocalStorage = (globalThis as any).localStorage;
  const originalKeyboardEvent = (globalThis as any).KeyboardEvent;
  const originalMouseEvent = (globalThis as any).MouseEvent;
  let memoryStorage: Record<string, string>;

  beforeEach(() => {
    memoryStorage = {};
    (globalThis as any).KeyboardEvent = class MockKeyboardEvent {
      type: string;
      key?: string;
      constructor(type: string, init: any = {}) {
        this.type = type;
        Object.assign(this, init);
      }
    };
    (globalThis as any).MouseEvent = class MockMouseEvent {
      type: string;
      constructor(type: string, init: any = {}) {
        this.type = type;
        Object.assign(this, init);
      }
    };
    (globalThis as any).localStorage = {
      getItem: vi.fn((k: string) => (k in memoryStorage ? memoryStorage[k] : null)),
      setItem: vi.fn((k: string, v: string) => {
        memoryStorage[k] = String(v);
      }),
      removeItem: vi.fn((k: string) => {
        delete memoryStorage[k];
      }),
    };
  });

  afterEach(() => {
    (globalThis as any).document = originalDocument;
    (globalThis as any).window = originalWindow;
    (globalThis as any).localStorage = originalLocalStorage;
    (globalThis as any).KeyboardEvent = originalKeyboardEvent;
    (globalThis as any).MouseEvent = originalMouseEvent;
    vi.restoreAllMocks();
  });

  it('composes per-prompt instructional suffix cleanly when enabled and skips when disabled or blank', () => {
    const runner = new ExcelBatchRunner();
    const base = 'Draw a sunset over the mountains';
    const suffix = ExcelBatchRunner.DEFAULT_PROMPT_SUFFIX;

    expect(runner.composePromptWithSuffix(base, suffix, true)).toBe(`${base}\n\n${suffix}`);
    expect(runner.composePromptWithSuffix(`  ${base}  `, `  ${suffix}  `, true)).toBe(`${base}\n\n${suffix}`);
    expect(runner.composePromptWithSuffix(base, suffix, false)).toBe(base);
    expect(runner.composePromptWithSuffix(base, '   ', true)).toBe(base);
    expect(runner.composePromptWithSuffix('', suffix, true)).toBe(suffix);
  });

  it('loads default Drive upload suffix and anti-loop NONE post-batch prompt, and persists edits', () => {
    const defaults = ExcelBatchRunner.loadPromptExtras();
    expect(defaults.suffixEnabled).toBe(true);
    expect(defaults.suffixText.toLowerCase()).toContain('google drive');
    expect(defaults.suffixText.toLowerCase()).toContain('do not overthink');
    expect(defaults.postBatchEnabled).toBe(true);
    expect(defaults.postBatchText).toContain('```');
    expect(defaults.postBatchText).toContain('NONE');
    expect(defaults.postBatchText.toLowerCase()).toContain('do not perform further checks');

    ExcelBatchRunner.savePromptExtras({
      suffixEnabled: false,
      suffixText: 'Custom suffix',
      postBatchEnabled: true,
      postBatchText: 'Custom audit prompt',
    });

    const loaded = ExcelBatchRunner.loadPromptExtras();
    expect(loaded).toEqual({
      suffixEnabled: false,
      suffixText: 'Custom suffix',
      postBatchEnabled: true,
      postBatchText: 'Custom audit prompt',
    });
  });

  it('prevents infinite loops via shouldSendPostBatchPrompt once checked or when zero rows ran', () => {
    const runner = new ExcelBatchRunner();
    const baseParams = {
      enabled: true,
      promptText: ExcelBatchRunner.DEFAULT_POST_BATCH_PROMPT,
      shouldStop: false,
      rowsProcessedInRun: 5,
      totalRows: 5,
      processedCount: 5,
      isRerunMode: false,
      alreadyChecked: false,
    };

    // 1. First completion of all rows -> allowed once
    expect(runner.shouldSendPostBatchPrompt(baseParams)).toEqual({ allow: true });

    // 2. Subsequent normal batch check after alreadyChecked=true -> BLOCKED
    expect(runner.shouldSendPostBatchPrompt({ ...baseParams, alreadyChecked: true })).toEqual({
      allow: false,
      reason: 'already_checked',
    });

    // 3. Clicking Start when all rows were already skipped (rowsProcessedInRun=0) -> BLOCKED
    expect(runner.shouldSendPostBatchPrompt({ ...baseParams, rowsProcessedInRun: 0 })).toEqual({
      allow: false,
      reason: 'no_rows_processed',
    });

    // 4. Stopped mid-batch -> BLOCKED
    expect(runner.shouldSendPostBatchPrompt({ ...baseParams, shouldStop: true })).toEqual({
      allow: false,
      reason: 'stopped',
    });

    // 5. Partial normal run before final rows are done -> BLOCKED
    expect(runner.shouldSendPostBatchPrompt({ ...baseParams, processedCount: 3, totalRows: 5 })).toEqual({
      allow: false,
      reason: 'batch_incomplete',
    });

    // 6. Explicitly re-running missed rows after a prior check -> allowed once after fixing them
    expect(
      runner.shouldSendPostBatchPrompt({
        ...baseParams,
        rowsProcessedInRun: 2,
        isRerunMode: true,
        alreadyChecked: true,
      })
    ).toEqual({ allow: true });
  });

  it('detects NONE or empty-missing confirmation accurately without false positives on row lists', () => {
    const runner = new ExcelBatchRunner();
    expect(runner.isPostBatchResponseNoMissing('```\nNONE\n```')).toBe(true);
    expect(runner.isPostBatchResponseNoMissing('NONE')).toBe(true);
    expect(runner.isPostBatchResponseNoMissing('All images are uploaded, no missing images.')).toBe(true);
    expect(runner.isPostBatchResponseNoMissing('```\n146\n147\n148\n149\n150\n```')).toBe(false);
    expect(runner.isPostBatchResponseNoMissing('')).toBe(false);
  });

  it('dispatches post-batch prompt once after generation settles without requiring a new image', async () => {
    const runner = new ExcelBatchRunner();
    vi.spyOn(BackgroundKeepAliveEngine, 'sleep').mockResolvedValue();

    const composer: any = {
      tagName: 'TEXTAREA',
      value: '',
      focus: vi.fn(),
      setAttribute: vi.fn(),
      dispatchEvent: vi.fn((evt: any) => {
        // Simulate ChatGPT clearing composer & starting generation after Enter
        if (evt?.type === 'keydown' && evt?.key === 'Enter') {
          composer.value = '';
        }
      }),
    };

    const sendBtn: any = {
      tagName: 'BUTTON',
      hasAttribute: () => false,
      getAttribute: (attr: string) => (attr === 'data-testid' ? 'send-button' : 'Send prompt'),
      dispatchEvent: vi.fn(),
      click: vi.fn(),
    };

    let generatingChecks = 0;
    vi.spyOn(runner, 'isGenerationInProgress').mockImplementation(() => {
      generatingChecks += 1;
      // Pretend previous row stopped after 1st check, and audit finishes after 2 checks
      return generatingChecks === 1;
    });
    vi.spyOn(runner, 'findComposerElement').mockReturnValue(composer);
    vi.spyOn(runner, 'findSendButton').mockReturnValue(sendBtn);
    vi.spyOn(runner, 'activateAndFocus').mockImplementation(() => {});
    vi.spyOn(runner, 'simulateInput').mockImplementation((el: any, txt: string) => {
      el.value = txt;
    });
    vi.spyOn(runner, 'scrollToBottom').mockImplementation(() => {});

    const mockAssistantReply = { textContent: '```\nNONE\n```' };
    (globalThis as any).document = {
      querySelectorAll: vi.fn((sel: string) => {
        if (sel === '[data-message-author-role="assistant"]') return [mockAssistantReply];
        return [];
      }),
    };

    const setStatus = vi.fn();
    const setBadge = vi.fn();

    const res = await runner.sendPostBatchPrompt({
      promptText: ExcelBatchRunner.DEFAULT_POST_BATCH_PROMPT,
      inputSelector: '#prompt-textarea',
      sendDelaySeconds: 1,
      busyTimeoutSeconds: 10,
      waitForStop: true,
      setStatus,
      setBadge,
      runErrorGuard: async () => 'clear',
    });

    expect(res.sent).toBe(true);
    expect(res.noMissingConfirmed).toBe(true);
    expect(composer.dispatchEvent).toHaveBeenCalled();
    expect(setBadge).toHaveBeenCalledWith('📋 Post-Batch');
  });

  it('renders #autobrow-prompt-extras-details with default suffix and post-batch text inside HUD', () => {
    const hudNodes: Record<string, any> = {};
    const makeEl = (id: string, defaultChecked = false, defaultValue = ''): any => ({
      id,
      checked: defaultChecked,
      value: defaultValue,
      innerText: '',
      style: {},
      attributes: {},
      addEventListener: vi.fn(),
      setAttribute: vi.fn(),
      getAttribute: vi.fn(() => null),
      removeAttribute: vi.fn(),
      querySelector: vi.fn(() => null),
      querySelectorAll: vi.fn(() => []),
      appendChild: vi.fn(),
      replaceChildren: vi.fn(),
      remove: vi.fn(),
    });

    hudNodes['#autobrow-extras-badge'] = makeEl('autobrow-extras-badge');
    hudNodes['#autobrow-suffix-enabled'] = makeEl('autobrow-suffix-enabled', true);
    hudNodes['#autobrow-suffix-input'] = makeEl('autobrow-suffix-input');
    hudNodes['#autobrow-post-batch-enabled'] = makeEl('autobrow-post-batch-enabled', true);
    hudNodes['#autobrow-post-batch-input'] = makeEl('autobrow-post-batch-input');
    hudNodes['#autobrow-btn-reset-suffix'] = makeEl('autobrow-btn-reset-suffix');
    hudNodes['#autobrow-btn-reset-post-batch'] = makeEl('autobrow-btn-reset-post-batch');

    let capturedHtml = '';
    const mockHud: any = {
      id: '',
      style: {},
      attributes: {},
      set innerHTML(val: string) {
        capturedHtml = val;
      },
      get innerHTML() {
        return capturedHtml;
      },
      setAttribute: vi.fn(),
      getAttribute: vi.fn(() => null),
      removeAttribute: vi.fn(),
      addEventListener: vi.fn(),
      querySelector: vi.fn((sel: string) => hudNodes[sel] || makeEl(sel)),
      querySelectorAll: vi.fn(() => []),
    };

    const domList: any[] = [];
    (globalThis as any).document = {
      body: {
        appendChild: vi.fn((el: any) => {
          domList.push(el);
          return el;
        }),
      },
      createElement: vi.fn((tag: string) => (tag === 'div' && domList.length === 0 ? mockHud : makeEl(tag))),
      getElementById: vi.fn((id: string) => domList.find((d) => d.id === id) || null),
      querySelectorAll: vi.fn(() => []),
      querySelector: vi.fn(() => null),
    };
    (globalThis as any).window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    ExcelBatchRunner.mount();

    expect(capturedHtml).toContain('id="autobrow-prompt-extras-details"');
    expect(hudNodes['#autobrow-suffix-enabled'].checked).toBe(true);
    expect(hudNodes['#autobrow-suffix-input'].value).toBe(ExcelBatchRunner.DEFAULT_PROMPT_SUFFIX);
    expect(hudNodes['#autobrow-post-batch-enabled'].checked).toBe(true);
    expect(hudNodes['#autobrow-post-batch-input'].value).toBe(
      ExcelBatchRunner.DEFAULT_POST_BATCH_PROMPT
    );
    expect(hudNodes['#autobrow-extras-badge'].innerText).toBe('Suffix + Post');
  });
});
