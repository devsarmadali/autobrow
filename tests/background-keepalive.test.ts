import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BackgroundKeepAliveEngine } from '../src/utils/automation-modules/background-keepalive';

describe('BackgroundKeepAliveEngine', () => {
  let originalDocument: any;
  let originalWindow: any;
  let mockDoc: any;
  let mockWin: any;

  beforeEach(() => {
    originalDocument = (globalThis as any).document;
    originalWindow = (globalThis as any).window;

    let vis = 'hidden';
    let hid = true;
    mockDoc = {
      get visibilityState() { return vis; },
      get hidden() { return hid; },
      hasFocus: vi.fn(() => false),
      createElement: vi.fn((tag: string) => ({
        tagName: tag.toUpperCase(),
        style: {},
        play: vi.fn().mockResolvedValue(undefined),
        pause: vi.fn(),
        remove: vi.fn(),
      })),
      body: {
        appendChild: vi.fn(),
      },
    };

    mockWin = {
      document: mockDoc,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      AudioContext: vi.fn(function () {
        return {
          createOscillator: vi.fn(() => ({
            connect: vi.fn(),
            start: vi.fn(),
          })),
          createGain: vi.fn(() => ({
            gain: { value: 1 },
            connect: vi.fn(),
          })),
          destination: {},
          close: vi.fn().mockResolvedValue(undefined),
          state: 'running',
          resume: vi.fn().mockResolvedValue(undefined),
        };
      }),
    };

    (globalThis as any).document = mockDoc;
    (globalThis as any).window = mockWin;
    (globalThis as any).Document = function () {};
    (globalThis as any).Document.prototype = mockDoc;

    BackgroundKeepAliveEngine.release();
  });

  afterEach(() => {
    BackgroundKeepAliveEngine.release();
    (globalThis as any).document = originalDocument;
    (globalThis as any).window = originalWindow;
    delete (globalThis as any).Document;
  });

  it('initially reports isRunning as false', () => {
    expect(BackgroundKeepAliveEngine.isRunning()).toBe(false);
  });

  it('engages and sets isRunning to true', () => {
    BackgroundKeepAliveEngine.engage();
    expect(BackgroundKeepAliveEngine.isRunning()).toBe(true);
  });

  it('releases cleanly and sets isRunning to false', () => {
    BackgroundKeepAliveEngine.engage();
    expect(BackgroundKeepAliveEngine.isRunning()).toBe(true);

    BackgroundKeepAliveEngine.release();
    expect(BackgroundKeepAliveEngine.isRunning()).toBe(false);
  });

  it('patches document.visibilityState to visible and hidden to false', () => {
    BackgroundKeepAliveEngine.engage();
    expect(mockDoc.visibilityState).toBe('visible');
    expect(mockDoc.hidden).toBe(false);
    expect(mockDoc.hasFocus()).toBe(true);
  });

  it('resolves anti-drift sleep accurately', async () => {
    const start = Date.now();
    await BackgroundKeepAliveEngine.sleep(50);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(40);
  });
});
