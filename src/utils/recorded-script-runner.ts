import type { UserScript } from '../types/script';
import type { MacroStep } from './automation-modules/macro-engine';

/**
 * Returns true when a script represents a recorded Autobrow flow (either created
 * by ActionRecorderEngine or carrying stored/tagged recorded steps).
 */
export function isRecordedFlowScript(
  script: Partial<Pick<UserScript, 'namespace' | 'tags' | 'code' | 'recordedSteps' | 'macroWorkflowId'>>
): boolean {
  if (!script) return false;
  if (Array.isArray(script.recordedSteps) && script.recordedSteps.length > 0) return true;
  if (typeof script.macroWorkflowId === 'string' && script.macroWorkflowId.trim().length > 0) {
    return true;
  }
  if (script.namespace === 'autobrow.recorded') return true;
  if (Array.isArray(script.tags) && script.tags.includes('recorded')) return true;
  if (typeof script.code === 'string' && /@namespace\s+autobrow\.recorded\b/i.test(script.code)) {
    return true;
  }
  return false;
}

function unescapeSingleQuoted(raw: string): string {
  return raw.replace(/\\(['\\])/g, '$1');
}

/**
 * Deterministically parses Autobrow's recorded userscript DSL (`autobrow.*` calls,
 * `window.scrollBy`, and `KeyboardEvent('keydown', ...)`) into executable `MacroStep[]`
 * with zero `eval()` / `new Function()` for strict AMO & Chrome Web Store compliance.
 */
export function extractMacroStepsFromRecordedCode(code: string): MacroStep[] {
  if (!code || typeof code !== 'string') return [];

  const steps: MacroStep[] = [];
  const lines = code.split(/\r?\n/);
  let stepCounter = 0;
  let pendingKeySelector: string | undefined;

  const pushStep = (partial: Omit<MacroStep, 'id'>) => {
    stepCounter += 1;
    steps.push({
      id: `rec_step_${stepCounter}`,
      ...partial,
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;

    // 1. Sleep / pause
    const sleepMatch = line.match(/^await\s+autobrow\.sleep\(\s*(\d+)\s*\);?$/);
    if (sleepMatch) {
      pushStep({
        type: 'sleep',
        delayMs: Math.max(0, parseInt(sleepMatch[1], 10) || 0),
        label: `Pause ${sleepMatch[1]}ms`,
      });
      continue;
    }

    // 2. Wait for element
    const waitMatch = line.match(/^await\s+autobrow\.waitFor\('((?:\\.|[^'\\])*)'\);?$/);
    if (waitMatch) {
      const selector = unescapeSingleQuoted(waitMatch[1]);
      pushStep({
        type: 'wait',
        selector,
        timeoutMs: 5000,
        label: `Wait for ${selector}`,
      });
      continue;
    }

    // 3. Click variants
    const clickMatch = line.match(
      /^await\s+autobrow\.(humanClick|rightClick|doubleClick)\('((?:\\.|[^'\\])*)'\);?$/
    );
    if (clickMatch) {
      const fn = clickMatch[1];
      const selector = unescapeSingleQuoted(clickMatch[2]);
      const clickType =
        fn === 'rightClick' ? 'right' : fn === 'doubleClick' ? 'double' : 'left';
      pushStep({
        type: 'click',
        selector,
        label: `Click ${selector}`,
        options: { clickType },
      });
      continue;
    }

    // 4. Hover
    const hoverMatch = line.match(/^await\s+autobrow\.hover\('((?:\\.|[^'\\])*)'\);?$/);
    if (hoverMatch) {
      const selector = unescapeSingleQuoted(hoverMatch[1]);
      pushStep({
        type: 'hover',
        selector,
        label: `Hover ${selector}`,
      });
      continue;
    }

    // 5. Type
    const typeMatch = line.match(
      /^await\s+autobrow\.humanType\('((?:\\.|[^'\\])*)',\s*'((?:\\.|[^'\\])*)'\);?$/
    );
    if (typeMatch) {
      const selector = unescapeSingleQuoted(typeMatch[1]);
      const value = unescapeSingleQuoted(typeMatch[2]);
      pushStep({
        type: 'type',
        selector,
        value,
        label: `Type "${value.slice(0, 20)}" into ${selector}`,
        options: { clearFirst: true },
      });
      continue;
    }

    // 6. Select dropdown
    const selectMatch = line.match(
      /^autobrow\.select\('((?:\\.|[^'\\])*)',\s*'((?:\\.|[^'\\])*)'\);?$/
    );
    if (selectMatch) {
      const selector = unescapeSingleQuoted(selectMatch[1]);
      const value = unescapeSingleQuoted(selectMatch[2]);
      pushStep({
        type: 'select',
        selector,
        value,
        label: `Select "${value}" in ${selector}`,
      });
      continue;
    }

    // 7. Snapshot form fields
    const snapMatch = line.match(/^autobrow\.fillFormFields\((\{.*\})\);?$/);
    if (snapMatch) {
      try {
        const fields = JSON.parse(snapMatch[1]);
        if (fields && typeof fields === 'object') {
          pushStep({
            type: 'snapshotFields',
            selector: 'form',
            label: `Fill Form Snapshot (${Object.keys(fields).length} fields)`,
            options: { fields },
          });
        }
      } catch {}
      continue;
    }

    // 8. Window scroll
    const scrollMatch = line.match(/^window\.scrollBy\(\{\s*top:\s*(-?\d+)/);
    if (scrollMatch) {
      const scrollY = parseInt(scrollMatch[1], 10) || 0;
      pushStep({
        type: 'scroll',
        value: String(scrollY),
        label: `Scroll window ${scrollY}px`,
        options: { scrollType: 'window', scrollX: 0, scrollY },
      });
      continue;
    }

    // 9. Keypress target lookup + object literal emitted by ActionRecorderEngine
    const keyTargetMatch = line.match(
      /^const\s+el_\d+\s*=\s*safeQuery\('((?:\\.|[^'\\])*)'\)/
    );
    if (keyTargetMatch) {
      pendingKeySelector = unescapeSingleQuoted(keyTargetMatch[1]);
      continue;
    }

    const keyEventMatch = line.match(
      /^const\s+ev_\d+\s*=\s*\{\s*key:\s*'((?:\\.|[^'\\])*)',\s*code:\s*'((?:\\.|[^'\\])*)'.*?ctrlKey:\s*(true|false),\s*shiftKey:\s*(true|false),\s*altKey:\s*(true|false),\s*metaKey:\s*(true|false)/
    );
    if (keyEventMatch) {
      const key = unescapeSingleQuoted(keyEventMatch[1]);
      const keyCode = unescapeSingleQuoted(keyEventMatch[2]);
      pushStep({
        type: 'keypress',
        selector: pendingKeySelector || 'body',
        value: key,
        label: `Press ${key} on ${pendingKeySelector || 'body'}`,
        options: {
          code: keyCode,
          ctrlKey: keyEventMatch[3] === 'true',
          shiftKey: keyEventMatch[4] === 'true',
          altKey: keyEventMatch[5] === 'true',
          metaKey: keyEventMatch[6] === 'true',
        },
      });
      pendingKeySelector = undefined;
    }
  }

  return steps;
}
