import { describe, it, expect, afterEach, vi } from 'vitest';
import { ExcelBatchRunner } from '../src/utils/automation-modules/excel-runner';

describe('ExcelBatchRunner - Re-run Missed Rows / Scenes Parser & Per-Turn Completion Guards', () => {
  const originalDocument = (globalThis as any).document;

  afterEach(() => {
    (globalThis as any).document = originalDocument;
    vi.restoreAllMocks();
  });

  it('parses newline-separated scene/row numbers accurately (1 = 1st prompt after header)', () => {
    const runner = new ExcelBatchRunner();
    const pasted = `
1
2
3
4
5
7
32
58
59
152
171
`;
    const res = runner.parseRowNumberList(pasted, 200);
    expect(res.indices).toEqual([0, 1, 2, 3, 4, 6, 31, 57, 58, 151, 170]);
    expect(res.outOfRange).toEqual([]);
  });

  it('supports ranges, commas, prefixed labels, deduplication, and out-of-range filtering', () => {
    const runner = new ExcelBatchRunner();
    const res = runner.parseRowNumberList('1-5, Scene 7, #32, 32, 58-59, 999', 200);
    expect(res.indices).toEqual([0, 1, 2, 3, 4, 6, 31, 57, 58]);
    expect(res.outOfRange).toEqual([999]);
  });

  it('supports raw Excel Row # mode where Row 1 is the header and Row 2 maps to index 0', () => {
    const runner = new ExcelBatchRunner();
    const res = runner.parseRowNumberList('1\n2\n3\n7\n32', 200, {
      excelRowMode: true,
      skipHeader: true,
    });
    expect(res.indices).toEqual([0, 1, 5, 30]);
    expect(res.outOfRange).toEqual([1]); // Row 1 header safely ignored
  });

  it('hasTurnImageReady blocks advancing while generating or when a late image only finished on a previous turn', () => {
    const runner = new ExcelBatchRunner();
    const prevImg = {
      tagName: 'IMG',
      src: 'https://chatgpt.com/backend-api/estuary/content?id=prev-turn-late',
      getAttribute: () => 'https://chatgpt.com/backend-api/estuary/content?id=prev-turn-late',
      hasAttribute: () => false,
      style: {},
    };
    const prevTurn = {
      querySelectorAll: vi.fn(() => [prevImg]),
    };

    const newTile = {
      tagName: 'DIV',
      getAttribute: () => 'true',
      hasAttribute: () => false,
      style: {},
      querySelector: () => null,
    };
    const newTurn = {
      querySelectorAll: vi.fn(() => [newTile]),
    };

    let assistantTurns: any[] = [prevTurn];
    (globalThis as any).document = {
      querySelectorAll: vi.fn((sel: string) => {
        if (sel === '[data-message-author-role="assistant"]') return assistantTurns;
        return [prevImg];
      }),
    };

    const baseline = { count: 0, srcs: new Set<string>(), tileCount: 0 };

    // 1. Late-finishing image in previous turn (count === baselineAssistantCount) must NOT satisfy current turn
    expect(
      runner.hasTurnImageReady({
        baselineAssistantCount: 1,
        imageBaseline: baseline,
        isGenerating: false,
      })
    ).toBe(false);

    // 2. New turn exists with placeholder tile, but generation is still active -> MUST return false
    assistantTurns = [prevTurn, newTurn];
    expect(
      runner.hasTurnImageReady({
        baselineAssistantCount: 1,
        imageBaseline: baseline,
        isGenerating: true,
      })
    ).toBe(false);

    // 3. New turn exists AND generation stopped -> returns true
    expect(
      runner.hasTurnImageReady({
        baselineAssistantCount: 1,
        imageBaseline: baseline,
        isGenerating: false,
      })
    ).toBe(true);
  });

  it('isPromptStillUnsubmitted detects text sitting in composer even when Send button is missing/busy', () => {
    const runner = new ExcelBatchRunner();
    (globalThis as any).document = {
      querySelector: vi.fn(() => null), // Send button absent while ChatGPT is busy
    };

    const filledComposer: any = {
      tagName: 'DIV',
      isContentEditable: true,
      innerText: 'Scene 32 watercolor illustration prompt',
      getAttribute: () => 'true',
    };
    expect(runner.isPromptStillUnsubmitted(filledComposer)).toBe(true);

    const clearedComposer: any = {
      tagName: 'DIV',
      isContentEditable: true,
      innerText: '',
      getAttribute: () => 'true',
    };
    expect(runner.isPromptStillUnsubmitted(clearedComposer)).toBe(false);
  });

  it('isGenerationInProgress detects active Creating image / progressbar states in latest assistant turn', () => {
    const runner = new ExcelBatchRunner();
    const progressEl: any = {
      hasAttribute: () => false,
      style: {},
    };
    const latestTurn: any = {
      textContent: 'Creating image...',
      querySelector: vi.fn((sel: string) => (sel.includes('progressbar') ? progressEl : null)),
      querySelectorAll: vi.fn(() => []),
    };

    (globalThis as any).document = {
      querySelector: vi.fn(() => null),
      querySelectorAll: vi.fn((sel: string) =>
        sel === '[data-message-author-role="assistant"]' ? [latestTurn] : []
      ),
    };

    expect(runner.isGenerationInProgress()).toBe(true);
  });
});
