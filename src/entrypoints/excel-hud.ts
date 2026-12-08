import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { ExcelBatchRunner } from '../utils/automation-modules/excel-runner';

export default defineUnlistedScript(() => {
  const w = window as any;

  if (!w.__autobrowExcelBridge) {
    w.__autobrowExcelBridge = {
      mount: (manualLaunch = false) => ExcelBatchRunner.mount(manualLaunch),
      toggle: () => ExcelBatchRunner.toggleVisibility(),
      handleRouteChange: (url: string, isConfiguredTarget?: boolean) =>
        ExcelBatchRunner.handleRouteChange(url, isConfiguredTarget),
    };
  }

  const pendingAction: string | undefined = w.__autobrowPendingExcelAction;
  delete w.__autobrowPendingExcelAction;

  if (pendingAction === 'toggle') {
    ExcelBatchRunner.toggleVisibility();
  } else if (pendingAction === 'mount_manual') {
    ExcelBatchRunner.mount(true);
  } else if (pendingAction === 'mount') {
    ExcelBatchRunner.mount(false);
  } else if (pendingAction !== 'none') {
    // Direct background command fallback without dynamic func injection
    if (typeof document !== 'undefined' && document.getElementById('autobrow-excel-hud')) {
      ExcelBatchRunner.toggleVisibility();
    } else {
      ExcelBatchRunner.mount(true);
    }
  }
});
