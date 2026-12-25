/**
 * Shadow-DOM Isolated Automation Heads-Up Display (HUD) for Autobrow.
 * Renders an interactive, floating in-page widget with progress bars, live status logs,
 * and pause/stop controls completely isolated from the host page's CSS and JavaScript.
 */

import { DraggableController, makeElementDraggable } from '../ui-draggable';

export interface HUDInitOptions {
  title?: string;
  totalSteps?: number;
  initialMessage?: string;
  onPauseToggle?: (isPaused: boolean) => void;
  onStop?: () => void;
}

export class AutomationHUDEngine {
  private static hostElement: HTMLDivElement | null = null;
  private static shadowRoot: ShadowRoot | null = null;
  private static isPaused = false;
  private static isMinimized = false;
  private static totalSteps = 100;
  private static currentStep = 0;
  private static options: HUDInitOptions = {};
  private static dragController: DraggableController | null = null;

  /**
   * Initializes and renders the floating HUD on the page.
   */
  static init(options: HUDInitOptions = {}): boolean {
    if (typeof document === 'undefined') return false;

    // Remove existing HUD if present
    this.destroy();

    this.options = options;
    this.totalSteps = options.totalSteps || 100;
    this.currentStep = 0;
    this.isPaused = false;
    this.isMinimized = false;

    this.hostElement = document.createElement('div');
    this.hostElement.id = 'autobrow-automation-hud-host';
    this.hostElement.style.cssText = `
      position: fixed;
      bottom: 24px;
      left: 24px;
      z-index: 2147483646;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      user-select: none;
    `;

    try {
      this.shadowRoot = this.hostElement.attachShadow({ mode: 'open' });
      this.render();
      document.body.appendChild(this.hostElement);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Updates progress counter and status message.
   */
  static setProgress(current: number, message?: string): void {
    this.currentStep = current;
    if (!this.shadowRoot) return;

    const progressFill = this.shadowRoot.getElementById('hud-progress-fill');
    const counterEl = this.shadowRoot.getElementById('hud-counter');
    const statusEl = this.shadowRoot.getElementById('hud-status');

    const pct = Math.min(100, Math.round((current / (this.totalSteps || 1)) * 100));

    if (progressFill) progressFill.style.width = `${pct}%`;
    if (counterEl) counterEl.textContent = `${current} / ${this.totalSteps}`;
    if (statusEl && message) statusEl.textContent = message;
  }

  /**
   * Appends or updates status text in the live ticker.
   */
  static log(message: string): void {
    if (!this.shadowRoot) return;
    const statusEl = this.shadowRoot.getElementById('hud-status');
    if (statusEl) statusEl.textContent = message;
  }

  /**
   * Closes and removes the HUD from the DOM.
   */
  static destroy(): void {
    this.dragController?.destroy();
    this.dragController = null;
    if (this.hostElement) {
      try {
        this.hostElement.remove();
      } catch {}
      this.hostElement = null;
      this.shadowRoot = null;
    }
  }

  private static render(): void {
    if (!this.shadowRoot) return;

    const title = this.options.title || 'Autobrow Automation';
    const initialMsg = this.options.initialMessage || 'Executing script...';

    const styleText = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      .hud-container {
        width: 320px;
        background: rgba(15, 23, 42, 0.94);
        backdrop-filter: blur(12px);
        border: 1px solid rgba(99, 102, 241, 0.4);
        border-radius: 12px;
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.4);
        color: #f8fafc;
        padding: 12px;
        transition: all 0.2s ease;
      }
      .hud-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
        cursor: grab;
      }
      .hud-title-group {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .hud-pulse {
        width: 8px;
        height: 8px;
        background: #10b981;
        border-radius: 50%;
        box-shadow: 0 0 10px #10b981;
      }
      .hud-title {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: -0.01em;
      }
      .hud-btn-group {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .hud-btn {
        background: #1e293b;
        color: #94a3b8;
        border: 1px solid #334155;
        border-radius: 6px;
        padding: 3px 6px;
        font-size: 11px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .hud-btn:hover {
        background: #334155;
        color: #fff;
      }
      .hud-progress-track {
        height: 5px;
        background: #1e293b;
        border-radius: 999px;
        overflow: hidden;
        margin-bottom: 8px;
      }
      .hud-progress-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, #6366f1, #a855f7);
        transition: width 0.25s ease;
      }
      .hud-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11px;
        color: #94a3b8;
      }
      .hud-status {
        max-width: 220px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-family: monospace;
      }
      .hud-counter {
        font-family: monospace;
        font-weight: 600;
        color: #a5b4fc;
      }
    `;

    const mkEl = (tag: string, className?: string, id?: string, text?: string): HTMLElement => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (id) node.id = id;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    if (typeof (this.shadowRoot as any).appendChild === 'function') {
      if (typeof (this.shadowRoot as any).replaceChildren === 'function') {
        (this.shadowRoot as any).replaceChildren();
      }
      const styleEl = document.createElement('style');
      styleEl.textContent = styleText;

      const container = mkEl('div', 'hud-container', 'hud-container');
      const header = mkEl('div', 'hud-header');
      header.title = 'Drag to move · Double-click to reset position';
      const titleGroup = mkEl('div', 'hud-title-group');
      titleGroup.appendChild(mkEl('span', undefined, undefined, '⋮⋮'));
      titleGroup.appendChild(mkEl('span', 'hud-pulse', 'hud-pulse'));
      titleGroup.appendChild(mkEl('span', 'hud-title', 'hud-title', title));

      const btnGroup = mkEl('div', 'hud-btn-group');
      btnGroup.appendChild(mkEl('button', 'hud-btn', 'hud-pause-btn', 'Pause'));
      btnGroup.appendChild(mkEl('button', 'hud-btn', 'hud-close-btn', '×'));

      header.appendChild(titleGroup);
      header.appendChild(btnGroup);

      const track = mkEl('div', 'hud-progress-track');
      track.appendChild(mkEl('div', 'hud-progress-fill', 'hud-progress-fill'));

      const footer = mkEl('div', 'hud-footer');
      footer.appendChild(mkEl('span', 'hud-status', 'hud-status', initialMsg));
      footer.appendChild(mkEl('span', 'hud-counter', 'hud-counter', `0 / ${this.totalSteps}`));

      container.appendChild(header);
      container.appendChild(track);
      container.appendChild(footer);

      this.shadowRoot.appendChild(styleEl);
      this.shadowRoot.appendChild(container);
      if (this.hostElement) {
        this.dragController = makeElementDraggable({
          target: this.hostElement,
          handle: header,
          storageKey: 'autobrow_pos_automation_hud',
        });
      }
    } else {
      // Static template fallback for test mocks lacking ShadowRoot.appendChild (zero dynamic variables in innerHTML)
      this.shadowRoot.innerHTML = `
        <div class="hud-container" id="hud-container">
          <div class="hud-header">
            <div class="hud-title-group">
              <span class="hud-pulse" id="hud-pulse"></span>
              <span class="hud-title" id="hud-title">Autobrow Automation</span>
            </div>
            <div class="hud-btn-group">
              <button class="hud-btn" id="hud-pause-btn">Pause</button>
              <button class="hud-btn" id="hud-close-btn">×</button>
            </div>
          </div>
          <div class="hud-progress-track">
            <div class="hud-progress-fill" id="hud-progress-fill"></div>
          </div>
          <div class="hud-footer">
            <span class="hud-status" id="hud-status">Executing script...</span>
            <span class="hud-counter" id="hud-counter">0 / 100</span>
          </div>
        </div>
      `;
      const titleEl = this.shadowRoot.querySelector('.hud-title') || this.shadowRoot.getElementById('hud-title');
      if (titleEl) titleEl.textContent = title;
      const statusEl = this.shadowRoot.getElementById('hud-status');
      if (statusEl) statusEl.textContent = initialMsg;
      const counterEl = this.shadowRoot.getElementById('hud-counter');
      if (counterEl) counterEl.textContent = `0 / ${this.totalSteps}`;
    }

    // Bind controls
    const pauseBtn = this.shadowRoot.getElementById('hud-pause-btn');
    const closeBtn = this.shadowRoot.getElementById('hud-close-btn');

    pauseBtn?.addEventListener('click', () => {
      this.isPaused = !this.isPaused;
      if (pauseBtn) pauseBtn.textContent = this.isPaused ? 'Resume' : 'Pause';
      const pulse = this.shadowRoot?.getElementById('hud-pulse');
      if (pulse) pulse.style.background = this.isPaused ? '#f59e0b' : '#10b981';
      this.options.onPauseToggle?.(this.isPaused);
    });

    closeBtn?.addEventListener('click', () => {
      this.options.onStop?.();
      this.destroy();
    });
  }
}
