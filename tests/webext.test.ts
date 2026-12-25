import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  executeTabScript,
  sendRuntimeMessage,
  setActionBadgeBackgroundColor,
  setActionBadgeText,
  setActionBadgeTextColor,
} from '../src/utils/webext';

describe('Cross-Browser WebExtension Helper (Chrome MV3 & Firefox MV2)', () => {
  const originalBrowser = (globalThis as any).browser;
  const originalChrome = (globalThis as any).chrome;

  afterEach(() => {
    (globalThis as any).browser = originalBrowser;
    (globalThis as any).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('uses browser.browserAction and browser.tabs.executeScript when running under Firefox MV2', async () => {
    const setBadgeText = vi.fn().mockResolvedValue(undefined);
    const setBadgeBackgroundColor = vi.fn().mockResolvedValue(undefined);
    const setBadgeTextColor = vi.fn().mockResolvedValue(undefined);
    const tabsExecuteScript = vi.fn().mockResolvedValue([{ success: true, url: 'https://chatgpt.com/' }]);
    const runtimeSendMessage = vi.fn().mockResolvedValue({ pong: true });

    (globalThis as any).browser = {
      runtime: { sendMessage: runtimeSendMessage },
      browserAction: { setBadgeText, setBadgeBackgroundColor, setBadgeTextColor },
      tabs: { executeScript: tabsExecuteScript },
    };
    (globalThis as any).chrome = undefined;

    await setActionBadgeBackgroundColor('#4f46e5', 42);
    await setActionBadgeTextColor('#ffffff', 42);
    await setActionBadgeText({ text: '3', tabId: 42 });
    const ping = await sendRuntimeMessage({ type: 'PING' });
    const scriptRes = await executeTabScript(42, { files: ['excel-hud.js'] });

    expect(setBadgeBackgroundColor).toHaveBeenCalledWith({ color: '#4f46e5', tabId: 42 });
    expect(setBadgeTextColor).toHaveBeenCalledWith({ color: '#ffffff', tabId: 42 });
    expect(setBadgeText).toHaveBeenCalledWith({ text: '3', tabId: 42 });
    expect(ping).toEqual({ pong: true });
    expect(tabsExecuteScript).toHaveBeenCalledWith(42, { file: '/excel-hud.js' });
    expect(scriptRes).toEqual([{ result: { success: true, url: 'https://chatgpt.com/' } }]);
  });

  it('uses chrome.action and chrome.scripting.executeScript when running under Chrome MV3', async () => {
    const setBadgeText = vi.fn().mockResolvedValue(undefined);
    const scriptingExec = vi.fn().mockResolvedValue([{ result: { success: true } }]);

    (globalThis as any).browser = undefined;
    (globalThis as any).chrome = {
      runtime: { sendMessage: vi.fn().mockRejectedValue(new Error('No listener')) },
      action: { setBadgeText },
      scripting: { executeScript: scriptingExec },
    };

    await setActionBadgeText({ text: '5', tabId: 7 });
    const msgRes = await sendRuntimeMessage({ type: 'MISSING' });
    const execRes = await executeTabScript(7, { files: ['excel-hud.js'] });

    expect(setBadgeText).toHaveBeenCalledWith({ text: '5', tabId: 7 });
    expect(msgRes).toBeUndefined();
    expect(scriptingExec).toHaveBeenCalledWith({ target: { tabId: 7 }, files: ['excel-hud.js'] });
    expect(execRes).toEqual([{ result: { success: true } }]);
  });
});
