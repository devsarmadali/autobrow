import { CVProfile } from '../../types/script';

export interface FormMatchReport {
  filledCount: number;
  totalInputsFound: number;
  matchedFields: Array<{
    name: string;
    selector: string;
    value: string;
    confidence: number;
    elementType: string;
  }>;
  skippedFields: Array<{
    name: string;
    selector: string;
    reason: string;
  }>;
}

/**
 * Advanced form analysis and autofill engine.
 * Supports native HTML inputs, selects, textareas, and modern React/Vue form components.
 */
export class FormAutomationEngine {
  /**
   * Safely sets value on input/textarea/select triggering React, Vue, Angular event listeners.
   */
  static setInputValue(
    element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
    value: string
  ): void {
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
   * Selects an option in a `<select>` dropdown by value, text label, or fuzzy match.
   */
  static selectOption(select: HTMLSelectElement, targetTextOrVal: string): boolean {
    const options = Array.from(select.options);
    const lower = targetTextOrVal.toLowerCase().trim();

    // 1. Exact value match
    let found = options.find((o) => o.value.toLowerCase().trim() === lower);
    // 2. Exact text match
    if (!found) {
      found = options.find((o) => o.text.toLowerCase().trim() === lower);
    }
    // 3. Partial text match
    if (!found) {
      found = options.find(
        (o) => o.text.toLowerCase().includes(lower) || lower.includes(o.text.toLowerCase())
      );
    }

    if (found) {
      select.value = found.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      select.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    return false;
  }

  /**
   * Builds an expansive dictionary from a CV Profile for matching form fields.
   */
  static buildFieldDictionary(profile: CVProfile): Record<string, { value: string; weight: number }> {
    const p = profile.personal;
    const dict: Record<string, { value: string; weight: number }> = {};

    function add(keys: string[], value: string, weight = 1) {
      if (!value) return;
      for (const k of keys) {
        dict[k.toLowerCase().replace(/[\s-_]+/g, '')] = { value, weight };
      }
    }

    // Names
    add(['firstname', 'fname', 'first_name', 'givenname', 'forename'], p.firstName, 1.0);
    add(['lastname', 'lname', 'last_name', 'surname', 'familyname'], p.lastName, 1.0);
    add(['fullname', 'name', 'full_name', 'applicantname', 'yourname'], p.fullName, 0.9);

    // Contact
    add(['email', 'emailaddress', 'email_address', 'e_mail', 'useremail'], p.email, 1.0);
    add(['phone', 'phonenumber', 'phone_number', 'telephone', 'mobile', 'cell', 'tel'], p.phone, 1.0);

    // Location
    add(['address', 'street', 'streetaddress', 'addressline1', 'address1'], p.address, 0.9);
    add(['city', 'town', 'municipality'], p.city, 0.9);
    add(['state', 'province', 'region'], p.state, 0.9);
    add(['zip', 'zipcode', 'postal', 'postalcode', 'postcode'], p.postalCode, 1.0);
    add(['country', 'nation'], p.country, 0.9);

    // Links & Social
    add(['linkedin', 'linkedinurl', 'linkedinprofile'], p.linkedin, 1.0);
    add(['github', 'githuburl', 'githubprofile'], p.github, 1.0);
    add(['portfolio', 'website', 'personalwebsite', 'site', 'url'], p.portfolio, 0.9);

    // Narrative
    add(['summary', 'about', 'bio', 'coverletter', 'statement', 'notes'], p.summary, 0.8);

    // Custom form fields
    if (profile.customFields) {
      for (const [k, v] of Object.entries(profile.customFields)) {
        add([k], v, 0.95);
      }
    }

    return dict;
  }

  /**
   * Scans document for inputs and executes high-confidence autofilling.
   */
  static autofill(profile: CVProfile, root: Document | Element = document): FormMatchReport {
    const dictionary = this.buildFieldDictionary(profile);
    const report: FormMatchReport = {
      filledCount: 0,
      totalInputsFound: 0,
      matchedFields: [],
      skippedFields: [],
    };

    const selector = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([disabled]), textarea:not([disabled]), select:not([disabled])';
    const elements = Array.from(root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector));
    report.totalInputsFound = elements.length;

    for (const el of elements) {
      // If already populated, skip
      if (el.value && el.value.trim().length > 0) {
        report.skippedFields.push({
          name: el.name || el.id || 'unnamed',
          selector: this.generateCssSelector(el),
          reason: 'Already contains value',
        });
        continue;
      }

      // Collect descriptor tokens
      const id = (el.id || '').toLowerCase();
      const name = (el.name || '').toLowerCase();
      const placeholder = (el.getAttribute('placeholder') || '').toLowerCase();
      const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
      const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase();

      // Find associated label text
      let labelText = '';
      if (el.labels && el.labels.length > 0) {
        labelText = el.labels[0].innerText.toLowerCase();
      } else if (el.id) {
        const lbl = root.querySelector(`label[for="${el.id}"]`);
        if (lbl) labelText = (lbl as HTMLElement).innerText.toLowerCase();
      }

      const tokens = [name, id, placeholder, ariaLabel, autocomplete, labelText].filter(Boolean);

      // Score matching dictionary entries
      let bestMatch: { value: string; confidence: number; key: string } | null = null;

      for (const [key, entry] of Object.entries(dictionary)) {
        for (const token of tokens) {
          const cleanToken = token.replace(/[\s-_]+/g, '');
          let confidence = 0;

          if (cleanToken === key) {
            confidence = 1.0 * entry.weight;
          } else if (cleanToken.includes(key)) {
            confidence = 0.85 * entry.weight;
          } else if (key.includes(cleanToken) && cleanToken.length >= 4) {
            confidence = 0.7 * entry.weight;
          }

          if (confidence > (bestMatch?.confidence || 0)) {
            bestMatch = { value: entry.value, confidence, key };
          }
        }
      }

      // If confidence exceeds threshold (>= 0.65), execute fill
      if (bestMatch && bestMatch.confidence >= 0.65) {
        const cssSelector = this.generateCssSelector(el);

        if (el instanceof HTMLSelectElement) {
          const success = this.selectOption(el, bestMatch.value);
          if (success) {
            report.filledCount++;
            report.matchedFields.push({
              name: el.name || el.id || bestMatch.key,
              selector: cssSelector,
              value: bestMatch.value,
              confidence: bestMatch.confidence,
              elementType: 'select',
            });
          }
        } else {
          this.setInputValue(el, bestMatch.value);
          report.filledCount++;
          report.matchedFields.push({
            name: el.name || el.id || bestMatch.key,
            selector: cssSelector,
            value: bestMatch.value,
            confidence: bestMatch.confidence,
            elementType: el.tagName.toLowerCase(),
          });
        }
      }
    }

    return report;
  }

  /**
   * Sanitizes any raw or malformed CSS selector, removing invalid Tailwind tokens,
   * unescaped colons, transient state classes, and falling back gracefully for ProseMirror / ChatGPT.
   */
  static cleanCssSelector(selector: string): string {
    if (!selector || typeof selector !== 'string') return '';

    // If it doesn't contain invalid characters (*, unescaped :, pseudo-classes with *), it's already a valid selector!
    const hasInvalidTokens = /\.[*:][^ >+~]+|:focused|\.ProseMirror-focused|ComposerLayoutInput/.test(selector);
    if (!hasInvalidTokens) {
      if (typeof document !== 'undefined') {
        try {
          document.querySelector(selector);
          return selector;
        } catch {}
      } else {
        return selector;
      }
    }

    // 1. Remove invalid Tailwind pseudo / variant classes like .*:anything or .\*:anything
    const cleaned = selector
      .replace(/\.[*:][^ >+~]+/g, '')
      .replace(/:focused/g, '')
      .replace(/\.ProseMirror-focused/g, '.ProseMirror')
      .replace(/\s*>\s*>\s*/g, ' > ')
      .replace(/>\s*$/, '')
      .trim();

    // 2. Test if cleaned selector is now valid
    if (cleaned && !/\.[*:]/.test(cleaned)) {
      if (typeof document !== 'undefined') {
        try {
          document.querySelector(cleaned);
          return cleaned;
        } catch {}
      } else {
        return cleaned;
      }
    }

    // 3. Fallback for ChatGPT & ProseMirror inputs
    if (selector.includes('ProseMirror') || selector.includes('ComposerLayout') || selector.includes('pending-conversation')) {
      return '#pending-conversation-input, #prompt-textarea, [contenteditable="true"], .ProseMirror';
    }

    // 4. Volatile popover triggers (e.g. Radix thinking / model selectors)
    if (selector.includes('radix-') || selector.includes(':r_') || selector.includes(':r:')) {
      if (selector.toLowerCase().includes('composer') || selector.toLowerCase().includes('primary')) {
        return 'button[aria-label="Send"], [data-composer-trailing-controls] button';
      }
    }

    // 5. Fallback for send/submit buttons
    if (selector.toLowerCase().includes('send') || selector.toLowerCase().includes('submit')) {
      return 'button[data-testid="send-button"], button[aria-label*="Send"], button[aria-label*="send"], [data-composer-trailing-controls] button';
    }

    return cleaned || 'body';
  }

  /**
   * Generates a resilient, syntactically valid CSS selector for an element.
   * Handles rich text editors (ProseMirror, ChatGPT), forms, and filters out
   * invalid Tailwind utility classes and volatile hashes.
   */
  static generateCssSelector(el: Element): string {
    if (!el || el.nodeType !== (typeof Node !== 'undefined' ? Node.ELEMENT_NODE : 1)) return '';

    // 1. Rich-text ProseMirror / ChatGPT ContentEditable prompt area
    const isProseMirror =
      el.classList?.contains('ProseMirror') ||
      el.getAttribute('contenteditable') === 'true' ||
      (el as HTMLElement).isContentEditable ||
      el.closest?.('.ProseMirror, [contenteditable="true"]') !== null;

    if (isProseMirror) {
      const promptAncestor = el.closest?.('#prompt-textarea') || (el.id === 'prompt-textarea' ? el : null);
      if (promptAncestor) {
        return '#prompt-textarea';
      }
      const pendingInput = el.closest?.('#pending-conversation-input') || (el.id === 'pending-conversation-input' ? el : null);
      if (pendingInput) {
        return '#pending-conversation-input';
      }
      return '#pending-conversation-input, #prompt-textarea, [contenteditable="true"], .ProseMirror';
    }

    if (el.id === 'pending-conversation-input' || el.closest('#pending-conversation-input')) {
      return '#pending-conversation-input';
    }

    // Normalization: If clicked inside a button, link, or label (e.g. svg, path, span inside button), prioritize the interactive parent
    const interactiveHost = el.closest?.('button, a, label, [role="button"]') as HTMLElement | null;
    if (interactiveHost && interactiveHost !== el) {
      const sendAria = interactiveHost.getAttribute('aria-label');
      if (sendAria && sendAria.toLowerCase().includes('send')) {
        return 'button[aria-label="Send"]';
      }
      const hostTestId = interactiveHost.getAttribute('data-testid');
      if (hostTestId && hostTestId.toLowerCase().includes('send')) {
        return `button[data-testid="${hostTestId}"]`;
      }
      if (interactiveHost.closest?.('[data-composer-trailing-controls]')) {
        return '[data-composer-trailing-controls] button';
      }
    }

    // 2. Unique, clean ID (strictly rejecting transient framework IDs like radix-, react-, headlessui-)
    const isVolatileId = (id: string) => /^(radix-|react-|:r|headlessui-|downshift-|mui-|ember|[0-9a-f-]{30,})/i.test(id);
    if (el.id && !el.id.startsWith('__') && !isVolatileId(el.id)) {
      try {
        const idSel = `#${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/[^a-zA-Z0-9_-]/g, '\\$&')}`;
        if (typeof document !== 'undefined' && document.querySelectorAll(idSel).length === 1) {
          return idSel;
        }
      } catch {}
    }

    // 3. Semantic testing attributes
    const testId = el.getAttribute('data-testid');
    if (testId) return `[data-testid="${testId}"]`;

    const name = el.getAttribute('name');
    if (name) return `${el.tagName.toLowerCase()}[name="${name}"]`;

    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return `${el.tagName.toLowerCase()}[aria-label="${ariaLabel}"]`;

    const placeholder = el.getAttribute('placeholder');
    if (placeholder) return `${el.tagName.toLowerCase()}[placeholder="${placeholder}"]`;

    // 4. Button semantics
    if (el.tagName.toLowerCase() === 'button') {
      const type = el.getAttribute('type');
      if (type === 'submit') return 'button[type="submit"]';
    }

    // 5. Hierarchy path with strictly validated, clean CSS classes
    const path: string[] = [];
    let cur: Element | null = el;
    const bodyNode = typeof document !== 'undefined' ? document.body : null;

    while (cur && cur.nodeType === (typeof Node !== 'undefined' ? Node.ELEMENT_NODE : 1) && cur !== bodyNode) {
      let segment = cur.tagName.toLowerCase();

      // Check for stable ID on ancestor (rejecting transient IDs)
      if (cur !== el && cur.id && !isVolatileId(cur.id)) {
        try {
          const idSel = `#${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(cur.id) : cur.id.replace(/[^a-zA-Z0-9_-]/g, '\\$&')}`;
          path.unshift(idSel);
          break;
        } catch {}
      }

      if (cur.classList && cur.classList.length > 0) {
        const validClasses: string[] = [];
        for (let i = 0; i < cur.classList.length; i++) {
          const cls = cur.classList[i];
          // Reject Tailwind variant classes, pseudo classes, bracket notations, and transient state classes
          if (
            !cls ||
            cls.includes(':') ||
            cls.includes('*') ||
            cls.includes('[') ||
            cls.includes(']') ||
            cls.includes('/') ||
            cls.includes('%') ||
            cls.includes('!') ||
            cls.includes('@') ||
            cls.includes('$') ||
            /-(focused|active|hover|open|selected|current)$/i.test(cls) ||
            /^(is-|has-)/i.test(cls)
          ) {
            continue;
          }

          // Must be a valid standard CSS identifier
          if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls)) {
            validClasses.push(cls);
            if (validClasses.length >= 2) break;
          }
        }

        if (validClasses.length > 0) {
          segment += '.' + validClasses.join('.');
        }
      }

      path.unshift(segment);
      cur = cur.parentElement;
      if (path.length >= 3) break;
    }

    const generated = path.join(' > ');

    // Validate that generated selector is syntactically valid in browser
    if (typeof document !== 'undefined') {
      try {
        document.querySelector(generated);
        return generated;
      } catch {
        return this.cleanCssSelector(generated) || el.tagName.toLowerCase();
      }
    }

    return generated;
  }
}
