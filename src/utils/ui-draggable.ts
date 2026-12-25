/**
 * Shared smooth drag-and-drop controller for floating HUDs, docks, and on-page widgets.
 * Supports pointer + mouse fallback, 5px click-vs-drag threshold, interactive-control guard,
 * viewport clamping (on drag, restore, resize, and toggle), localStorage persistence,
 * and double-click snap-back reset.
 */

export interface DraggableOptions {
  target: HTMLElement;
  handle: HTMLElement;
  storageKey?: string;
  margin?: number;
  thresholdPx?: number;
  onDragStateChange?: (dragging: boolean) => void;
  resetStyles?: () => void;
}

export interface DraggableController {
  clampToViewport: () => void;
  resetPosition: () => void;
  wasRecentlyDragged: () => boolean;
  destroy: () => void;
}

interface SavedPosition {
  left: number;
  top: number;
}

const INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, label, [role="tab"], [data-no-drag]';

function readSavedPosition(key?: string): SavedPosition | null {
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.left === 'number' &&
      typeof parsed.top === 'number' &&
      Number.isFinite(parsed.left) &&
      Number.isFinite(parsed.top)
    ) {
      return { left: parsed.left, top: parsed.top };
    }
  } catch {}
  return null;
}

function savePosition(key: string | undefined, pos: SavedPosition): void {
  if (!key || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify({ left: Math.round(pos.left), top: Math.round(pos.top) }));
  } catch {}
}

