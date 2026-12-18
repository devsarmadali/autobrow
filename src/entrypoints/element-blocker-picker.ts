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

const PICKER_BAR_CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; }
.card {
  position: fixed;
  right: 20px;
  bottom: 20px;
  width: 340px;
  max-width: calc(100vw - 28px);
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid rgba(244, 63, 94, 0.55);
  border-radius: 12px;
  box-shadow: 0 18px 40px -10px rgba(0, 0, 0, 0.65);
  padding: 12px 14px;
  z-index: 2147483647;
  pointer-events: auto;
  font-size: 12px;
  line-height: 1.4;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  font-size: 12.5px;
  color: #ffffff;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f43f5e;
}
.badge {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(244, 63, 94, 0.18);
  color: #fda4af;
  border: 1px solid rgba(244, 63, 94, 0.35);
}
.badge.invalid {
  background: rgba(245, 158, 11, 0.2);
  color: #fcd34d;
  border-color: rgba(245, 158, 11, 0.4);
}
.label {
  display: block;
  font-size: 11px;
  color: #94a3b8;
  margin-bottom: 4px;
}
input, select {
  width: 100%;
  height: 30px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #1e293b;
  color: #f8fafc;
  padding: 0 9px;
  font-size: 11.5px;
}
input.mono {
  font-family: ui-monospace, Consolas, monospace;
}
input:focus, select:focus {
  outline: 2px solid #f43f5e;
  outline-offset: 1px;
}
.row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.btn {
  border: 1px solid #334155;
  background: #1e293b;
  color: #e2e8f0;
  border-radius: 7px;
  height: 29px;
  padding: 0 10px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.btn:hover:not(:disabled) {
  background: #334155;
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.btn.primary {
  flex: 1;
  border-color: #e11d48;
  background: #e11d48;
  color: #ffffff;
}
.btn.primary:hover:not(:disabled) {
  background: #be123c;
}
.check-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
  font-size: 11.5px;
  color: #cbd5e1;
}
.check-label {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.check-label input {
  width: 14px;
  height: 14px;
  margin: 0;
}
.hint {
  font-size: 10.5px;
  color: #94a3b8;
  margin-top: 6px;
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
  private previewEnabled = false;
  private currentSelector = '';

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
    const shadow = this.mountBarShell();
    const card = document.createElement('div');
    card.className = 'card';

    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('div');
    title.className = 'title';
    const dot = document.createElement('span');
    dot.className = 'dot';
    title.append(dot, document.createTextNode('Element Blocker Picker'));
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = 'ESC Cancel';
    cancelBtn.addEventListener('click', () => this.stop());
    head.append(title, cancelBtn);

    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent =
      'Hover any banner, sidebar, popup, or element and click to lock it. Scroll mouse wheel or press ArrowUp/ArrowDown to adjust container depth.';

    card.append(head, hint);
    shadow.appendChild(card);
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
    removeElementBlockerStyle(document, PICKER_CURSOR_STYLE_ID);
    this.highlightElement(el);

    const shadow = this.mountBarShell();
    const card = document.createElement('div');
    card.className = 'card';

    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('div');
    title.className = 'title';
    const dot = document.createElement('span');
    dot.className = 'dot';
    title.append(dot, document.createTextNode('Block Visual Element'));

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
