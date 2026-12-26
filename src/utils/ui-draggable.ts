/**
 * Shared smooth drag-and-drop controller for floating HUDs, docks, and on-page widgets.
 * Supports pointer + mouse fallback, 5px click-vs-drag threshold, interactive-control guard,
 * smart top/bottom edge anchoring (so bottom-half panels expand upward and collapse cleanly
 * back to their exact dragged bottom position), viewport clamping (on drag, restore, resize,
 * and expand/collapse), localStorage persistence, and double-click snap-back reset.
 */

export interface DraggableOptions {
  target: HTMLElement;
  handle: HTMLElement;
  storageKey?: string;
  margin?: number;
  thresholdPx?: number;
  onDragStateChange?: (dragging: boolean) => void;
  resetStyles?: () => void;
  /**
   * Prefer anchoring by CSS `bottom` whenever the expanded body can still grow upward.
   * Pair with a `.collapse` grid wrapper and `max-height: var(--ab-body-max)` on the body.
   */
  preferBottomAnchor?: boolean;
  bodyMaxHeightVar?: string;
}

export interface DraggableController {
  clampToViewport: () => void;
  resetPosition: () => void;
  wasRecentlyDragged: () => boolean;
  syncBodyBudget: () => void;
  destroy: () => void;
}

interface SavedPosition {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  anchorX?: 'left' | 'right';
  anchorY?: 'top' | 'bottom';
}

const INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, label, [role="tab"], [data-no-drag]';

function readSavedPosition(key?: string): SavedPosition | null {
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const hasLeft = typeof parsed.left === 'number' && Number.isFinite(parsed.left);
    const hasRight = typeof parsed.right === 'number' && Number.isFinite(parsed.right);
    if (!hasLeft && !hasRight) return null;

    const xPart: Pick<SavedPosition, 'left' | 'right' | 'anchorX'> =
      parsed.anchorX === 'right' && hasRight
        ? { right: parsed.right, anchorX: 'right' }
        : hasLeft
        ? { left: parsed.left }
        : { right: parsed.right, anchorX: 'right' };

    if (
      parsed.anchorY === 'bottom' &&
      typeof parsed.bottom === 'number' &&
      Number.isFinite(parsed.bottom)
    ) {
      return { ...xPart, bottom: parsed.bottom, anchorY: 'bottom' };
    }
    if (typeof parsed.top === 'number' && Number.isFinite(parsed.top)) {
      return { ...xPart, top: parsed.top, anchorY: 'top' };
    }
    if (typeof parsed.bottom === 'number' && Number.isFinite(parsed.bottom)) {
      return { ...xPart, bottom: parsed.bottom, anchorY: 'bottom' };
    }
  } catch {}
  return null;
}

