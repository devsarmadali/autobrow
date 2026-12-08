import { UserScript } from '../types/script';

/**
 * Builds the shared Tampermonkey/Violentmonkey + `autobrow.*` runtime polyfill header
 * prepended to `chrome.userScripts` registrations and Dashboard "Test in Tab" runs.
 */
export function buildUserScriptRuntimeHeader(script: Pick<UserScript, 'id' | 'name'>): string {
  const safeName = (script.name || 'UserScript').replace(/['"\\]/g, '');
  const safeId = (script.id || 'script').replace(/['"\\]/g, '');

  return `// --- Autobrow UserScript Runtime Polyfill ---
(function() {
  const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this);

  if (typeof g.GM_log === 'undefined') {
    g.GM_log = function(msg, ...args) {
      console.log('[Autobrow: ${safeName}]', msg, ...args);
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({
            type: 'LOG_MESSAGE',
            log: { scriptId: '${safeId}', scriptName: '${safeName}', level: 'info', message: String(msg), timestamp: Date.now(), url: location.href }
          }).catch(() => {});
        }
      } catch(e) {}
    };
  }

  if (typeof g.GM_notification === 'undefined') {
    g.GM_notification = function(text, title) {
      console.log('[Autobrow Notification]', title || 'Autobrow', text);
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: 'SHOW_NOTIFICATION', text: String(text), title: title || 'Autobrow' }).catch(() => {});
        }
      } catch(e) {}
    };
  }

  if (typeof g.GM_download === 'undefined') {
    g.GM_download = function(url, filename) {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: 'DOWNLOAD_FILE', url, filename }).catch(() => {});
        } else {
          const a = document.createElement('a'); a.href = url; a.download = filename || 'download'; a.click();
        }
      } catch(e) {}
    };
  }

  if (typeof g.GM_setValue === 'undefined') {
    g.GM_setValue = function(key, val) {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: 'SET_STORAGE_VALUE', scriptId: '${safeId}', key, value: val }).catch(() => {});
        }
      } catch(e) {}
    };
  }

  if (typeof g.GM_getValue === 'undefined') {
    g.GM_getValue = function(key, defaultVal) {
      return defaultVal;
    };
  }

  var safeQuery = function(target) {
    if (!target) return null;
    if (typeof target !== 'string') return target;
    try {
      return document.querySelector(target);
    } catch (e) {
      try {
        var cleaned = target.replace(/\\.[*:][^ >+~]+/g, '').replace(/:focused/g, '').replace(/\\.ProseMirror-focused/g, '.ProseMirror').trim();
        if (cleaned) {
          var el = document.querySelector(cleaned);
          if (el) return el;
        }
      } catch (e2) {}
      if (target.indexOf('ProseMirror') !== -1 || target.indexOf('ComposerLayout') !== -1) {
        return document.querySelector('#prompt-textarea, [contenteditable="true"], .ProseMirror');
      }
      if (target.toLowerCase().indexOf('send') !== -1 || target.toLowerCase().indexOf('submit') !== -1) {
        return document.querySelector('button[data-testid="send-button"], button[aria-label*="Send"], button[aria-label*="send"]');
      }
      return null;
    }
  };
  g.safeQuery = safeQuery;

  // Safe wrapper around document.querySelector & Document.prototype.querySelector
  try {
    if (typeof Document !== 'undefined' && Document.prototype && typeof Document.prototype.querySelector === 'function') {
      var origProtoQuery = Document.prototype.querySelector;
      Document.prototype.querySelector = function(sel) {
        try {
          return origProtoQuery.call(this, sel);
        } catch (err) {
          if (typeof sel === 'string') {
            return safeQuery(sel);
          }
          throw err;
        }
      };
    }
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      var origDocQuery = document.querySelector.bind(document);
      document.querySelector = function(sel) {
        try {
          return origDocQuery(sel);
        } catch (err) {
          if (typeof sel === 'string') {
            return safeQuery(sel);
          }
          throw err;
        }
      };
    }
  } catch (e) {}

  if (typeof g.autobrow === 'undefined') {
    g.autobrow = {
      sleep: function(ms) {
        return new Promise(function(resolve) { setTimeout(resolve, ms); });
      },
      safeQuery: function(target) {
        return safeQuery(target);
      },
      query: function(target) {
        return safeQuery(target);
      },
      waitFor: function(selector, timeoutMs) {
        timeoutMs = timeoutMs || 10000;
        return new Promise(function(resolve) {
          var immediate = safeQuery(selector);
          if (immediate) return resolve(immediate);
          var startTime = Date.now();
          var observer = new MutationObserver(function() {
            var el = safeQuery(selector);
            if (el) {
              observer.disconnect();
              resolve(el);
            } else if (Date.now() - startTime >= timeoutMs) {
              observer.disconnect();
              resolve(null);
            }
          });
          observer.observe(document.documentElement || document.body, { childList: true, subtree: true });
          setTimeout(function() {
            observer.disconnect();
            resolve(safeQuery(selector));
          }, timeoutMs);
        });
      },
      click: async function(target) {
        var el = safeQuery(target);
        if (!el || !(el instanceof HTMLElement)) return false;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await new Promise(function(r) { setTimeout(r, 120); });
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      },
      humanClick: async function(target) {
        var el = safeQuery(target);
        if (!el || !(el instanceof HTMLElement)) return false;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await new Promise(function(r) { setTimeout(r, 150); });
        el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        if (typeof el.focus === 'function') el.focus();
        await new Promise(function(r) { setTimeout(r, 60); });
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return true;
      },
      type: async function(target, text, options) {
        options = options || {};
        var el = safeQuery(target);
        if (!el || !(el instanceof HTMLElement)) return false;
        el.focus();
        var isInput = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
        var isContentEditable = el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.classList.contains('ProseMirror');
        if (isInput) {
          if (options.clear !== false) el.value = '';
          el.value = (options.clear === false ? el.value : '') + text;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (isContentEditable) {
          if (options.clear !== false) {
            var sel = window.getSelection();
            var range = document.createRange();
            range.selectNodeContents(el);
            sel.removeAllRanges();
            sel.addRange(range);
            document.execCommand('delete', false);
          }
          var ok = document.execCommand('insertText', false, text);
          if (!ok) {
            var p = document.createElement('p');
            p.textContent = text;
            if (typeof el.replaceChildren === 'function') {
              el.replaceChildren(p);
            } else {
              el.textContent = text;
            }
          }
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        }
        return true;
      },
      humanType: async function(target, text, options) {
        return this.type(target, text, options);
      },
      select: function(target, value) {
        var el = safeQuery(target);
        if (!el || !(el instanceof HTMLSelectElement)) return false;
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      },
      toast: function(msg) {
        console.log('[Autobrow Toast]', msg);
      }
    };
  }
})();
// --- End Autobrow UserScript Runtime Polyfill ---
`;
}
