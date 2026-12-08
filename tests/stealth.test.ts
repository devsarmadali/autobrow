import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { StealthEngine } from '../src/utils/automation-modules/stealth-engine';

describe('StealthEngine', () => {
  let addedGlobalNavigator = false;

  beforeEach(() => {
    (globalThis as any).window = globalThis;

    if (typeof (globalThis as any).navigator === 'undefined') {
      addedGlobalNavigator = true;
      Object.defineProperty(globalThis, 'navigator', {
        value: { webdriver: true, languages: [] },
        configurable: true,
        writable: true,
      });
    } else {
      addedGlobalNavigator = false;
      try {
        Object.defineProperty(navigator, 'webdriver', {
          value: true,
          configurable: true,
          writable: true,
        });
      } catch {}
    }

    class MockCanvas {
      width = 10;
      height = 10;
      getContext() {
        return {
          getImageData: () => ({ data: new Uint8Array([255, 0, 0, 255]) }),
          putImageData: () => {},
        };
      }
      toDataURL(type?: string) {
        return 'data:image/png;base64,mock';
      }
    }
    MockCanvas.prototype.toDataURL = function (type?: string) {
      return 'data:image/png;base64,mock';
    };

    (globalThis as any).HTMLCanvasElement = MockCanvas;
    (globalThis as any).document = {
      createElement: () => new MockCanvas(),
    };
  });

  afterEach(() => {
    if (addedGlobalNavigator) {
      delete (globalThis as any).navigator;
      addedGlobalNavigator = false;
    }
    delete (globalThis as any).HTMLCanvasElement;
    delete (globalThis as any).document;
    delete (globalThis as any).chrome;
    delete (globalThis as any).window;
  });

  it('applies stealth patches and masks navigator flags', () => {
    const result = StealthEngine.applyStealth();
    expect(result).toBeDefined();
    expect(result.patches.length).toBeGreaterThan(0);
    expect(StealthEngine.isStealthActive()).toBe(true);

    // Verify navigator.webdriver is false
    expect((navigator as any).webdriver).toBe(false);

    // Verify navigator.languages is defined and realistic
    expect(Array.isArray(navigator.languages)).toBe(true);
  });

  it('prevents multiple redundant applications', () => {
    const secondCall = StealthEngine.applyStealth();
    expect(secondCall.applied).toBe(false);
  });

  it('safely wraps Canvas.toDataURL without breaking output', () => {
    const canvas = document.createElement('canvas') as any;
    const dataUrl = canvas.toDataURL('image/png');
    expect(typeof dataUrl).toBe('string');
    expect(dataUrl.startsWith('data:image/png')).toBe(true);
  });
});
