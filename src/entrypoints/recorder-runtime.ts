import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { ActionRecorderEngine } from '../utils/automation-modules/action-recorder';

export default defineUnlistedScript(() => {
  const w = window as any;
  if (!w.__autobrowRecorderBridge) {
    w.__autobrowRecorderBridge = {
      start: (config?: any) => ActionRecorderEngine.start(config),
      pause: () => ActionRecorderEngine.pause(),
      resume: () => ActionRecorderEngine.resume(),
      stop: () => ActionRecorderEngine.stop(),
      addWait: (durationMs?: number) => ActionRecorderEngine.addWait(durationMs),
      generateUserScript: (actions: any[], options?: any) =>
        ActionRecorderEngine.generateUserScript(actions, options),
      generateMacroWorkflow: (actions: any[], options?: any) =>
        ActionRecorderEngine.generateMacroWorkflow(actions, options),
      isCurrentlyRecording: () => ActionRecorderEngine.isCurrentlyRecording(),
      isCurrentlyPaused: () => ActionRecorderEngine.isCurrentlyPaused(),
      getActions: () => ActionRecorderEngine.getActions(),
      snapshotFilledFields: () => ActionRecorderEngine.snapshotFilledFields(),
      captureFingerprint: (el: Element) => ActionRecorderEngine.captureFingerprint(el),
      restoreSessionIfActive: () => ActionRecorderEngine.restoreSessionIfActive(),
    };
  }
});