function clearSavedPosition(key?: string): void {
  if (!key || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

function isInteractiveTarget(target: EventTarget | null, handle: HTMLElement): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  if (el === handle) return false;
  if (typeof el.closest === 'function') {
    const match = el.closest(INTERACTIVE_SELECTOR);
    if (match && match !== handle && handle.contains(match)) return true;
  }
  const tag = (el.tagName || '').toUpperCase();
  if (
    tag === 'BUTTON' ||
    tag === 'INPUT' ||
    tag === 'SELECT' ||
    tag === 'TEXTAREA' ||
    tag === 'A'
  ) {
    return true;
  }
  return false;
}

export function makeElementDraggable(opts: DraggableOptions): DraggableController {
  const { target, handle, storageKey, onDragStateChange, resetStyles } = opts;
  const margin = typeof opts.margin === 'number' && Number.isFinite(opts.margin) ? opts.margin : 8;
  const thresholdPx =
    typeof opts.thresholdPx === 'number' && Number.isFinite(opts.thresholdPx) ? opts.thresholdPx : 5;

  let active = false;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let initialLeft = 0;
  let initialTop = 0;
  let lastDragEndedAt = 0;
  let activePointerId: number | null = null;
  let prevUserSelect = '';

  const getViewportSize = () => ({
    vw: typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 1280,
    vh: typeof window !== 'undefined' && typeof window.innerHeight === 'number' ? window.innerHeight : 720,
  });

  const getTargetRect = () => {
    if (typeof target.getBoundingClientRect === 'function') {
      const r = target.getBoundingClientRect();
      if (r && (r.width > 0 || r.height > 0 || r.left !== 0 || r.top !== 0)) {
        return r;
      }
    }
    const left = parseFloat(target.style?.left || '0') || 0;
    const top = parseFloat(target.style?.top || '0') || 0;
    const width = (target as any).offsetWidth || 260;
    const height = (target as any).offsetHeight || 60;
    return { left, top, width, height, right: left + width, bottom: top + height };
  };

  const applyClampedPosition = (left: number, top: number): SavedPosition => {
    const { vw, vh } = getViewportSize();
    const rect = getTargetRect();
    const width = rect.width || 0;
    const height = rect.height || 0;

    const maxLeft = Math.max(margin, vw - Math.min(width, vw - margin * 2) - margin);
    const maxTop = Math.max(margin, vh - Math.min(height, vh - margin * 2) - margin);

    const clampedLeft = Math.min(maxLeft, Math.max(margin, left));
    const clampedTop = Math.min(maxTop, Math.max(margin, top));

    if (target.style) {
      target.style.left = `${Math.round(clampedLeft)}px`;
      target.style.top = `${Math.round(clampedTop)}px`;
      target.style.right = 'auto';
      target.style.bottom = 'auto';
      target.style.transform = 'none';
    }
    return { left: clampedLeft, top: clampedTop };
  };

  const clampToViewport = () => {
    if (!target.style) return;
    if (!target.style.left && !target.style.top) return;
    const left = parseFloat(target.style.left);
    const top = parseFloat(target.style.top);
    if (Number.isFinite(left) && Number.isFinite(top)) {
      applyClampedPosition(left, top);
    } else {
      const rect = getTargetRect();
      applyClampedPosition(rect.left, rect.top);
    }
  };

  const resetPosition = () => {
    clearSavedPosition(storageKey);
    if (target.style) {
      target.style.left = '';
      target.style.top = '';
      target.style.right = '';
      target.style.bottom = '';
      target.style.transform = '';
    }
    resetStyles?.();
  };

  // Restore saved coordinates immediately
  const saved = readSavedPosition(storageKey);
  if (saved) {
    applyClampedPosition(saved.left, saved.top);
  }

  if (handle.style) {
    if (!handle.style.cursor) handle.style.cursor = 'grab';
    handle.style.touchAction = 'none';
  }
  if (typeof handle.setAttribute === 'function' && !handle.getAttribute?.('title')) {
    handle.setAttribute('title', 'Drag to move · Double-click to reset position');
  }

  const moveTo = (clientX: number, clientY: number) => {
    if (!active) return;
    const dx = clientX - startX;
    const dy = clientY - startY;
    if (!dragging) {
      if (Math.hypot(dx, dy) < thresholdPx) return;
      dragging = true;
      prevUserSelect = document?.body?.style?.userSelect || '';
      if (document?.body?.style) document.body.style.userSelect = 'none';
      if (handle.style) handle.style.cursor = 'grabbing';
      onDragStateChange?.(true);
    }
    applyClampedPosition(initialLeft + dx, initialTop + dy);
  };

  const finishDrag = () => {
    if (!active) return;
    active = false;
    if (dragging) {
      dragging = false;
      lastDragEndedAt = Date.now();
      if (document?.body?.style) document.body.style.userSelect = prevUserSelect;
      if (handle.style) handle.style.cursor = 'grab';
      const left = parseFloat(target.style?.left || '');
      const top = parseFloat(target.style?.top || '');
      if (Number.isFinite(left) && Number.isFinite(top)) {
        const clamped = applyClampedPosition(left, top);
        savePosition(storageKey, clamped);
      }
      onDragStateChange?.(false);
    }
    if (activePointerId !== null && typeof (handle as any).releasePointerCapture === 'function') {
      try {
        (handle as any).releasePointerCapture(activePointerId);
      } catch {}
    }
    activePointerId = null;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
  };

  const beginDrag = (clientX: number, clientY: number, pointerId: number | null) => {
    active = true;
    dragging = false;
    startX = clientX;
    startY = clientY;
    const rect = getTargetRect();
    initialLeft = rect.left;
    initialTop = rect.top;
    activePointerId = pointerId;
    if (pointerId !== null && typeof (handle as any).setPointerCapture === 'function') {
      try {
        (handle as any).setPointerCapture(pointerId);
      } catch {}
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    moveTo(e.clientX, e.clientY);
  };
  const onPointerUp = () => finishDrag();

  const onMouseMove = (e: MouseEvent) => moveTo(e.clientX, e.clientY);
  const onMouseUp = () => finishDrag();

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (isInteractiveTarget(e.target, handle)) return;
    beginDrag(e.clientX, e.clientY, typeof e.pointerId === 'number' ? e.pointerId : null);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    }
  };

  const onMouseDown = (e: MouseEvent) => {
    if (active) return; // Already handled by pointerdown
    if (e.button !== undefined && e.button !== 0) return;
    if (isInteractiveTarget(e.target, handle)) return;
    beginDrag(e.clientX, e.clientY, null);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('mousemove', onMouseMove, { passive: true });
      window.addEventListener('mouseup', onMouseUp);
    }
  };

  const onDblClick = (e: MouseEvent) => {
    if (isInteractiveTarget(e.target, handle)) return;
    resetPosition();
  };

  const onClickCapture = (e: MouseEvent) => {
    if (Date.now() - lastDragEndedAt < 200) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onResize = () => clampToViewport();

  handle.addEventListener?.('pointerdown', onPointerDown as any);
  handle.addEventListener?.('mousedown', onMouseDown as any);
  handle.addEventListener?.('dblclick', onDblClick as any);
  handle.addEventListener?.('click', onClickCapture as any, true);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', onResize, { passive: true });
  }

  return {
    clampToViewport,
    resetPosition,
    wasRecentlyDragged: () => Date.now() - lastDragEndedAt < 220,
    destroy: () => {
      finishDrag();
      handle.removeEventListener?.('pointerdown', onPointerDown as any);
      handle.removeEventListener?.('mousedown', onMouseDown as any);
      handle.removeEventListener?.('dblclick', onDblClick as any);
      handle.removeEventListener?.('click', onClickCapture as any, true);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onResize);
      }
    },
  };
}
