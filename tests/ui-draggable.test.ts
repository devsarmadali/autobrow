import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeElementDraggable } from '../src/utils/ui-draggable';

function createMockElement(tag: string, rect = { left: 800, top: 500, width: 280, height: 120 }) {
  const listeners = new Map<string, Array<{ fn: Function; capture: boolean }>>();
  const attrs = new Map<string, string>();
  let currentHeight = rect.height;
  const el: any = {
    tagName: tag.toUpperCase(),
    style: {} as Record<string, string>,
    offsetWidth: rect.width,
    get offsetHeight() {
      return currentHeight;
    },
    setHeight(h: number) {
      currentHeight = h;
    },
    getBoundingClientRect: () => {
      const vh = (globalThis as any).window?.innerHeight ?? 800;
      const left = el.style.left && el.style.left !== 'auto' ? parseFloat(el.style.left) : rect.left;
      let top = rect.top;
      if (el.style.top && el.style.top !== 'auto') {
        top = parseFloat(el.style.top);
      } else if (el.style.bottom && el.style.bottom !== 'auto') {
        top = vh - currentHeight - parseFloat(el.style.bottom);
      }
      return {
        left,
        top,
        width: rect.width,
        height: currentHeight,
        right: left + rect.width,
        bottom: top + currentHeight,
      };
    },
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

    const btn = createMockElement('button');
    btn._parent = handle;
    handle.dispatch('pointerdown', { target: btn, button: 0, clientX: 820, clientY: 510, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 500, clientY: 200, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');
    expect(target.style.left).toBeUndefined();

    handle.dispatch('pointerdown', { button: 0, clientX: 820, clientY: 510, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 822, clientY: 511, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');
    expect(target.style.left).toBeUndefined();
    expect(ctrl.wasRecentlyDragged()).toBe(false);
    ctrl.destroy();
  });

  it('drags smoothly, clamps to viewport, persists top anchor, re-clamps on resize, and resets on dblclick', () => {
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
    expect(target.style.top).toBe('8px');
    expect(target.style.right).toBe('auto');
    expect(target.style.bottom).toBe('auto');
    expect(ctrl.wasRecentlyDragged()).toBe(true);

    const saved = JSON.parse(lsStore.get('pos_test_2') || '{}');
    expect(saved).toEqual({ left: 100, top: 8, anchorY: 'top' });

    // Viewport shrinks smaller than current position -> re-clamps while keeping intended anchor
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

  it('anchors bottom-half panels by CSS bottom so expanding grows upward and collapsing returns to exact bottom spot', () => {
    const target = createMockElement('div', { left: 800, top: 650, width: 320, height: 90 });
    const handle = createMockElement('div');
    const ctrl = makeElementDraggable({ target, handle, storageKey: 'pos_bottom_test' });

    // Drag collapsed panel in bottom half (top = 680, height = 90 -> bottom = 30px from bottom edge)
    handle.dispatch('pointerdown', { button: 0, clientX: 820, clientY: 660, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 120, clientY: 690, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');

    expect(target.style.top).toBe('auto');
    expect(target.style.bottom).toBe('30px');
    expect(JSON.parse(lsStore.get('pos_bottom_test') || '{}')).toEqual({
      left: 100,
      bottom: 30,
      anchorY: 'bottom',
    });

    // Expand panel tall (height: 620) -> grows upward from bottom: 30px
    target.setHeight(620);
    ctrl.clampToViewport();
    expect(target.style.top).toBe('auto');
    expect(target.style.bottom).toBe('30px');

    // Collapse back (height: 90) -> remains right at bottom: 30px, NEVER jumps to top
    target.setHeight(90);
    ctrl.clampToViewport();
    expect(target.style.top).toBe('auto');
    expect(target.style.bottom).toBe('30px');
    ctrl.destroy();
  });

  it('restores original top position when a mid-screen top-half panel collapses after temporary clamp', () => {
    const target = createMockElement('div', { left: 100, top: 260, width: 320, height: 90 });
    const handle = createMockElement('div');
    const ctrl = makeElementDraggable({ target, handle, storageKey: 'pos_mid_test' });

    // Drag to top = 300 (center = 345 < 400 -> top-anchored)
    handle.dispatch('pointerdown', { button: 0, clientX: 120, clientY: 270, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 120, clientY: 310, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');
    expect(target.style.top).toBe('300px');

    // Expand very tall (height: 680) -> temporarily nudged up to fit viewport (800 - 680 - 8 = 112px)
    target.setHeight(680);
    ctrl.clampToViewport();
    expect(target.style.top).toBe('112px');

    // Collapse back (height: 90) -> cleanly returns to originally dragged top: 300px!
    target.setHeight(90);
    ctrl.clampToViewport();
    expect(target.style.top).toBe('300px');
    ctrl.destroy();
  });

  it('preferBottomAnchor migrates legacy top saves to a bottom anchor so expanding grows upward', () => {
    lsStore.set('pos_legacy', JSON.stringify({ left: 100, top: 690 }));
    const target = createMockElement('div', { left: 100, top: 690, width: 320, height: 90 });
    const props: Record<string, string> = {};
    target.style.setProperty = (k: string, v: string) => {
      props[k] = v;
    };
    const handle = createMockElement('div');
    const ctrl = makeElementDraggable({ target, handle, storageKey: 'pos_legacy', preferBottomAnchor: true });

    expect(target.style.top).toBe('auto');
    expect(target.style.bottom).toBe('20px');
    expect(JSON.parse(lsStore.get('pos_legacy') || '{}')).toEqual({ left: 100, bottom: 20, anchorY: 'bottom' });
    expect(props['--ab-body-max']).toBe(`${800 - 20 - 90 - 8 - 4}px`);
    ctrl.destroy();
  });

  it('preferBottomAnchor keeps a bottom anchor when dragged while expanded and never shifts on collapse', () => {
    const target = createMockElement('div', { left: 800, top: 500, width: 320, height: 560 });
    const props: Record<string, string> = {};
    target.style.setProperty = (k: string, v: string) => {
      props[k] = v;
    };
    target.querySelector = () => ({ getBoundingClientRect: () => ({ height: 470 }) });
    const handle = createMockElement('div');
    const ctrl = makeElementDraggable({ target, handle, storageKey: 'pos_expanded', preferBottomAnchor: true });

    handle.dispatch('pointerdown', { button: 0, clientX: 820, clientY: 510, pointerId: 1 });
    (globalThis as any).window.dispatch('pointermove', { clientX: 820, clientY: 210, pointerId: 1 });
    (globalThis as any).window.dispatch('pointerup');

    expect(target.style.top).toBe('auto');
    expect(target.style.bottom).toBe('40px');
    expect(props['--ab-body-max']).toBe(`${800 - 40 - 90 - 8 - 4}px`);

    target.setHeight(90);
    target.querySelector = () => ({ getBoundingClientRect: () => ({ height: 0 }) });
    ctrl.clampToViewport();
    expect(target.style.top).toBe('auto');
    expect(target.style.bottom).toBe('40px');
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
