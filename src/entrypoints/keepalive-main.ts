import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';

/**
 * Main-world visibility and focus keep-alive script injected as a static bundle
 * so Firefox MV2 and Chrome MV3 never inject inline <script> text or dynamic code strings.
 */
export default defineUnlistedScript(() => {
  try {
    const w = window as any;
    w.__autobrowKeepAliveActive = true;
    if (typeof Document !== 'undefined' && Document.prototype) {
      Object.defineProperty(Document.prototype, 'visibilityState', { get: () => 'visible', configurable: true });
      Object.defineProperty(Document.prototype, 'hidden', { get: () => false, configurable: true });
    }
    if (typeof document !== 'undefined') {
      document.hasFocus = () => true;
      Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
      Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
    }
    if (!w.__autobrowKeepAliveHooked) {
      w.__autobrowKeepAliveHooked = true;
      const swallow = (e: Event) => {
        if (w.__autobrowKeepAliveActive) e.stopImmediatePropagation();
      };
      window.addEventListener('visibilitychange', swallow, true);
      document.addEventListener('visibilitychange', swallow, true);
      window.addEventListener('blur', swallow, true);
    }
  } catch {}
});
