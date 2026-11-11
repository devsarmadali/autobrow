import { UserScript } from '../types/script';

/**
 * Creates the GM_* and GM.* bridge compatible with Tampermonkey and Violentmonkey userscripts.
 */
export function createGMBridge(
  script: UserScript,
  sendMessage: (msg: any) => Promise<any>
) {
  const GM_info = {
    script: {
      name: script.name,
      namespace: script.namespace || '',
      version: script.version || '1.0.0',
      description: script.description || '',
      author: script.author || '',
      matches: script.matches,
      includes: script.includes,
      excludes: script.excludes,
      runAt: script.runAt,
    },
    scriptHandler: 'Autobrow',
    version: '1.0.0',
    scriptWillUpdate: false,
  };

  const GM = {
    info: GM_info,

    async getValue(name: string, defaultValue?: any): Promise<any> {
      const res = await sendMessage({
        type: 'GET_STORAGE_VALUE',
        scriptId: script.id,
        key: name,
      });
      return res?.value !== undefined ? res.value : defaultValue;
    },

    async setValue(name: string, value: any): Promise<void> {
      await sendMessage({
        type: 'SET_STORAGE_VALUE',
        scriptId: script.id,
        key: name,
        value,
      });
    },

    async deleteValue(name: string): Promise<void> {
      await sendMessage({
        type: 'DELETE_STORAGE_VALUE',
        scriptId: script.id,
        key: name,
      });
    },

    async listValues(): Promise<string[]> {
      const res = await sendMessage({
        type: 'LIST_STORAGE_VALUES',
        scriptId: script.id,
      });
      return res?.keys || [];
    },

    async openInTab(url: string, options: { active?: boolean } = {}): Promise<void> {
      await sendMessage({
        type: 'OPEN_TAB',
        url,
        active: options.active !== false,
      });
    },

    async notification(text: string, title?: string, icon?: string): Promise<void> {
      await sendMessage({
        type: 'SHOW_NOTIFICATION',
        text,
        title: title || script.name,
        icon,
      });
    },

    async setClipboard(data: string): Promise<void> {
      try {
        await navigator.clipboard.writeText(data);
      } catch (err) {
        console.error('[Autobrow] Failed to copy to clipboard', err);
      }
    },

    async xmlHttpRequest(details: any): Promise<any> {
      return new Promise((resolve, reject) => {
        sendMessage({
          type: 'EXECUTE_GM_XHR',
          details: {
            scriptId: script.id,
            method: details.method || 'GET',
            url: details.url,
            headers: details.headers || {},
            data: details.data,
            timeout: details.timeout,
          },
        })
          .then((response) => {
            if (response.error) {
              if (details.onerror) details.onerror(response.error);
              reject(response.error);
            } else {
              if (details.onload) details.onload(response);
              resolve(response);
            }
          })
          .catch((err) => {
            if (details.onerror) details.onerror(err);
            reject(err);
          });
      });
    },
  };

  // Synchronous-looking GM_* wrappers
  const GM_setValue = (name: string, value: any) => GM.setValue(name, value);
  const GM_getValue = (name: string, defaultValue?: any) => GM.getValue(name, defaultValue);
  const GM_deleteValue = (name: string) => GM.deleteValue(name);
  const GM_listValues = () => GM.listValues();
  const GM_openInTab = (url: string, options?: any) => GM.openInTab(url, options);
  const GM_notification = (text: string, title?: string, image?: string) => GM.notification(text, title, image);
  const GM_setClipboard = (data: string) => GM.setClipboard(data);
  const GM_xmlhttpRequest = (details: any) => GM.xmlHttpRequest(details);

  const GM_addStyle = (css: string): HTMLStyleElement => {
    const style = document.createElement('style');
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
    return style;
  };

  const GM_log = (message: any, ...args: any[]) => {
    console.log(`[${script.name}]`, message, ...args);
    sendMessage({
      type: 'LOG_MESSAGE',
      log: {
        scriptId: script.id,
        scriptName: script.name,
        level: 'info',
        message: typeof message === 'string' ? message : JSON.stringify(message),
        timestamp: Date.now(),
        url: window.location.href,
      },
    }).catch(() => {});
  };

  const GM_download = (optionsOrUrl: any, name?: string) => {
    let url = '';
    let filename = '';
    if (typeof optionsOrUrl === 'string') {
      url = optionsOrUrl;
      filename = name || '';
    } else if (optionsOrUrl && typeof optionsOrUrl === 'object') {
      url = optionsOrUrl.url;
      filename = optionsOrUrl.name || '';
    }
    return sendMessage({
      type: 'DOWNLOAD_FILE',
      url,
      filename,
    });
  };

  return {
    GM,
    GM_info,
    GM_setValue,
    GM_getValue,
    GM_deleteValue,
    GM_listValues,
    GM_addStyle,
    GM_xmlhttpRequest,
    GM_notification,
    GM_setClipboard,
    GM_openInTab,
    GM_download,
    GM_log,
  };
}
