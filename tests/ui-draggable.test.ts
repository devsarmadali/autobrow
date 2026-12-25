import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeElementDraggable } from '../src/utils/ui-draggable';

function createMockElement(tag: string, rect = { left: 800, top: 500, width: 280, height: 120 }) {
  const listeners = new Map<string, Array<{ fn: Function; capture: boolean }>>();
  const attrs = new Map<string, string>();
  const el: any = {
    tagName: tag.toUpperCase(),
    style: {} as Record<string, string>,
    offsetWidth: rect.width,
    offsetHeight: rect.height,
    getBoundingClientRect: () => ({
      left: parseFloat(el.style.left) || rect.left,
      top: parseFloat(el.style.top) || rect.top,
      width: rect.width,
      height: rect.height,
      right: (parseFloat(el.style.left) || rect.left) + rect.width,
      bottom: (parseFloat(el.style.top) || rect.top) + rect.height,
    }),
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    contains: (node: any) => node === el || node?._parent === el,
    closest: (sel: string) => {
      if (sel.includes('button') && el.tagName === 'BUTTON') return el;
      return null;
    },
    addEventListener: (type: string, fn: Function, opts?: any) => {
      const list = listeners.get(type) || [];
      list.push({ fn, capture: Boolean(opts === true || opts?.capture) });
      listeners.set(type, list);
    },
    removeEventListener: (type: string, fn: Function) => {
      const list = listeners.get(type) || [];
      listeners.set(
        type,
        list.filter((l) => l.fn !== fn)
      );
    },
    dispatch: (type: string, ev: any = {}) => {
      const list = listeners.get(type) || [];
      for (const item of list) item.fn({ target: el, ...ev });
    },
  };
  return el;
}

describe('makeElementDraggable', () => {
  const origWin = (globalThis as any).window;
  const origDoc = (globalThis as any).document;
  const origLs = (globalThis as any).localStorage;
  let winListeners: Map<string, Function[]>;
  let lsStore: Map<string, string>;

  beforeEach(() => {
    winListeners = new Map();
    lsStore = new Map();
    (globalThis as any).window = {
      innerWidth: 1200,
      innerHeight: 800,
      addEventListener: (type: string, fn: Function) => {
        winListeners.set(type, [...(winListeners.get(type) || []), fn]);
      },
      removeEventListener: (type: string, fn: Function) => {
        winListeners.set(
          type,
          (winListeners.get(type) || []).filter((f) => f !== fn)
        );
      },
      dispatch: (type: string, ev: any = {}) => {
        for (const fn of winListeners.get(type) || []) fn(ev);
      },
    };
    (globalThis as any).document = { body: { style: {} } };
    (globalThis as any).localStorage = {
      getItem: (k: string) => (lsStore.has(k) ? lsStore.get(k)! : null),
      setItem: (k: string, v: string) => lsStore.set(k, String(v)),
      removeItem: (k: string) => lsStore.delete(k),
    };
  });

  afterEach(() => {
    (globalThis as any).window = origWin;
    (globalThis as any).document = origDoc;
    (globalThis as any).localStorage = origLs;
    vi.restoreAllMocks();
  });

  it('ignores movements below the 5px click-vs-drag threshold and ignores button targets', () => {
    const target = createMockElement('div');
    const handle = createMockElement('div');
    const ctrl = makeElementDraggable({ target, handle, storageKey: 'pos_test_1' });

    // Interactive button target never starts a drag
    const btn = createMockElement('button');
    btn._parent = handle;
    handle.dispatch('pointerdown', { target: btn, button: 0, clientX: 820, clientY: 510, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 500, clientY: 200, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');
    expect(target.style.left).toBeUndefined();

    // Small 2px jitter is treated as click, not drag
    handle.dispatch('pointerdown', { button: 0, clientX: 820, clientY: 510, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 822, clientY: 511, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');
    expect(target.style.left).toBeUndefined();
    expect(ctrl.wasRecentlyDragged()).toBe(false);
    ctrl.destroy();
  });

  it('drags smoothly, clamps to viewport, persists position, re-clamps on resize, and resets on dblclick', () => {
    const target = createMockElement('div', { left: 800, top: 500, width: 280, height: 120 });
    const handle = createMockElement('div');
    const onState = vi.fn();
    const ctrl = makeElementDraggable({
      target,
      handle,
      storageKey: 'pos_test_2',
      onDragStateChange: onState,
    });

    handle.dispatch('pointerdown', { button: 0, clientX: 820, clientY: 510, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 120, clientY: -40, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');

    expect(onState).toHaveBeenCalledWith(true);
    expect(onState).toHaveBeenCalledWith(false);
    expect(target.style.left).toBe('100px');
    expect(target.style.top).toBe('8px'); // clamped to top margin
    expect(target.style.right).toBe('auto');
    expect(target.style.bottom).toBe('auto');
    expect(ctrl.wasRecentlyDragged()).toBe(true);

    const saved = JSON.parse(lsStore.get('pos_test_2') || '{}');
    expect(saved).toEqual({ left: 100, top: 8 });

    // Viewport shrinks smaller than current position -> re-clamps
    target.style.left = '900px';
    target.style.top = '650px';
    (globalThis as any).window.innerWidth = 600;
    (globalThis as any).window.innerHeight = 400;
    (globalThis as any).window.dispatch('resize');
    expect(parseFloat(target.style.left)).toBeLessThanOrEqual(600 - 280 - 8);
    expect(parseFloat(target.style.top)).toBeLessThanOrEqual(400 - 120 - 8);

    // Double-click snaps back to default corner & clears saved storage
    handle.dispatch('dblclick');
    expect(target.style.left).toBe('');
    expect(target.style.top).toBe('');
    expect(lsStore.has('pos_test_2')).toBe(false);
    ctrl.destroy();
  });

  it('restores saved coordinates clamped inside the current viewport on mount', () => {
    lsStore.set('pos_test_3', JSON.stringify({ left: 2500, top: 1800 }));
    const target = createMockElement('div', { left: 800, top: 500, width: 280, height: 120 });
    const handle = createMockElement('div');
    const ctrl = makeElementDraggable({ target, handle, storageKey: 'pos_test_3' });

    expect(parseFloat(target.style.left)).toBe(1200 - 280 - 8);
    expect(parseFloat(target.style.top)).toBe(800 - 120 - 8);
    ctrl.destroy();
  });
});
