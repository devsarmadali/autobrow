import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  clearElement,
  renderSegments,
  appendSegments,
  setMultilineText,
} from '../src/utils/dom-safe';
import { runSafeScriptInTab } from '../src/utils/webext';

function createMiniMockNode(tagName = 'DIV') {
  const node: any = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    textContent: '',
    style: { cssText: '' },
    attributes: {} as Record<string, string>,
    children: [] as any[],
    get firstChild() {
      return node.children[0] || null;
    },
    setAttribute(k: string, v: string) {
      node.attributes[k] = v;
    },
    appendChild(child: any) {
      node.children.push(child);
      return child;
    },
    removeChild(child: any) {
      const idx = node.children.indexOf(child);
      if (idx >= 0) node.children.splice(idx, 1);
      return child;
    },
    replaceChildren(...items: any[]) {
      node.children.length = 0;
      node.children.push(...items);
    },
  };
  return node;
}

describe('Safe DOM helpers (zero innerHTML / XSS-safe rendering)', () => {
  const originalDoc = (globalThis as any).document;

  afterEach(() => {
    (globalThis as any).document = originalDoc;
  });

  it('clearElement clears children via replaceChildren, removeChild loop, or textContent fallback', () => {
    const withReplace = createMiniMockNode();
    withReplace.children.push({ id: 'a' }, { id: 'b' });
    clearElement(withReplace);
    expect(withReplace.children.length).toBe(0);

    const withoutReplace: any = {
      children: [{ id: 'x' }, { id: 'y' }],
      get firstChild() {
        return withoutReplace.children[0] || null;
      },
      removeChild(child: any) {
        const idx = withoutReplace.children.indexOf(child);
        if (idx >= 0) withoutReplace.children.splice(idx, 1);
      },
    };
    clearElement(withoutReplace);
    expect(withoutReplace.children.length).toBe(0);

    const textOnly: any = { textContent: 'stale text' };
    clearElement(textOnly);
    expect(textOnly.textContent).toBe('');
  });

  it('renderSegments & appendSegments build styled nodes and treat XSS payloads strictly as textContent', () => {
    (globalThis as any).document = {
      createElement: (tag: string) => createMiniMockNode(tag),
      createTextNode: (text: string) => ({ nodeType: 3, textContent: text }),
    };

    const statusBar = createMiniMockNode('DIV');
    const xssPayload = '<img src=x onerror=alert(1)>';

    renderSegments(statusBar, [
      { bold: true, text: '[1/10]' },
      ' Prompt: ',
      { italic: true, style: 'color:#dc2626;', text: xssPayload },
    ]);

    expect(statusBar.children.length).toBe(3);
    expect(statusBar.children[0].tagName).toBe('B');
    expect(statusBar.children[0].textContent).toBe('[1/10]');
    expect(statusBar.children[1].nodeType).toBe(3);
    expect(statusBar.children[1].textContent).toBe(' Prompt: ');
    expect(statusBar.children[2].tagName).toBe('I');
    expect(statusBar.children[2].attributes.style).toBe('color:#dc2626;');
    expect(statusBar.children[2].textContent).toBe(xssPayload);
    expect(statusBar.children[2].children.length).toBe(0);

    appendSegments(statusBar, [' ', { style: 'font-size:11px;', text: '(Cooldown 5s)' }]);
    expect(statusBar.children.length).toBe(5);
    expect(statusBar.children[4].tagName).toBe('SPAN');
    expect(statusBar.children[4].textContent).toBe('(Cooldown 5s)');
  });

  it('setMultilineText renders newlines as <br> tags cleanly', () => {
    (globalThis as any).document = {
      createElement: (tag: string) => createMiniMockNode(tag),
      createTextNode: (text: string) => ({ nodeType: 3, textContent: text }),
    };

    const el = createMiniMockNode('DIV');
    setMultilineText(el, 'Single line');
    expect(el.children.length).toBe(1);
    expect(el.children[0].textContent).toBe('Single line');

    setMultilineText(el, 'Line 1\nLine 2\nLine 3');
    expect(el.children.map((c: any) => c.tagName || '#text')).toEqual([
      '#text',
      'BR',
      '#text',
      'BR',
      '#text',
    ]);
    expect(el.children[0].textContent).toBe('Line 1');
    expect(el.children[2].textContent).toBe('Line 2');
    expect(el.children[4].textContent).toBe('Line 3');
  });
});

describe('runSafeScriptInTab (zero eval / zero new Function routing)', () => {
  const originalBrowser = (globalThis as any).browser;
  const originalChrome = (globalThis as any).chrome;

  afterEach(() => {
    (globalThis as any).browser = originalBrowser;
    (globalThis as any).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('routes built-in Excel HUD and CV Autofill scripts natively via tab messaging', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ success: true });
    (globalThis as any).browser = undefined;
    (globalThis as any).chrome = {
      tabs: { sendMessage },
    };

    const excelRes = await runSafeScriptInTab(11, { id: 'script-chatgpt-excel-batch', name: 'Excel Batch', code: '' });
    expect(excelRes).toEqual({ success: true, mode: 'excel_hud' });
    expect(sendMessage).toHaveBeenCalledWith(11, { type: 'MOUNT_EXCEL_RUNNER' });

    const cvRes = await runSafeScriptInTab(12, { id: 'script-cv-autofill', name: 'Smart CV Autofill', code: '' });
    expect(cvRes).toEqual({ success: true, mode: 'autofill' });
    expect(sendMessage).toHaveBeenCalledWith(12, { type: 'EXECUTE_AUTOFILL_NOW' });
  });

  it('uses native chrome.userScripts.execute when available and fails gracefully otherwise', async () => {
    const userScriptsExec = vi.fn().mockResolvedValue([]);
    (globalThis as any).browser = undefined;
    (globalThis as any).chrome = {
      userScripts: { execute: userScriptsExec },
      tabs: { sendMessage: vi.fn() },
    };

    const okRes = await runSafeScriptInTab(
      99,
      { id: 'custom_1', name: 'Custom Helper', code: 'console.log(1);' },
      { wrappedCode: '// header\nconsole.log(1);' }
    );
    expect(okRes).toEqual({ success: true, mode: 'chrome_userScripts' });
    expect(userScriptsExec).toHaveBeenCalledWith({
      target: { tabId: 99 },
      js: [{ code: '// header\nconsole.log(1);' }],
    });

    (globalThis as any).chrome = { tabs: { sendMessage: vi.fn() } };
    const unsupportedRes = await runSafeScriptInTab(99, { id: 'custom_1', name: 'Custom Helper', code: 'console.log(1);' });
    expect(unsupportedRes.success).toBe(false);
    expect(unsupportedRes.mode).toBe('unsupported');
  });
});
