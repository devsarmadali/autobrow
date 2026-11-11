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
   * Generates a robust CSS selector for an element.
   */
  static generateCssSelector(el: Element): string {
    if (el.id) return `#${el.id}`;
    if (el.getAttribute('name')) return `${el.tagName.toLowerCase()}[name="${el.getAttribute('name')}"]`;
    if (el.getAttribute('data-testid')) return `[data-testid="${el.getAttribute('data-testid')}"]`;

    // Fallback to path
    const path: string[] = [];
    let cur: Element | null = el;
    while (cur && cur.nodeType === Node.ELEMENT_NODE && cur !== document.body) {
      let tag = cur.tagName.toLowerCase();
      if (cur.className && typeof cur.className === 'string') {
        const classes = cur.className.trim().split(/\s+/).slice(0, 2).join('.');
        if (classes) tag += `.${classes}`;
      }
      path.unshift(tag);
      cur = cur.parentElement;
      if (path.length >= 3) break;
    }
    return path.join(' > ');
  }
}
