import { describe, it, expect } from 'vitest';
import { FormAutomationEngine } from '../src/utils/automation-modules/form-engine';
import { DEFAULT_CV_PROFILE } from '../src/utils/storage';

describe('Form Automation Engine', () => {
  it('builds a comprehensive normalized field dictionary from CV Profile', () => {
    const dict = FormAutomationEngine.buildFieldDictionary(DEFAULT_CV_PROFILE);

    expect(dict['firstname']?.value).toBe('Alex');
    expect(dict['lastname']?.value).toBe('Morgan');
    expect(dict['email']?.value).toBe('alex.morgan.dev@example.com');
    expect(dict['phone']?.value).toBe('+1 (555) 234-5678');
    expect(dict['city']?.value).toBe('San Francisco');
    expect(dict['linkedin']?.value).toContain('linkedin.com');

    // Custom fields
    expect(dict['yearsofexperience']?.value).toBe('7');
    expect(dict['desiredsalary']?.value).toBe('140,000');
  });

  it('safely cleans invalid Tailwind / pseudo CSS selectors', () => {
    const invalidSelector =
      'div.ComposerLayoutInput-KwIAr_.LegacyExpandableInput-pJdOJ_ > div.text-size-chat.*:text-size-chat > div.ProseMirror.ProseMirror-focused';
    const cleaned = FormAutomationEngine.cleanCssSelector(invalidSelector);

    expect(cleaned).not.toContain('*:text-size-chat');
    expect(cleaned).toContain('.ProseMirror');
  });

  it('generates resilient selectors for ProseMirror and rich contenteditable elements', () => {
    const mockProseMirrorDiv: any = {
      nodeType: 1,
      tagName: 'DIV',
      classList: {
        contains: (cls: string) => cls === 'ProseMirror' || cls === 'ProseMirror-focused',
      },
      getAttribute: (attr: string) => (attr === 'contenteditable' ? 'true' : null),
      isContentEditable: true,
      closest: (sel: string) => null,
    };

    const selector = FormAutomationEngine.generateCssSelector(mockProseMirrorDiv);
    expect(selector).toContain('.ProseMirror');
  });
});
