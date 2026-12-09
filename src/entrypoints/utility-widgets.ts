import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { PageUtilityWidgets, UtilityWidgetsOptions } from '../utils/automation-modules/page-utilities';

export default defineUnlistedScript(() => {
  const w = window as any;

  if (!w.__autobrowUtilityBridge) {
    w.__autobrowUtilityBridge = {
      configure: (opts: UtilityWidgetsOptions) => PageUtilityWidgets.configure(opts),
      applyMatchedZoom: () => PageUtilityWidgets.applyMatchedZoomForCurrentUrl(),
      destroy: () => PageUtilityWidgets.destroy(),
    };
  }

  const pending: UtilityWidgetsOptions | undefined = w.__autobrowPendingUtilityConfig;
  if (pending) {
    delete w.__autobrowPendingUtilityConfig;
    PageUtilityWidgets.configure(pending).catch(() => {});
  }
});
