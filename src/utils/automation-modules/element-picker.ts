import { FormAutomationEngine } from './form-engine';

/**
 * Visual element inspector allowing users to point-and-click to discover optimal CSS selectors
 * for their automation scripts.
 */
export class ElementPicker {
  private overlay: HTMLDivElement | null = null;
  private tooltip: HTMLDivElement | null = null;
  private currentElement: Element | null = null;
  private resolvePromise: ((selector: string | null) => void) | null = null;

  start(): Promise<string | null> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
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
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid #4338ca;
      padding: 6px 12px;
      border-radius: 6px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      pointer-events: none;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.5);
      display: none;
      max-width: 320px;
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
      background: #1e1b4b;
      color: #e0e7ff;
      border: 1px solid #6366f1;
      padding: 8px 16px;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      font-weight: 500;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.5);
      display: flex;
      align-items: center;
      gap: 12px;
    `;
    banner.innerHTML = `
      <span>🎯 <strong>Autobrow Selector Picker:</strong> Click any element to capture selector.</span>
      <span style="background:#312e81;padding:2px 8px;border-radius:4px;font-size:11px;">Press ESC to Cancel</span>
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
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || target.id?.startsWith('autobrow-picker-')) return;

    this.currentElement = target;
    const rect = target.getBoundingClientRect();

    if (this.overlay) {
      this.overlay.style.display = 'block';
      this.overlay.style.top = `${rect.top}px`;
      this.overlay.style.left = `${rect.left}px`;
      this.overlay.style.width = `${rect.width}px`;
      this.overlay.style.height = `${rect.height}px`;
    }

    if (this.tooltip) {
      const selector = FormAutomationEngine.generateCssSelector(target);
      this.tooltip.style.display = 'block';
      this.tooltip.innerText = selector;
      this.tooltip.style.top = `${Math.max(10, rect.top - 32)}px`;
      this.tooltip.style.left = `${Math.min(window.innerWidth - 340, Math.max(10, rect.left))}px`;
    }
  };

  private handleClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (this.currentElement) {
      const selector = FormAutomationEngine.generateCssSelector(this.currentElement);
      navigator.clipboard?.writeText(selector).catch(() => {});
      this.cleanup();
      if (this.resolvePromise) this.resolvePromise(selector);
    } else {
      this.cleanup();
      if (this.resolvePromise) this.resolvePromise(null);
    }
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.cleanup();
      if (this.resolvePromise) this.resolvePromise(null);
    }
  };

  private cleanup() {
    document.removeEventListener('mousemove', this.handleMouseMove, true);
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);

    document.getElementById('autobrow-picker-overlay')?.remove();
    document.getElementById('autobrow-picker-tooltip')?.remove();
    document.getElementById('autobrow-picker-banner')?.remove();
  }
}
