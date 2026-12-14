import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { HiptPropertyRunner } from '../utils/automation-modules/hipt-property-runner';

export default defineUnlistedScript(() => {
  const w = window as any;

  if (!w.__autobrowHiptBridge) {
    w.__autobrowHiptBridge = {
      mount: (manualLaunch = false) => HiptPropertyRunner.mount(manualLaunch),
      toggle: () => HiptPropertyRunner.toggleVisibility(),
      handleRouteChange: (url: string) => HiptPropertyRunner.handleRouteChange(url),
    };
  }

  const pendingAction: string | undefined = w.__autobrowPendingHiptAction;
  delete w.__autobrowPendingHiptAction;

  if (pendingAction === 'toggle') {
    HiptPropertyRunner.toggleVisibility();
  } else if (pendingAction === 'mount_manual') {
    HiptPropertyRunner.mount(true);
  } else if (pendingAction === 'mount') {
    HiptPropertyRunner.mount(false);
  } else if (pendingAction !== 'none') {
    if (typeof document !== 'undefined' && document.getElementById('autobrow-hipt-hud-root')) {
      HiptPropertyRunner.toggleVisibility();
    } else {
      HiptPropertyRunner.mount(true);
    }
  }
});
