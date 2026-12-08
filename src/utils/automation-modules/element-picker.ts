import { FormAutomationEngine } from './form-engine';

/**
 * Visual element inspector allowing users to point-and-click to discover optimal CSS selectors
 * for their automation scripts.
 */
export interface PickedElementResult {
  selector: string;
  element: Element;
  coords: { x: number; y: number; relX: number; relY: number };
}

export class ElementPicker {
  private overlay: HTMLDivElement | null = null;
  private tooltip: HTMLDivElement | null = null;
  private currentElement: Element | null = null;
  private lastSelector: string = '';
  private lastCoords: { x: number; y: number; relX: number; relY: number } = { x: 0, y: 0, relX: 0.5, relY: 0.5 };
  private resolvePromise: ((selector: string | null) => void) | null = null;
  private resolveWithElementPromise: ((res: PickedElementResult | null) => void) | null = null;

  start(): Promise<string | null> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
      this.resolveWithElementPromise = null;
      this.createUI();
      this.bindEvents();
    });
  }

  /**
   * Starts visual element picker and returns the generated CSS selector, picked DOM Element, and pointer coordinates.
   */
  startWithElement(): Promise<PickedElementResult | null> {
    return new Promise((resolve) => {
      this.resolvePromise = null;
      this.resolveWithElementPromise = resolve;
      this.createUI();
      this.bindEvents();
    });
  }

  private createUI() {
    this.overlay = document.createElement('div');
    this.overlay.id = 'autobrow-picker-overlay';
    this.overlay.style.cssText = `
      position: fixed;
      pointer-events: none;
      border: 2px solid #6366f1;
      background: rgba(99, 102, 241, 0.15);
      z-index: 2147483646;
      transition: all 0.05s ease-out;
      display: none;
      box-sizing: border-box;
      border-radius: 4px;
    `;

    this.tooltip = document.createElement('div');
    this.tooltip.id = 'autobrow-picker-tooltip';
    this.tooltip.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      background: rgba(15, 23, 42, 0.96);
      backdrop-filter: blur(8px);
      color: #f8fafc;
      border: 1px solid rgba(129, 140, 248, 0.5);
      padding: 6px 11px;
      border-radius: 8px;
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      pointer-events: none;
      box-shadow: 0 12px 28px -6px rgba(0, 0, 0, 0.55);
      display: none;
      max-width: 340px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    `;

    // Instructions top banner
    const banner = document.createElement('div');
    banner.id = 'autobrow-picker-banner';
    banner.style.cssText = `
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483647;
      background: rgba(15, 23, 42, 0.96);
      backdrop-filter: blur(10px);
      color: #f1f5f9;
      border: 1px solid rgba(129, 140, 248, 0.5);
      padding: 8px 14px;
      border-radius: 10px;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      font-weight: 500;
      box-shadow: 0 16px 32px -8px rgba(0, 0, 0, 0.55);
      display: flex;
      align-items: center;
      gap: 12px;
    `;
    banner.innerHTML = `
      <span>🎯 <strong style="color:#ffffff;font-weight:600;">Autobrow Picker:</strong> Hover target &amp; press <kbd style="background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:1px 6px;border-radius:4px;font-family:monospace;font-size:11px;">Ctrl</kbd> / <kbd style="background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:1px 6px;border-radius:4px;font-family:monospace;font-size:11px;">Space</kbd> or Click</span>
      <span style="background:#1e293b;border:1px solid #334155;color:#cbd5e1;padding:2px 8px;border-radius:6px;font-size:11px;font-family:monospace;">ESC Cancel</span>
    `;

    document.body.appendChild(this.overlay);
    document.body.appendChild(this.tooltip);
    document.body.appendChild(banner);
  }

  private bindEvents() {
    document.addEventListener('mousemove', this.handleMouseMove, true);
    document.addEventListener('click', this.handleClick, true);
    document.addEventListener('keydown', this.handleKeyDown, true);
  }

  private handleMouseMove = (e: MouseEvent) => {
    const pointed = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
    const target = pointed || (e.target instanceof Element ? e.target : null);
    if (!target || target.id?.startsWith('autobrow-picker-')) return;

    const sameElement = target === this.currentElement;
    this.currentElement = target;
    const rect = target.getBoundingClientRect();
    const relX = Number(((e.clientX - rect.left) / Math.max(1, rect.width)).toFixed(2));
    const relY = Number(((e.clientY - rect.top) / Math.max(1, rect.height)).toFixed(2));
    this.lastCoords = {
      x: Math.round(e.clientX),
      y: Math.round(e.clientY),
      relX,
      relY,
    };

    if (this.overlay && !sameElement) {
      this.overlay.style.display = 'block';
      this.overlay.style.top = `${rect.top}px`;
      this.overlay.style.left = `${rect.left}px`;
      this.overlay.style.width = `${rect.width}px`;
      this.overlay.style.height = `${rect.height}px`;
    }

    if (this.tooltip) {
      if (!sameElement || !this.lastSelector) {
        this.lastSelector = FormAutomationEngine.generateCssSelector(target);
      }
      this.tooltip.style.display = 'block';
      this.tooltip.innerText = `${this.lastSelector}  •  (${Math.round(e.clientX)}, ${Math.round(e.clientY)}) [Tap Ctrl / Space or Click]`;
      this.tooltip.style.top = `${Math.max(10, rect.top - 32)}px`;
      this.tooltip.style.left = `${Math.min((typeof window !== 'undefined' ? window.innerWidth : 1280) - 360, Math.max(10, rect.left))}px`;
    }
  };

  private finalizeSelection() {
    const pickedEl = this.currentElement;
    if (pickedEl) {
      const selector = FormAutomationEngine.generateCssSelector(pickedEl);
      const coords = { ...this.lastCoords };
      navigator.clipboard?.writeText(selector).catch(() => {});
      this.cleanup();
      if (this.resolvePromise) this.resolvePromise(selector);
      if (this.resolveWithElementPromise) this.resolveWithElementPromise({ selector, element: pickedEl, coords });
    } else {
      this.cleanup();
      if (this.resolvePromise) this.resolvePromise(null);
      if (this.resolveWithElementPromise) this.resolveWithElementPromise(null);
    }
  }

  private handleClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    this.finalizeSelection();
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.cleanup();
      if (this.resolvePromise) this.resolvePromise(null);
      if (this.resolveWithElementPromise) this.resolveWithElementPromise(null);
      return;
    }

    if (
      this.currentElement &&
      (e.key === 'Control' || e.key === ' ' || e.code === 'Space' || e.key === 'Enter' || e.key === 'F2')
    ) {
      e.preventDefault();
      e.stopPropagation();
      this.finalizeSelection();
    }
  };

  private cleanup() {
    this.lastSelector = '';
    this.currentElement = null;
    document.removeEventListener('mousemove', this.handleMouseMove, true);
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);

    document.getElementById('autobrow-picker-overlay')?.remove();
    document.getElementById('autobrow-picker-tooltip')?.remove();
    document.getElementById('autobrow-picker-banner')?.remove();
  }
}
