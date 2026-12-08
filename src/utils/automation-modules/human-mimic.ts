import { FormAutomationEngine } from './form-engine';
import { clearElement } from '../dom-safe';

export interface HumanTypeOptions {
  minDelayMs?: number;
  maxDelayMs?: number;
  clearFirst?: boolean;
}

export interface HumanClickOptions {
  pauseBeforeClickMs?: number;
  scrollPadding?: number;
}

/**
 * Simulates natural human interaction cadences and sub-pixel event dispatching
 * to bypass bot-detection heuristics on modern web applications.
 */
export class HumanMimicEngine {
  /**
   * Generates a random integer between min and max (inclusive).
   */
  static randomBetween(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  /**
   * Types text into an element character by character with realistic variance in typing speed.
   * Supports standard HTMLInputElement, HTMLTextAreaElement, and contenteditable / ProseMirror elements.
   */
  static async type(
    target: string | Element,
    text: string,
    options: HumanTypeOptions = {}
  ): Promise<boolean> {
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el || !(el instanceof HTMLElement)) {
      return false;
    }

    const isInput = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const isContentEditable = el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.classList.contains('ProseMirror');

    if (!isInput && !isContentEditable) {
      return false;
    }

    const minDelay = options.minDelayMs || 35;
    const maxDelay = options.maxDelayMs || 95;

    el.focus();
    el.dispatchEvent(new Event('focus', { bubbles: true }));

    if (isInput) {
      const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
      if (options.clearFirst !== false) {
        FormAutomationEngine.setInputValue(inputEl, '');
      }

      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const keyCode = char.charCodeAt(0);

        const keyEventInit: KeyboardEventInit = {
          key: char,
          code: `Key${char.toUpperCase()}`,
          charCode: keyCode,
          keyCode: keyCode,
          bubbles: true,
          cancelable: true,
        };

        inputEl.dispatchEvent(new KeyboardEvent('keydown', keyEventInit));
        inputEl.dispatchEvent(new KeyboardEvent('keypress', keyEventInit));

        FormAutomationEngine.setInputValue(inputEl, inputEl.value + char);

        inputEl.dispatchEvent(new KeyboardEvent('keyup', keyEventInit));

        let delay = this.randomBetween(minDelay, maxDelay);
        if (char === ' ' || char === '.' || char === ',') {
          delay += this.randomBetween(60, 140);
        }

        await new Promise((r) => setTimeout(r, delay));
      }

      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
    } else {
      // ContentEditable / ProseMirror handling
      if (options.clearFirst !== false) {
        if (typeof window !== 'undefined' && window.getSelection) {
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(el);
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
        if (typeof document !== 'undefined' && document.execCommand) {
          document.execCommand('delete', false);
        } else {
          clearElement(el);
        }
      }

      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const keyCode = char.charCodeAt(0);

        const keyEventInit: KeyboardEventInit = {
          key: char,
          code: `Key${char.toUpperCase()}`,
          charCode: keyCode,
          keyCode: keyCode,
          bubbles: true,
          cancelable: true,
        };

        el.dispatchEvent(new KeyboardEvent('keydown', keyEventInit));
        el.dispatchEvent(new KeyboardEvent('keypress', keyEventInit));

        if (typeof document !== 'undefined' && document.execCommand) {
          document.execCommand('insertText', false, char);
        } else {
          el.innerText = (el.innerText || '') + char;
        }

        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: char }));
        el.dispatchEvent(new KeyboardEvent('keyup', keyEventInit));

        let delay = this.randomBetween(minDelay, maxDelay);
        if (char === ' ' || char === '.' || char === ',') {
          delay += this.randomBetween(60, 140);
        }

        await new Promise((r) => setTimeout(r, delay));
      }

      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    }

    return true;
  }

  /**
   * Clicks an element with randomized coordinate offsets within the target's bounding box
   * and dispatches realistic pointer/mouse event cascades.
   */
  static async click(
    target: string | Element,
    options: HumanClickOptions = {}
  ): Promise<boolean> {
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el || !(el instanceof HTMLElement)) return false;

    // Smooth scroll into view
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await new Promise((r) => setTimeout(r, 200));

    const rect = el.getBoundingClientRect();
    // Slightly jitter coordinates inside the element (avoid dead-center bot signature)
    const jitterX = this.randomBetween(Math.floor(rect.width * 0.25), Math.floor(rect.width * 0.75));
    const jitterY = this.randomBetween(Math.floor(rect.height * 0.25), Math.floor(rect.height * 0.75));

    const clientX = rect.left + jitterX;
    const clientY = rect.top + jitterY;

    const eventOpts: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY,
    };

    // Realistic human pause before pressing down
    const pauseMs = options.pauseBeforeClickMs || this.randomBetween(80, 200);
    await new Promise((r) => setTimeout(r, pauseMs));

    el.dispatchEvent(new PointerEvent('pointerover', eventOpts));
    el.dispatchEvent(new MouseEvent('mouseover', eventOpts));
    el.dispatchEvent(new PointerEvent('pointerdown', eventOpts));
    el.dispatchEvent(new MouseEvent('mousedown', eventOpts));

    if (el instanceof HTMLElement && typeof el.focus === 'function') {
      el.focus();
    }

    // Release after small realistic holding interval
    await new Promise((r) => setTimeout(r, this.randomBetween(40, 90)));

    el.dispatchEvent(new PointerEvent('pointerup', eventOpts));
    el.dispatchEvent(new MouseEvent('mouseup', eventOpts));
    el.dispatchEvent(new MouseEvent('click', eventOpts));

    return true;
  }
}
