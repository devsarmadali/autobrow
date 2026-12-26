import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { ElementBlockScope } from '../types/script';
import {
  applyElementBlockerStyle,
  buildElementBlockerCss,
  buildScopeTarget,
  describeElementForRule,
  ELEMENT_BLOCKER_PREVIEW_STYLE_ID,
  generateBlockSelector,
  removeElementBlockerStyle,
  sanitizeBlockSelector,
} from '../utils/element-blocker';
import { DraggableController, makeElementDraggable } from '../utils/ui-draggable';
import { ResolvedUiTheme, resolveExtensionTheme, subscribeExtensionTheme } from '../utils/ui-theme';

/**
 * Lightweight runtime message helper kept local to avoid pulling heavy utility modules
 * into this injected picker script.
 */
async function sendBgMessage(message: any): Promise<any> {
  const g = globalThis as any;
  const api = g.browser ?? g.chrome;
  if (!api?.runtime?.sendMessage) return null;
  try {
    if (g.browser?.runtime?.sendMessage) {
      return await g.browser.runtime.sendMessage(message);
    }
    return await new Promise((resolve) => {
      api.runtime.sendMessage(message, (res: any) => {
        if (api.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(res);
      });
    });
  } catch {
    return null;
  }
}

const PICKER_OVERLAY_ID = 'autobrow-eb-overlay';
const PICKER_TOOLTIP_ID = 'autobrow-eb-tooltip';
const PICKER_BAR_HOST_ID = 'autobrow-eb-bar-host';
const PICKER_CURSOR_STYLE_ID = 'autobrow-eb-cursor-style';
const PICKER_POS_STORAGE_KEY = 'autobrow_pos_blocker_picker';

const PICKER_BAR_CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif; }
@keyframes ab-card-in {
  from { opacity: 0; transform: translateY(6px) scale(0.98); }
  to { opacity: 1; transform: none; }
}
.card {
  --bg: rgba(255, 255, 255, 0.96);
  --surface: #f8fafc;
  --surface-hover: #eef2f7;
  --border: #e2e8f0;
  --border-strong: #cbd5e1;
  --text: #0f172a;
  --text-2: #334155;
  --muted: #64748b;
  --rose: #e11d48;
  --rose-hover: #be123c;
  --rose-soft: #fff1f2;
  --rose-border: rgba(225, 29, 72, 0.35);
  --rose-text: #be123c;
  --amber-bg: #fffbeb;
  --amber-text: #92400e;
  --amber-border: rgba(217, 119, 6, 0.35);
  --shadow: 0 22px 46px -12px rgba(15, 23, 42, 0.25), 0 2px 8px rgba(15, 23, 42, 0.08);

  position: fixed;
  right: 20px;
  bottom: 20px;
  width: 356px;
  max-width: calc(100vw - 24px);
  background: var(--bg);
  backdrop-filter: blur(12px);
  color: var(--text);
  border: 1px solid var(--rose-border);
  border-radius: 14px;
  box-shadow: var(--shadow);
  padding: 14px 15px;
  z-index: 2147483647;
  pointer-events: auto;
  font-size: 12.5px;
  line-height: 1.45;
  animation: ab-card-in 180ms cubic-bezier(.22, 1, .36, 1);
}
.card[data-theme="dark"] {
  --bg: rgba(15, 23, 42, 0.94);
  --surface: #1e293b;
  --surface-hover: #334155;
  --border: #334155;
  --border-strong: #475569;
  --text: #f8fafc;
  --text-2: #cbd5e1;
  --muted: #94a3b8;
  --rose: #e11d48;
  --rose-hover: #f43f5e;
  --rose-soft: rgba(244, 63, 94, 0.18);
  --rose-border: rgba(244, 63, 94, 0.45);
  --rose-text: #fda4af;
  --amber-bg: rgba(245, 158, 11, 0.2);
  --amber-text: #fcd34d;
  --amber-border: rgba(245, 158, 11, 0.4);
  --shadow: 0 22px 46px -12px rgba(0, 0, 0, 0.72);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
  cursor: grab;
  user-select: none;
}
.title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: 700;
  font-size: 13px;
  color: var(--text);
}
.grip {
  color: var(--muted);
  font-size: 12px;
  line-height: 1;
  letter-spacing: -1px;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--rose);
  flex-shrink: 0;
}
.badge {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--rose-soft);
  color: var(--rose-text);
  border: 1px solid var(--rose-border);
  white-space: nowrap;
}
.badge.invalid {
  background: var(--amber-bg);
  color: var(--amber-text);
  border-color: var(--amber-border);
}
.label {
  display: block;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
  margin-bottom: 5px;
}
input, select {
  width: 100%;
  height: 34px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  padding: 0 10px;
  font-size: 12px;
}
input.mono {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11.5px;
}
input:focus, select:focus {
  outline: 2px solid var(--rose);
  outline-offset: 1px;
}
.row {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 9px;
}
.btn {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  border-radius: 8px;
  height: 32px;
  padding: 0 11px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, border-color 0.14s ease, transform 0.1s ease;
}
.btn:hover:not(:disabled) {
  background: var(--surface-hover);
}
.btn:active:not(:disabled) {
  transform: scale(0.97);
}
@media (prefers-reduced-motion: reduce) {
  .card, .btn { animation: none !important; transition: none !important; }
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.btn.primary {
  flex: 1;
  border-color: var(--rose);
  background: var(--rose);
  color: #ffffff;
  font-weight: 700;
}
.btn.primary:hover:not(:disabled) {
  background: var(--rose-hover);
  border-color: var(--rose-hover);
}
.check-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 9px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-2);
}
.check-label {
  display: flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  font-weight: 500;
}
.check-label input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--rose);
}
.hint {
  font-size: 11.5px;
  color: var(--muted);
  margin-top: 4px;
  line-height: 1.45;
}
.kbd-foot {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--muted);
  display: flex;
  justify-content: space-between;
  gap: 6px;
}
`;

class VisualElementBlockerPicker {
  private active = false;
  private locked = false;
  private currentEl: Element | null = null;
  private elementStack: Element[] = [];
  private overlayEl: HTMLDivElement | null = null;
  private tooltipEl: HTMLDivElement | null = null;
  private barHost: HTMLDivElement | null = null;
  private activeCard: HTMLElement | null = null;
  private dragController: DraggableController | null = null;
  private unsubscribeTheme: (() => void) | null = null;
  private currentTheme: ResolvedUiTheme = resolveExtensionTheme('system');
  private previewEnabled = false;
  private currentSelector = '';

  private applyThemeToSurface(): void {
    const isDark = this.currentTheme === 'dark';
    if (this.activeCard) {
      this.activeCard.setAttribute('data-theme', this.currentTheme);
    }
    if (this.tooltipEl) {
      this.tooltipEl.style.background = isDark ? 'rgba(15,23,42,0.96)' : 'rgba(255,255,255,0.98)';
      this.tooltipEl.style.color = isDark ? '#f8fafc' : '#0f172a';
      this.tooltipEl.style.border = isDark
        ? '1px solid rgba(244,63,94,0.55)'
        : '1px solid rgba(225,29,72,0.4)';
      this.tooltipEl.style.boxShadow = isDark
        ? '0 10px 24px -6px rgba(0,0,0,0.55)'
        : '0 10px 24px -6px rgba(15,23,42,0.18)';
    }
  }

  private getMountRoot(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    return document.documentElement || document.body || null;
  }

  private isElementNode(node: unknown): node is Element {
    return Boolean(node && typeof node === 'object' && (node as Node).nodeType === 1);
  }

  public start(): { mounted: boolean; error?: string } {
    if (typeof document === 'undefined') {
      return { mounted: false, error: 'Document is not available.' };
    }
    const root = this.getMountRoot();
    if (!root) {
      return { mounted: false, error: 'Document root not ready.' };
    }
    this.stop();
    this.active = true;
    this.locked = false;
    this.previewEnabled = false;
    this.elementStack = [];
    this.createOverlayAndTooltip(root);
    if (!this.unsubscribeTheme) {
      this.unsubscribeTheme = subscribeExtensionTheme((theme) => {
        this.currentTheme = theme;
        this.applyThemeToSurface();
      });
    }
    this.applyThemeToSurface();
    applyElementBlockerStyle(document, '* { cursor: crosshair !important; }', PICKER_CURSOR_STYLE_ID);
    this.showWaitingPrompt();
    this.bindEvents();
    return { mounted: true };
  }

  public stop(): void {
    this.active = false;
    this.locked = false;
    this.currentEl = null;
    this.elementStack = [];
    this.previewEnabled = false;
    this.dragController?.destroy();
    this.dragController = null;
    this.activeCard = null;
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
    removeElementBlockerStyle(document, ELEMENT_BLOCKER_PREVIEW_STYLE_ID);
    removeElementBlockerStyle(document, PICKER_CURSOR_STYLE_ID);
    document.removeEventListener('mousemove', this.handleMouseMove, true);
    document.removeEventListener('pointerdown', this.handlePointerBlock, true);
    document.removeEventListener('mousedown', this.handlePointerBlock, true);
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);
    document.removeEventListener('wheel', this.handleWheel, { capture: true } as EventListenerOptions);
    document.getElementById(PICKER_OVERLAY_ID)?.remove();
    document.getElementById(PICKER_TOOLTIP_ID)?.remove();
    document.getElementById(PICKER_BAR_HOST_ID)?.remove();
    this.overlayEl = null;
    this.tooltipEl = null;
    this.barHost = null;
  }

  private isPickerOwnNode(el: unknown): boolean {
    if (!this.isElementNode(el)) return false;
    const id = el.id || '';
    if (id.startsWith('autobrow-eb-') || id.startsWith('autobrow-picker-')) return true;
    return Boolean(el.closest?.(`#${PICKER_BAR_HOST_ID}, #${PICKER_OVERLAY_ID}, #${PICKER_TOOLTIP_ID}`));
  }

  private isEventFromPicker(e: Event): boolean {
    if (typeof (e as any).composedPath === 'function') {
      try {
        const path = (e as any).composedPath();
        if (Array.isArray(path) && path.some((n) => this.isPickerOwnNode(n))) {
          return true;
        }
      } catch {}
    }
    return this.isPickerOwnNode(e.target);
  }

  private createOverlayAndTooltip(root: HTMLElement): void {
    const overlay = document.createElement('div');
    overlay.id = PICKER_OVERLAY_ID;
    overlay.style.cssText =
      'position:fixed;pointer-events:none;border:2px solid #f43f5e;background:rgba(244,63,94,0.16);z-index:2147483646;display:none;box-sizing:border-box;border-radius:4px;transition:all 0.04s ease-out;';

    const tooltip = document.createElement('div');
    tooltip.id = PICKER_TOOLTIP_ID;
    tooltip.style.cssText =
      'position:fixed;pointer-events:none;z-index:2147483647;background:rgba(15,23,42,0.96);color:#f8fafc;border:1px solid rgba(244,63,94,0.55);padding:5px 10px;border-radius:7px;font:11px/1.35 ui-monospace,Consolas,monospace;box-shadow:0 10px 24px -6px rgba(0,0,0,0.55);display:none;max-width:380px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

    root.appendChild(overlay);
    root.appendChild(tooltip);
    this.overlayEl = overlay;
    this.tooltipEl = tooltip;
  }

  private mountBarShell(): ShadowRoot {
    document.getElementById(PICKER_BAR_HOST_ID)?.remove();
    const host = document.createElement('div');
    host.id = PICKER_BAR_HOST_ID;
    host.style.cssText =
      'all:initial !important;position:fixed !important;inset:0 !important;width:0 !important;height:0 !important;z-index:2147483647 !important;pointer-events:none !important;display:block !important;visibility:visible !important;opacity:1 !important;';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = PICKER_BAR_CSS;
    shadow.appendChild(style);
    const root = this.getMountRoot();
    if (root) root.appendChild(host);
    this.barHost = host;
    return shadow;
  }

  private showWaitingPrompt(): void {
    this.dragController?.destroy();
    this.dragController = null;
    const shadow = this.mountBarShell();
    const card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('data-theme', this.currentTheme);
    this.activeCard = card;

    const head = document.createElement('div');
    head.className = 'head';
    head.title = 'Drag to move · Double-click to reset position';
    const title = document.createElement('div');
    title.className = 'title';
    const grip = document.createElement('span');
    grip.className = 'grip';
    grip.textContent = '⋮⋮';
    const dot = document.createElement('span');
    dot.className = 'dot';
    title.append(grip, dot, document.createTextNode('Element Blocker Picker'));
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = 'Esc';
    cancelBtn.title = 'Cancel picker (Esc)';
    cancelBtn.addEventListener('click', () => this.stop());
    head.append(title, cancelBtn);

    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent =
      'Hover any banner, sidebar, popup, or element and click to lock it.';

    const kbd = document.createElement('div');
    kbd.className = 'kbd-foot';
    kbd.textContent = 'Scroll / ↑↓ depth  ·  Enter lock  ·  Esc cancel';

    card.append(head, hint, kbd);
    shadow.appendChild(card);
    this.dragController = makeElementDraggable({
      target: card,
      handle: head,
      storageKey: PICKER_POS_STORAGE_KEY,
    });
  }

  private bindEvents(): void {
    document.addEventListener('mousemove', this.handleMouseMove, true);
    document.addEventListener('pointerdown', this.handlePointerBlock, true);
    document.addEventListener('mousedown', this.handlePointerBlock, true);
    document.addEventListener('click', this.handleClick, true);
    document.addEventListener('keydown', this.handleKeyDown, true);
    document.addEventListener('wheel', this.handleWheel, { capture: true, passive: false });
  }

  private handlePointerBlock = (e: Event): void => {
    if (!this.active || this.locked) return;
    if (this.isEventFromPicker(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };

  private highlightElement(el: Element): void {
    this.currentEl = el;
    this.currentSelector = generateBlockSelector(el);
    const rect = el.getBoundingClientRect();

    if (this.overlayEl) {
      this.overlayEl.style.display = 'block';
      this.overlayEl.style.top = `${rect.top}px`;
      this.overlayEl.style.left = `${rect.left}px`;
      this.overlayEl.style.width = `${rect.width}px`;
      this.overlayEl.style.height = `${rect.height}px`;
    }

    if (this.tooltipEl) {
      const matches = this.safeMatchCount(this.currentSelector);
      const matchText = matches >= 0 ? `Matches ${matches}` : 'Selector';
      this.tooltipEl.textContent = `${this.currentSelector}  •  ${Math.round(rect.width)}×${Math.round(rect.height)}  •  ${matchText}`;
      this.tooltipEl.style.display = 'block';
      const top = rect.top > 38 ? rect.top - 32 : Math.min(window.innerHeight - 36, rect.bottom + 6);
      const left = Math.min(Math.max(10, rect.left), Math.max(10, window.innerWidth - 390));
      this.tooltipEl.style.top = `${top}px`;
      this.tooltipEl.style.left = `${left}px`;
    }
  }

  private safeMatchCount(selector: string): number {
    const clean = sanitizeBlockSelector(selector);
    if (!clean) return -1;
    try {
      return document.querySelectorAll(clean).length;
    } catch {
      return -1;
    }
  }

  private stepParent(): boolean {
    if (!this.currentEl) return false;
    const parent = this.currentEl.parentElement;
    if (!parent || parent.tagName === 'HTML' || parent.tagName === 'BODY') return false;
    this.elementStack.push(this.currentEl);
    this.highlightElement(parent);
    return true;
  }

  private stepChild(): boolean {
    const prev = this.elementStack.pop();
    if (!prev || !prev.isConnected) return false;
    this.highlightElement(prev);
    return true;
  }

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.active || this.locked) return;
    if (this.isEventFromPicker(e)) return;
    const pointed = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
    const target = pointed || (this.isElementNode(e.target) ? e.target : null);
    if (!target || this.isPickerOwnNode(target)) return;
    if (target.tagName === 'HTML' || target.tagName === 'BODY') return;
    if (target !== this.currentEl) {
      this.elementStack = [];
      this.highlightElement(target);
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.active || this.locked) return;
    if (this.isEventFromPicker(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (e.deltaY < 0) {
      this.stepParent();
    } else if (e.deltaY > 0) {
      this.stepChild();
    }
  };

  private handleClick = (e: MouseEvent): void => {
    if (!this.active) return;
    if (this.isEventFromPicker(e)) return;
    if (this.locked) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    let target = this.currentEl;
    if (!target || !target.isConnected) {
      const pointed = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
      const cand = pointed || (this.isElementNode(e.target) ? e.target : null);
      if (cand && !this.isPickerOwnNode(cand) && cand.tagName !== 'HTML' && cand.tagName !== 'BODY') {
        target = cand;
      }
    }
    if (target) {
      this.lockTarget(target);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.stop();
      return;
    }
    if (this.locked) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      this.stepParent();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      this.stepChild();
    } else if ((e.key === 'Enter' || e.key === ' ') && this.currentEl) {
      e.preventDefault();
      e.stopPropagation();
      this.lockTarget(this.currentEl);
    }
  };

  private updatePreview(): void {
    if (!this.previewEnabled) {
      removeElementBlockerStyle(document, ELEMENT_BLOCKER_PREVIEW_STYLE_ID);
      return;
    }
    const clean = sanitizeBlockSelector(this.currentSelector);
    if (!clean) {
      removeElementBlockerStyle(document, ELEMENT_BLOCKER_PREVIEW_STYLE_ID);
      return;
    }
    applyElementBlockerStyle(
      document,
      `${clean} { display: none !important; visibility: hidden !important; pointer-events: none !important; }`,
      ELEMENT_BLOCKER_PREVIEW_STYLE_ID
    );
  }

  private lockTarget(el: Element): void {
    this.locked = true;
    this.dragController?.destroy();
    this.dragController = null;
    removeElementBlockerStyle(document, PICKER_CURSOR_STYLE_ID);
    this.highlightElement(el);

    const shadow = this.mountBarShell();
    const card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('data-theme', this.currentTheme);
    this.activeCard = card;

    const head = document.createElement('div');
    head.className = 'head';
    head.title = 'Drag to move · Double-click to reset position';
    const title = document.createElement('div');
    title.className = 'title';
    const grip = document.createElement('span');
    grip.className = 'grip';
    grip.textContent = '⋮⋮';
    const dot = document.createElement('span');
    dot.className = 'dot';
    title.append(grip, dot, document.createTextNode('Block Visual Element'));

    const matchBadge = document.createElement('span');
    matchBadge.className = 'badge';
    head.append(title, matchBadge);

    const selLabel = document.createElement('label');
    selLabel.className = 'label';
    selLabel.textContent = 'CSS Selector';
    const selInput = document.createElement('input');
    selInput.type = 'text';
    selInput.className = 'mono';
    selInput.value = this.currentSelector;

    const refreshMatchUi = (blockBtn: HTMLButtonElement) => {
      this.currentSelector = selInput.value;
      const count = this.safeMatchCount(selInput.value);
      const clean = sanitizeBlockSelector(selInput.value);
      if (!clean || count < 0) {
        matchBadge.textContent = 'Invalid';
        matchBadge.className = 'badge invalid';
        blockBtn.disabled = true;
      } else {
        matchBadge.textContent = `${count} match${count === 1 ? '' : 'es'}`;
        matchBadge.className = 'badge';
        blockBtn.disabled = false;
      }
      this.updatePreview();
    };

    const navRow = document.createElement('div');
    navRow.className = 'row';
    const parentBtn = document.createElement('button');
    parentBtn.type = 'button';
    parentBtn.className = 'btn';
    parentBtn.textContent = '↑ Parent';
    const childBtn = document.createElement('button');
    childBtn.type = 'button';
    childBtn.className = 'btn';
    childBtn.textContent = '↓ Child';

    const scopeSelect = document.createElement('select');
    const scopes: Array<[ElementBlockScope, string]> = [
      ['domain', 'This Domain'],
      ['exact_url', 'Exact Page URL'],
      ['url_prefix', 'URL Prefix'],
      ['all_sites', 'All Websites'],
    ];
    for (const [val, txt] of scopes) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = txt;
      scopeSelect.appendChild(opt);
    }
    navRow.append(parentBtn, childBtn, scopeSelect);

    const checkRow = document.createElement('div');
    checkRow.className = 'check-row';
    const previewLabel = document.createElement('label');
    previewLabel.className = 'check-label';
    const previewCb = document.createElement('input');
    previewCb.type = 'checkbox';
    previewLabel.append(previewCb, document.createTextNode('Preview hide'));
    const pickAgainBtn = document.createElement('button');
    pickAgainBtn.type = 'button';
    pickAgainBtn.className = 'btn';
    pickAgainBtn.textContent = 'Pick Again';
    checkRow.append(previewLabel, pickAgainBtn);

    const actionRow = document.createElement('div');
    actionRow.className = 'row';
    const blockBtn = document.createElement('button');
    blockBtn.type = 'button';
    blockBtn.className = 'btn primary';
    blockBtn.textContent = 'Block Element';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = 'Cancel';
    actionRow.append(blockBtn, cancelBtn);

    selInput.addEventListener('input', () => refreshMatchUi(blockBtn));
    previewCb.addEventListener('change', () => {
      this.previewEnabled = previewCb.checked;
      this.updatePreview();
    });
    parentBtn.addEventListener('click', () => {
      if (this.stepParent()) {
        selInput.value = this.currentSelector;
        refreshMatchUi(blockBtn);
      }
    });
    childBtn.addEventListener('click', () => {
      if (this.stepChild()) {
        selInput.value = this.currentSelector;
        refreshMatchUi(blockBtn);
      }
    });
    pickAgainBtn.addEventListener('click', () => {
      this.previewEnabled = false;
      removeElementBlockerStyle(document, ELEMENT_BLOCKER_PREVIEW_STYLE_ID);
      applyElementBlockerStyle(document, '* { cursor: crosshair !important; }', PICKER_CURSOR_STYLE_ID);
      this.locked = false;
      this.showWaitingPrompt();
    });
    cancelBtn.addEventListener('click', () => this.stop());
    blockBtn.addEventListener('click', async () => {
      const clean = sanitizeBlockSelector(selInput.value);
      if (!clean) return;
      blockBtn.disabled = true;
      blockBtn.textContent = 'Saving…';
      const scope = scopeSelect.value as ElementBlockScope;
      const sourceUrl = window.location.href;
      const { hostname, urlPattern } = buildScopeTarget(sourceUrl, scope);
      const label = this.currentEl ? describeElementForRule(this.currentEl) : clean;
      const res = await sendBgMessage({
        type: 'ADD_ELEMENT_BLOCK_RULE',
        rule: {
          selector: clean,
          scope,
          hostname,
          urlPattern,
          sourceUrl,
          label,
          enabled: true,
        },
      });
      if (res?.enabled !== false && Array.isArray(res?.rules)) {
        applyElementBlockerStyle(document, buildElementBlockerCss(res.rules, sourceUrl));
      } else {
        applyElementBlockerStyle(
          document,
          `${clean} { display: none !important; visibility: hidden !important; pointer-events: none !important; }`
        );
      }
      this.stop();
    });

    card.append(head, selLabel, selInput, navRow, checkRow, actionRow);
    shadow.appendChild(card);
    this.dragController = makeElementDraggable({
      target: card,
      handle: head,
      storageKey: PICKER_POS_STORAGE_KEY,
    });
    refreshMatchUi(blockBtn);
  }
}

export default defineUnlistedScript(() => {
  const w = window as any;
  const instance = w.__autobrowElementBlockerPickerInstance || new VisualElementBlockerPicker();
  w.__autobrowElementBlockerPickerInstance = instance;

  if (!w.__autobrowElementBlockerPicker) {
    w.__autobrowElementBlockerPicker = {
      start: () => instance.start(),
      stop: () => instance.stop(),
    };
  }

  delete w.__autobrowPendingBlockerPickerStart;
  try {
    return instance.start();
  } catch (err: any) {
    return { mounted: false, error: err?.message || String(err) };
  }
});
