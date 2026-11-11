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
});
