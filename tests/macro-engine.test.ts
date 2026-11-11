import { describe, it, expect } from 'vitest';
import { MacroEngine, MacroWorkflow } from '../src/utils/automation-modules/macro-engine';

describe('Macro & Workflow Engine', () => {
  it('converts visual steps into a valid executable Userscript', () => {
    const workflow: MacroWorkflow = {
      id: 'wf_test',
      name: 'Automated Job Submit',
      description: 'Test workflow',
      targetUrl: 'https://example.com/jobs',
      runAtUrlMatch: 'https://example.com/jobs/*',
      createdAt: 1000,
      updatedAt: 2000,
      steps: [
        { id: '1', type: 'wait', selector: '.apply-form', timeoutMs: 5000 },
        { id: '2', type: 'autofillCV' },
        { id: '3', type: 'type', selector: '#phone', value: '555-1234' },
        { id: '4', type: 'click', selector: 'button[type="submit"]', delayMs: 1000 },
      ],
    };

    const code = MacroEngine.convertToUserScript(workflow);

    expect(code).toContain('// ==UserScript==');
    expect(code).toContain('// @name         Automated Job Submit');
    expect(code).toContain('// @match        https://example.com/jobs/*');
    expect(code).toContain("await autobrow.waitFor(\".apply-form\", 5000);");
    expect(code).toContain('await autobrow.smartFillCV();');
    expect(code).toContain("await autobrow.type(\"#phone\", \"555-1234\");");
    expect(code).toContain("await autobrow.click(\"button[type=\\\"submit\\\"]\");");
    expect(code).toContain('await autobrow.sleep(1000);');
    expect(code).toContain('// ==/UserScript==');
  });
});