function savePosition(key: string | undefined, pos: SavedPosition): void {
  if (!key || typeof localStorage === 'undefined') return;
  try {
    const xPart: Pick<SavedPosition, 'left' | 'right' | 'anchorX'> =
      pos.anchorX === 'right'
        ? { right: Math.round(pos.right ?? 0), anchorX: 'right' }
        : { left: Math.round(pos.left ?? 0) };
    const payload: SavedPosition =
      pos.anchorY === 'bottom'
        ? {
            ...xPart,
            bottom: Math.round(pos.bottom ?? 0),
            anchorY: 'bottom',
          }
        : {
            ...xPart,
            top: Math.round(pos.top ?? 0),
            anchorY: 'top',
          };
    localStorage.setItem(key, JSON.stringify(payload));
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
  // eslint-disable-next-line prefer-const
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
  let anchorState: SavedPosition | null = null;

  const preferBottom = Boolean(opts.preferBottomAnchor);
  const budgetVar = opts.bodyMaxHeightVar || (preferBottom ? '--ab-body-max' : '');

  const getViewportSize = () => {
    const de = typeof document !== 'undefined' ? document.documentElement : undefined;
    const cw = de && de.clientWidth > 0 ? de.clientWidth : 0;
    const ch = de && de.clientHeight > 0 ? de.clientHeight : 0;
    return {
      vw: cw || (typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 1280),
      vh: ch || (typeof window !== 'undefined' && typeof window.innerHeight === 'number' ? window.innerHeight : 720),
    };
  };

  const getTargetRect = () => {
    if (typeof target.getBoundingClientRect === 'function') {
      const r = target.getBoundingClientRect();
      if (r && (r.width > 0 || r.height > 0 || r.left !== 0 || r.top !== 0)) {
        return r;
      }
    }
    const { vh } = getViewportSize();
    const left = parseFloat(target.style?.left || '0') || 0;
    const width = (target as any).offsetWidth || 260;
    const height = (target as any).offsetHeight || 60;
    const topStyle = target.style?.top;
    const bottomStyle = target.style?.bottom;
    let top = 0;
    if (topStyle && topStyle !== 'auto') {
      top = parseFloat(topStyle) || 0;
    } else if (bottomStyle && bottomStyle !== 'auto') {
      top = vh - height - (parseFloat(bottomStyle) || 0);
    }
    return { left, top, width, height, right: left + width, bottom: top + height };
  };

  const measureChromeHeight = (): number => {
    const r = getTargetRect();
    const collapse =
      typeof (target as any).querySelector === 'function'
        ? ((target as any).querySelector('.collapse') as HTMLElement | null)
        : null;
    const ch = collapse && typeof collapse.getBoundingClientRect === 'function' ? collapse.getBoundingClientRect().height : 0;
    const diff = Math.round((r.height || 88) - ch);
    return Math.max(72, diff > 0 ? diff : 88);
  };

  const syncBodyBudget = (): void => {
    if (!budgetVar || !target.style || typeof target.style.setProperty !== 'function') return;
    const { vh } = getViewportSize();
    const chromeH = measureChromeHeight();
    let avail: number;
    if (anchorState && anchorState.anchorY === 'top') {
      avail = Math.floor(vh - (anchorState.top ?? margin) - chromeH - margin - 4);
    } else {
      let b = anchorState?.bottom;
      if (b == null) {
        b = parseFloat(target.style.bottom || '');
        if (!Number.isFinite(b) && (target as any).isConnected && typeof getComputedStyle === 'function') {
          b = parseFloat(getComputedStyle(target).bottom);
        }
        if (!Number.isFinite(b)) b = 20;
      }
      avail = Math.floor(vh - (b as number) - chromeH - margin - 4);
    }
    target.style.setProperty(budgetVar, `${Math.max(160, avail)}px`);
  };

  const applyTopPosition = (left: number, top: number) => {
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
  };

  const applyAnchor = (anchor: SavedPosition): void => {
    const { vw, vh } = getViewportSize();
    const rect = getTargetRect();
    const width = rect.width || 0;
    const height = rect.height || 0;

    const maxX = Math.max(margin, vw - Math.min(width, vw - margin * 2) - margin);
    const maxEdge = Math.max(margin, vh - Math.min(height, vh - margin * 2) - margin);

    if (!target.style) return;
    target.style.transform = 'none';

    if (anchor.anchorX === 'right') {
      const clampedRight = Math.min(maxX, Math.max(margin, anchor.right ?? margin));
      target.style.right = `${Math.round(clampedRight)}px`;
      target.style.left = 'auto';
    } else {
      const clampedLeft = Math.min(maxX, Math.max(margin, anchor.left ?? margin));
      target.style.left = `${Math.round(clampedLeft)}px`;
      target.style.right = 'auto';
    }

    if (anchor.anchorY === 'bottom') {
      const clampedBottom = Math.min(maxEdge, Math.max(margin, anchor.bottom ?? margin));
      target.style.bottom = `${Math.round(clampedBottom)}px`;
      target.style.top = 'auto';
    } else {
      const clampedTop = Math.min(maxEdge, Math.max(margin, anchor.top ?? margin));
      target.style.top = `${Math.round(clampedTop)}px`;
      target.style.bottom = 'auto';
    }
    syncBodyBudget();
  };

  const commitAnchorFromRect = (left: number, top: number): SavedPosition => {
    const { vw, vh } = getViewportSize();
    const rect = getTargetRect();
    const width = rect.width || 0;
    const height = rect.height || 0;

    const maxLeft = Math.max(margin, vw - Math.min(width, vw - margin * 2) - margin);
    const maxTop = Math.max(margin, vh - Math.min(height, vh - margin * 2) - margin);

    const clampedLeft = Math.round(Math.min(maxLeft, Math.max(margin, left)));
    const clampedTop = Math.round(Math.min(maxTop, Math.max(margin, top)));

    const isRightHalf = clampedLeft + width / 2 >= vw / 2;
    const xPart: Pick<SavedPosition, 'left' | 'right' | 'anchorX'> = isRightHalf
      ? { right: Math.round(Math.max(margin, vw - (clampedLeft + width))), anchorX: 'right' }
      : { left: clampedLeft };

    // Anchor to whichever vertical edge the panel sits closest to so expanding/collapsing
    // grows away from that edge and always returns to the exact dragged spot.
    const bottomGap = Math.round(Math.max(margin, vh - (clampedTop + height)));
    const isBottomHalf = preferBottom
      ? vh - bottomGap - measureChromeHeight() - margin - 4 >= 180
      : clampedTop + height / 2 >= vh / 2;
    const nextAnchor: SavedPosition = isBottomHalf
      ? {
          ...xPart,
          bottom: Math.round(Math.max(margin, vh - (clampedTop + height))),
          anchorY: 'bottom',
        }
      : {
          ...xPart,
          top: clampedTop,
          anchorY: 'top',
        };

    anchorState = nextAnchor;
    applyAnchor(nextAnchor);
    return nextAnchor;
  };

  const clampToViewport = () => {
    if (!target.style) return;
    if (anchorState) {
      applyAnchor(anchorState);
      return;
    }
    if (!target.style.left && !target.style.top && !target.style.bottom) return;
    const left = parseFloat(target.style.left);
    if (target.style.bottom && target.style.bottom !== 'auto' && target.style.top === 'auto') {
      const bottom = parseFloat(target.style.bottom);
      if (Number.isFinite(left) && Number.isFinite(bottom)) {
        applyAnchor({ left, bottom, anchorY: 'bottom' });
        return;
      }
    }
    const top = parseFloat(target.style.top);
    if (Number.isFinite(left) && Number.isFinite(top)) {
      applyAnchor({ left, top, anchorY: 'top' });
    } else {
      const rect = getTargetRect();
      applyAnchor({ left: rect.left, top: rect.top, anchorY: 'top' });
    }
  };

  const resetPosition = () => {
    anchorState = null;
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

  // Restore saved coordinates immediately using intended anchor edge
  let saved = readSavedPosition(storageKey);
  if (saved && preferBottom && saved.anchorY === 'top' && typeof saved.top === 'number') {
    // Legacy top-anchored save: migrate to bottom anchor when the body can still grow upward
    const { vh } = getViewportSize();
    const estBottom = Math.round(Math.max(margin, vh - (saved.top + (getTargetRect().height || 88))));
    if (vh - estBottom - 88 - margin - 4 >= 180) {
      saved = {
        ...(saved.anchorX === 'right' ? { right: saved.right, anchorX: 'right' as const } : { left: saved.left }),
        bottom: estBottom,
        anchorY: 'bottom',
      };
      savePosition(storageKey, saved);
    }
  }
  if (saved) {
    anchorState = saved;
    applyAnchor(saved);
  } else {
    syncBodyBudget();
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
    applyTopPosition(initialLeft + dx, initialTop + dy);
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
        const committed = commitAnchorFromRect(left, top);
        savePosition(storageKey, committed);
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

  const onResize = () => {
    clampToViewport();
    syncBodyBudget();
  };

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
    syncBodyBudget,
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
