import { CVProfile } from '../types/script';

/**
 * Dispatches realistic input events on an HTML element so React, Vue, Angular,
 * and vanilla forms recognize the new value.
 */
export function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const valueSetter = Object.getOwnPropertyDescriptor(element, 'value')?.set;
  const prototype = Object.getPrototypeOf(element);
  const prototypeValueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;

  if (prototypeValueSetter && valueSetter !== prototypeValueSetter) {
    prototypeValueSetter.call(element, value);
  } else if (valueSetter) {
    valueSetter.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.dispatchEvent(new Event('blur', { bubbles: true }));
}

/**
 * Creates the Autobrow runtime automation API injected into userscripts.
 */
export function createAutobrowHelper(
  scriptId: string,
  sendMessage: (msg: any) => Promise<any>
) {
  return {
    /**
     * Pauses execution for a specified duration in milliseconds.
     */
    sleep(ms: number): Promise<void> {
      return new Promise((resolve) => setTimeout(resolve, ms));
    },

    /**
     * Waits for an element matching the selector to appear in the DOM.
     */
    waitFor(selector: string, timeoutMs: number = 10000): Promise<Element | null> {
      return new Promise((resolve) => {
        const immediate = document.querySelector(selector);
        if (immediate) return resolve(immediate);

        const startTime = Date.now();
        const observer = new MutationObserver(() => {
          const el = document.querySelector(selector);
          if (el) {
            observer.disconnect();
            resolve(el);
          } else if (Date.now() - startTime >= timeoutMs) {
            observer.disconnect();
            resolve(null);
          }
        });

        observer.observe(document.documentElement || document.body, {
          childList: true,
          subtree: true,
        });

        // Timeout fallback
        setTimeout(() => {
          observer.disconnect();
          resolve(document.querySelector(selector));
        }, timeoutMs);
      });
    },

    /**
     * Safely clicks an element (scrolls into view and dispatches full pointer/mouse event cycle).
     */
    async click(target: string | Element): Promise<boolean> {
      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (!el || !(el instanceof HTMLElement)) return false;

      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await new Promise((r) => setTimeout(r, 150));

      const rect = el.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height / 2;

      const eventOpts: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX,
        clientY,
      };

      el.dispatchEvent(new PointerEvent('pointerdown', eventOpts));
      el.dispatchEvent(new MouseEvent('mousedown', eventOpts));
      el.dispatchEvent(new PointerEvent('pointerup', eventOpts));
      el.dispatchEvent(new MouseEvent('mouseup', eventOpts));
      el.dispatchEvent(new MouseEvent('click', eventOpts));
      return true;
    },

    /**
     * Types text into an input or textarea element with React/Vue-compatible event dispatching.
     */
    async type(target: string | Element, text: string, options: { delay?: number; clear?: boolean } = {}): Promise<boolean> {
      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (!el || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;

      el.focus();
      if (options.clear !== false) {
        setNativeValue(el, '');
      }

      if (options.delay && options.delay > 0) {
        for (const char of text) {
          setNativeValue(el, el.value + char);
          await new Promise((r) => setTimeout(r, options.delay));
        }
      } else {
        setNativeValue(el, text);
      }

      el.blur();
      return true;
    },

    /**
     * Triggers a background file download through the extension downloads API.
     */
    async download(url: string, filename?: string): Promise<{ success: boolean; downloadId?: number; error?: string }> {
      try {
        const res = await sendMessage({
          type: 'DOWNLOAD_FILE',
          url,
          filename,
        });
        return res || { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },

    /**
     * Retrieves stored CV profile from extension storage.
     */
    async getCVProfile(idOrName?: string): Promise<CVProfile | null> {
      const res = await sendMessage({
        type: 'GET_CV_PROFILE',
        idOrName,
      });
      return res?.profile || null;
    },

    /**
     * Intelligently scans form fields on the current page and autofills them
     * using the saved CV Profile data (first name, last name, email, phone, links, experience, etc.).
     */
    async smartFillCV(profileName?: string): Promise<{ filledCount: number; matchedFields: Array<{ name: string; value: string }> }> {
      const profile: CVProfile | null = await this.getCVProfile(profileName);
      if (!profile) {
        console.warn('[Autobrow] No CV profile found to autofill.');
        return { filledCount: 0, matchedFields: [] };
      }

      const p = profile.personal;
      const fieldMap: Record<string, string> = {
        // Names
        'first_name': p.firstName,
        'firstname': p.firstName,
        'fname': p.firstName,
        'last_name': p.lastName,
        'lastname': p.lastName,
        'lname': p.lastName,
        'full_name': p.fullName,
        'fullname': p.fullName,
        'name': p.fullName,

        // Contact
        'email': p.email,
        'email_address': p.email,
        'phone': p.phone,
        'tel': p.phone,
        'telephone': p.phone,
        'mobile': p.phone,
        'cell': p.phone,

        // Location
        'address': p.address,
        'street': p.address,
        'city': p.city,
        'state': p.state,
        'province': p.state,
        'zip': p.postalCode,
        'postal': p.postalCode,
        'zipcode': p.postalCode,
        'country': p.country,

        // Profiles / Links
        'linkedin': p.linkedin,
        'github': p.github,
        'portfolio': p.portfolio,
        'website': p.portfolio,

        // Narrative
        'summary': p.summary,
        'about': p.summary,
        'cover_letter': p.summary,
        'bio': p.summary,
      };

      // Add custom fields
      if (profile.customFields) {
        for (const [k, v] of Object.entries(profile.customFields)) {
          fieldMap[k.toLowerCase().replace(/[\s-_]+/g, '')] = v;
        }
      }

      const inputs = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([disabled]), textarea:not([disabled]), select:not([disabled])'
      ));

      let filledCount = 0;
      const matchedFields: Array<{ name: string; value: string }> = [];

      for (const input of inputs) {
        // Find descriptor tokens
        const id = (input.id || '').toLowerCase();
        const name = (input.name || '').toLowerCase();
        const placeholder = (input.placeholder || '').toLowerCase();
        const ariaLabel = (input.getAttribute('aria-label') || '').toLowerCase();
        const autocomplete = (input.autocomplete || '').toLowerCase();

        // Check associated label
        let labelText = '';
        if (input.labels && input.labels.length > 0) {
          labelText = input.labels[0].innerText.toLowerCase();
        } else if (input.id) {
          const l = document.querySelector(`label[for="${input.id}"]`);
          if (l) labelText = (l as HTMLElement).innerText.toLowerCase();
        }

        const tokens = [name, id, placeholder, ariaLabel, autocomplete, labelText].filter(Boolean);
        let matchedValue: string | null = null;
        let matchedKeyName = '';

        for (const [key, value] of Object.entries(fieldMap)) {
          if (!value) continue;
          // Check if any token matches or contains the key
          const isMatch = tokens.some((token) => {
            const cleanToken = token.replace(/[\s-_]+/g, '');
            return cleanToken.includes(key) || key.includes(cleanToken);
          });

          if (isMatch) {
            matchedValue = value;
            matchedKeyName = key;
            break;
          }
        }

        if (matchedValue && !input.value) {
          setNativeValue(input, matchedValue);
          filledCount++;
          matchedFields.push({ name: input.name || input.id || matchedKeyName, value: matchedValue });
        }
      }

      return { filledCount, matchedFields };
    },

    /**
     * Renders a lightweight, non-intrusive floating toast notification on the page.
     */
    toast(message: string, duration: number = 3500) {
      const id = 'autobrow-toast-container';
      let container = document.getElementById(id);
      if (!container) {
        container = document.createElement('div');
        container.id = id;
        container.style.cssText = `
          position: fixed;
          bottom: 24px;
          right: 24px;
          z-index: 2147483647;
          display: flex;
          flex-direction: column;
          gap: 8px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          pointer-events: none;
        `;
        document.body.appendChild(container);
      }

      const toast = document.createElement('div');
      toast.style.cssText = `
        background: #1e1b4b;
        color: #f8fafc;
        border: 1px solid #6366f1;
        padding: 10px 16px;
        border-radius: 8px;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4), 0 8px 10px -6px rgba(0, 0, 0, 0.3);
        font-size: 13px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 8px;
        animation: autobrow-slide-in 0.25s ease-out;
        pointer-events: auto;
      `;
      toast.innerHTML = `<span style="display:inline-block;width:8px;height:8px;background:#10b981;border-radius:50%"></span> ${message}`;

      container.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s ease';
        setTimeout(() => toast.remove(), 300);
      }, duration);
    },
  };
}
