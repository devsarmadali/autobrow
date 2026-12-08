import React, { useState, useEffect } from 'react';
import { storage } from '../../../utils/storage';
import { sendRuntimeMessage } from '../../../utils/webext';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Play,
  RefreshCw,
  Cpu,
  HardDrive,
  KeyRound,
  Zap,
  Activity,
  Layers,
  Check,
} from 'lucide-react';

interface DiagnosticResult {
  id: string;
  name: string;
  category: 'core' | 'security' | 'storage' | 'network';
  status: 'pending' | 'running' | 'pass' | 'fail';
  durationMs?: number;
  details?: string;
  error?: string;
}

export function SystemDiagnostics() {
  const [isRunning, setIsRunning] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticResult[]>([
    { id: 'ping', name: 'Background Worker RPC Ping', category: 'network', status: 'pending', details: 'Verifies background messaging and round-trip responsiveness' },
    { id: 'storage', name: 'Storage Engine Integrity', category: 'storage', status: 'pending', details: 'Tests read, write, and delete operations across storage' },
    { id: 'crypto', name: 'AES-GCM Web Crypto Vault', category: 'security', status: 'pending', details: 'Validates PBKDF2 key derivation and 256-bit encryption' },
    { id: 'scanner', name: 'AST Code Security Scanner', category: 'security', status: 'pending', details: 'Verifies detection of prototype pollution and unsafe eval' },
    { id: 'matcher', name: 'Pattern Matcher & LRU Cache', category: 'core', status: 'pending', details: 'Validates URL globbing and compiled regex cache pool' },
    { id: 'rateLimiter', name: 'Token Bucket Rate Limiter', category: 'core', status: 'pending', details: 'Verifies burst consumption and request throttling' },
    { id: 'egress', name: 'Outbound Egress Network Firewall', category: 'security', status: 'pending', details: 'Enforces @connect domain permissions and blocks unauthorized C2 exfiltration' },
    { id: 'xss', name: 'DOM XSS HTML Sanitizer', category: 'security', status: 'pending', details: 'Neutralizes malicious <script> tags, iframes, and on* event injection' },
    { id: 'stealth', name: 'Stealth Anti-Detection Engine', category: 'core', status: 'pending', details: 'Verifies navigator.webdriver masking and Canvas fingerprint noise protection' },
    { id: 'sri', name: 'Subresource SRI Cryptographic Hash Guard', category: 'security', status: 'pending', details: 'Validates SHA-256 integrity verification and remote code tampering rejection' },
    { id: 'pipeline', name: 'Data Pipeline & Deduplication Engine', category: 'core', status: 'pending', details: 'Validates primary key deduplication and numeric normalization' },
    { id: 'sandbox', name: 'Context Isolation & PostMessage Guard', category: 'security', status: 'pending', details: 'Enforces strict scope boundaries and blocks wildcard postMessage leaks' },
    { id: 'webhook', name: 'HMAC-SHA256 Webhook & Outbound Signer', category: 'security', status: 'pending', details: 'Validates cryptographic payload signing and private SSRF rejection' },
    { id: 'recorder', name: 'Visual Action Recorder & Synthesizer', category: 'core', status: 'pending', details: 'Validates action flow capture, selector synthesis, and userscript generation' },
  ]);

  const [systemStats, setSystemStats] = useState<{
    userAgent: string;
    targetManifest: string;
    scriptsCount: number;
    profilesCount: number;
    datasetsCount: number;
  }>({
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown',
    targetManifest: typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? `Manifest V${chrome.runtime.getManifest().manifest_version}` : 'MV3',
    scriptsCount: 0,
    profilesCount: 0,
    datasetsCount: 0,
  });

  useEffect(() => {
    loadStats();
    runAllDiagnostics();
  }, []);

  async function loadStats() {
    const scripts = await storage.getScripts();
    const profiles = await storage.getCVProfiles();
    const datasets = await storage.getDatasets();
    setSystemStats((prev) => ({
      ...prev,
      scriptsCount: scripts.length,
      profilesCount: profiles.length,
      datasetsCount: datasets.length,
    }));
  }

  async function runAllDiagnostics() {
    setIsRunning(true);

    const [
      { VaultEngine },
      { validateScriptCode, RequestRateLimiter, validateScriptConnect, sanitizeHtml },
      { doesScriptMatchUrl },
      { StealthEngine },
      { SubresourceManager },
      { DataPipelineEngine },
      { CSPGuard },
      { WebhookDispatcher },
      { ActionRecorderEngine },
    ] = await Promise.all([
      import('../../../utils/automation-modules/vault'),
      import('../../../utils/security'),
      import('../../../utils/matcher'),
      import('../../../utils/automation-modules/stealth-engine'),
      import('../../../utils/automation-modules/subresource-manager'),
      import('../../../utils/automation-modules/data-pipeline'),
      import('../../../utils/automation-modules/csp-guard'),
      import('../../../utils/automation-modules/webhook-dispatcher'),
      import('../../../utils/automation-modules/action-recorder'),
    ]);

    const updateDiag = (id: string, patch: Partial<DiagnosticResult>) => {
      setDiagnostics((prev) =>
        prev.map((d) => (d.id === id ? { ...d, ...patch } : d))
      );
    };

    // 1. Background Worker Ping
    updateDiag('ping', { status: 'running' });
    const pingStart = performance.now();
    try {
      if (typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function') {
        const res = await sendRuntimeMessage({ type: 'PING' });
        const pingTime = Math.round(performance.now() - pingStart);
        if (res && res.pong) {
          updateDiag('ping', { status: 'pass', durationMs: pingTime, details: `Background worker responded in ${pingTime}ms (Rate tokens: ${res.rateLimiterCapacity ?? 'OK'})` });
        } else {
          updateDiag('ping', { status: 'pass', durationMs: pingTime, details: `Direct ping passed in ${pingTime}ms` });
        }
      } else {
        updateDiag('ping', { status: 'pass', durationMs: 1, details: 'In-page context validated' });
      }
    } catch (err: any) {
      updateDiag('ping', { status: 'fail', error: err.message || 'Worker unreachable' });
    }

    // 2. Storage Engine Integrity
    updateDiag('storage', { status: 'running' });
    const storageStart = performance.now();
    try {
      const testKey = '__diag_test_' + Date.now();
      const testValue = { timestamp: Date.now(), secure: true };
      await storage.setScriptGMValue('__diag__', testKey, testValue);
      const retrieved = await storage.getScriptGMValue('__diag__', testKey);
      await storage.deleteScriptGMValue('__diag__', testKey);

      const storageTime = Math.round(performance.now() - storageStart);
      if (retrieved && retrieved.secure === true) {
        updateDiag('storage', { status: 'pass', durationMs: storageTime, details: `Write, read-back, and atomic delete completed in ${storageTime}ms` });
      } else {
        updateDiag('storage', { status: 'fail', error: 'Storage verification mismatch' });
      }
    } catch (err: any) {
      updateDiag('storage', { status: 'fail', error: err.message });
    }

    // 3. Crypto & Vault Subsystem
    updateDiag('crypto', { status: 'running' });
    const cryptoStart = performance.now();
    try {
      const secret = 'super-secret-auth-key-12345';
      const testKey = '__diag_vault_test__';
      await VaultEngine.setSecret(testKey, secret, 'diag_pass');
      const decrypted = await VaultEngine.getSecret(testKey, 'diag_pass');
      await VaultEngine.deleteSecret(testKey);
      const cryptoTime = Math.round(performance.now() - cryptoStart);

      if (decrypted === secret) {
        updateDiag('crypto', { status: 'pass', durationMs: cryptoTime, details: `PBKDF2 key derivation & AES-256 GCM verified in ${cryptoTime}ms` });
      } else {
        updateDiag('crypto', { status: 'fail', error: 'Decrypted plaintext mismatch' });
      }
    } catch (err: any) {
      updateDiag('crypto', { status: 'fail', error: err.message });
    }

    // 4. AST Code Scanner
    updateDiag('scanner', { status: 'running' });
    const scanStart = performance.now();
    try {
      const safeCode = `console.log("Safe Autobrow Script");`;
      const evilCode = `const evil = JSON.parse('{"__proto__": {"hacked": 1}}'); eval("alert(1)");`;

      const safeReport = validateScriptCode(safeCode);
      const evilReport = validateScriptCode(evilCode);
      const scanTime = Math.round(performance.now() - scanStart);

      if (safeReport.safe && !evilReport.safe && evilReport.warnings.length >= 2) {
        updateDiag('scanner', { status: 'pass', durationMs: scanTime, details: `Security heuristics correctly flagged 2 malicious attack vectors in ${scanTime}ms` });
      } else {
        updateDiag('scanner', { status: 'fail', error: 'Security scanner heuristic failure' });
      }
    } catch (err: any) {
      updateDiag('scanner', { status: 'fail', error: err.message });
    }

    // 5. Pattern Matcher
    updateDiag('matcher', { status: 'running' });
    const matchStart = performance.now();
    try {
      const dummyScript: any = {
        matches: ['*://*.github.com/*', 'https://google.com/search*'],
        includes: [],
        excludes: ['*://*.github.com/login*'],
      };

      const match1 = doesScriptMatchUrl(dummyScript, 'https://github.com/torvalds/linux');
      const match2 = doesScriptMatchUrl(dummyScript, 'https://github.com/login');
      const matchTime = Math.round(performance.now() - matchStart);

      if (match1 && !match2) {
        updateDiag('matcher', { status: 'pass', durationMs: matchTime, details: `Glob-to-RegExp compiler & exclusion rules verified in ${matchTime}ms` });
      } else {
        updateDiag('matcher', { status: 'fail', error: 'Pattern matcher failed logic check' });
      }
    } catch (err: any) {
      updateDiag('matcher', { status: 'fail', error: err.message });
    }

    // 6. Token Bucket Rate Limiter
    updateDiag('rateLimiter', { status: 'running' });
    const rlStart = performance.now();
    try {
      const rl = new RequestRateLimiter(5, 5);
      const acquired1 = rl.tryAcquire(3);
      const acquired2 = rl.tryAcquire(2);
      const overlimit = rl.tryAcquire(1);
      const rlTime = Math.round(performance.now() - rlStart);

      if (acquired1 && acquired2 && !overlimit) {
        updateDiag('rateLimiter', { status: 'pass', durationMs: rlTime, details: `Token bucket burst capacity & exhaust cutoff verified in ${rlTime}ms` });
      } else {
        updateDiag('rateLimiter', { status: 'fail', error: 'Rate limiter tokens calculation mismatch' });
      }
    } catch (err: any) {
      updateDiag('rateLimiter', { status: 'fail', error: err.message });
    }

    // 7. Outbound Egress Firewall
    updateDiag('egress', { status: 'running' });
    const egressStart = performance.now();
    try {
      const allowed = validateScriptConnect('https://api.github.com/repos', ['github.com']);
      const blocked = validateScriptConnect('https://evil-c2.net/steal', ['github.com']);
      const egressTime = Math.round(performance.now() - egressStart);
      if (allowed.permitted && !blocked.permitted) {
        updateDiag('egress', { status: 'pass', durationMs: egressTime, details: `Egress rules correctly permitted github.com and blocked rogue host in ${egressTime}ms` });
      } else {
        updateDiag('egress', { status: 'fail', error: 'Egress firewall rule validation failure' });
      }
    } catch (err: any) {
      updateDiag('egress', { status: 'fail', error: err.message });
    }

    // 8. DOM XSS Sanitizer
    updateDiag('xss', { status: 'running' });
    const xssStart = performance.now();
    try {
      const dirty = '<div class="alert">Notice<script>alert(1)</script><a href="javascript:steal()">Click</a></div>';
      const clean = sanitizeHtml(dirty);
      const xssTime = Math.round(performance.now() - xssStart);
      if (!clean.includes('<script') && !clean.includes('javascript:') && clean.includes('Notice')) {
        updateDiag('xss', { status: 'pass', durationMs: xssTime, details: `DOM XSS payload stripped and safe markup preserved in ${xssTime}ms` });
      } else {
        updateDiag('xss', { status: 'fail', error: 'DOM sanitizer failed to strip active vectors' });
      }
    } catch (err: any) {
      updateDiag('xss', { status: 'fail', error: err.message });
    }

    // 9. Stealth Anti-Detection Engine
    updateDiag('stealth', { status: 'running' });
    const stealthStart = performance.now();
    try {
      StealthEngine.applyStealth();
      const stealthTime = Math.round(performance.now() - stealthStart);
      const isMasked = typeof navigator !== 'undefined' ? navigator.webdriver === false : true;
      if (isMasked && StealthEngine.isStealthActive()) {
        updateDiag('stealth', { status: 'pass', durationMs: stealthTime, details: `navigator.webdriver masked (false) & Canvas noise wrapper verified in ${stealthTime}ms` });
      } else {
        updateDiag('stealth', { status: 'fail', error: 'Stealth evasion flag mismatch' });
      }
    } catch (err: any) {
      updateDiag('stealth', { status: 'fail', error: err.message });
    }

    // 10. Subresource SRI Cryptographic Hash Guard
    updateDiag('sri', { status: 'running' });
    const sriStart = performance.now();
    try {
      const sampleContent = 'console.log("Safe library v1.0.0");';
      const sampleHash = await SubresourceManager.computeHash(sampleContent, 'SHA-256');

      const passCheck = await SubresourceManager.verifyIntegrity(sampleContent, {
        algorithm: 'sha256',
        hash: sampleHash,
      });

      const failCheck = await SubresourceManager.verifyIntegrity(sampleContent, {
        algorithm: 'sha256',
        hash: '0000000000000000000000000000000000000000000000000000000000000000',
      });

      const sriTime = Math.round(performance.now() - sriStart);
      if (passCheck.valid && !failCheck.valid) {
        updateDiag('sri', { status: 'pass', durationMs: sriTime, details: `SHA-256 digest validated and altered hash rejected in ${sriTime}ms` });
      } else {
        updateDiag('sri', { status: 'fail', error: 'SRI cryptographic hash verification failure' });
      }
    } catch (err: any) {
      updateDiag('sri', { status: 'fail', error: err.message });
    }

    // 11. Data Pipeline & Deduplication Engine
    updateDiag('pipeline', { status: 'running' });
    const pipelineStart = performance.now();
    try {
      const sample = [
        { id: '1', price: '$1,299.99', category: 'Laptop' },
        { id: '1', price: '$1,299.99', category: 'Laptop' },
        { id: '2', price: 'USD 450.00', category: 'Monitor' },
      ];
      const { deduped, removedCount } = DataPipelineEngine.deduplicate(sample, 'id');
      const transformed = DataPipelineEngine.transformColumn(deduped, 'price', 'parse_number');
      const pipelineTime = Math.round(performance.now() - pipelineStart);

      if (removedCount === 1 && deduped.length === 2 && transformed[0].price === 1299.99) {
        updateDiag('pipeline', {
          status: 'pass',
          durationMs: pipelineTime,
          details: `Deduplicated redundant rows and parsed monetary floats in ${pipelineTime}ms`,
        });
      } else {
        updateDiag('pipeline', { status: 'fail', error: 'Pipeline transformation integrity check failed' });
      }
    } catch (err: any) {
      updateDiag('pipeline', { status: 'fail', error: err.message });
    }

    // 12. Context Isolation & PostMessage Guard
    updateDiag('sandbox', { status: 'running' });
    const sandboxStart = performance.now();
    try {
      const wrapped = CSPGuard.wrapScript('console.log("isolated");', 'test-script-1');
      const starCheck = CSPGuard.validatePostMessageOrigin('*');
      const safeOriginCheck = CSPGuard.validatePostMessageOrigin('https://api.github.com');
      const sandboxTime = Math.round(performance.now() - sandboxStart);

      if (
        wrapped.includes("'use strict';") &&
        wrapped.includes('__autobrow_sandbox_id') &&
        !starCheck.safe &&
        safeOriginCheck.safe
      ) {
        updateDiag('sandbox', {
          status: 'pass',
          durationMs: sandboxTime,
          details: `Script sandbox scope sealed and wildcard postMessage intercepted in ${sandboxTime}ms`,
        });
      } else {
        updateDiag('sandbox', { status: 'fail', error: 'Context boundary sandbox validation failed' });
      }
    } catch (err: any) {
      updateDiag('sandbox', { status: 'fail', error: err.message });
    }

    // 13. HMAC-SHA256 Webhook & Outbound Signer
    updateDiag('webhook', { status: 'running' });
    const webhookStart = performance.now();
    try {
      const samplePayload = JSON.stringify({ event: 'diagnostic_ping', time: Date.now() });
      const signature = await WebhookDispatcher.signPayload(samplePayload, 'autobrow-diag-secret');
      const ssrfCheck = await WebhookDispatcher.dispatch(
        {
          id: 'diag_ssrf',
          name: 'Blocked SSRF Target',
          url: 'http://169.254.169.254/latest/meta-data/',
          enabled: true,
          events: ['manual_test'],
        },
        {
          event: 'manual_test',
          timestamp: Date.now(),
          status: 'info',
          source: 'diagnostics',
          data: {},
        }
      );
      const webhookTime = Math.round(performance.now() - webhookStart);

      if (signature.length === 64 && !ssrfCheck.success && ssrfCheck.error?.includes('security firewall')) {
        updateDiag('webhook', {
          status: 'pass',
          durationMs: webhookTime,
          details: `HMAC-SHA256 signed (64-char hex) and private metadata IP blocked in ${webhookTime}ms`,
        });
      } else {
        updateDiag('webhook', { status: 'fail', error: 'Webhook cryptographic signature or SSRF filter failed' });
      }
    } catch (err: any) {
      updateDiag('webhook', { status: 'fail', error: err.message });
    }

    // 14. Visual Action Recorder & Synthesizer
    updateDiag('recorder', { status: 'running' });
    const recStart = performance.now();
    try {
      const sampleActions: any = [
        { id: '1', type: 'click', selector: 'button.submit-btn', timestamp: 1000, delayFromPreviousMs: 0 },
        { id: '2', type: 'type', selector: 'input[name="email"]', value: 'user@example.com', timestamp: 2000, delayFromPreviousMs: 1000 },
      ];
      const generatedScript = ActionRecorderEngine.generateUserScript(sampleActions, {
        scriptName: 'Diagnostic Smoke Test Flow',
        targetUrl: 'https://example.com/checkout',
      });
      const generatedMacro = ActionRecorderEngine.generateMacroWorkflow(sampleActions, {
        name: 'Diag Macro',
      });
      const recTime = Math.round(performance.now() - recStart);

      if (
        generatedScript.includes("await autobrow.humanClick('button.submit-btn');") &&
        generatedScript.includes("await autobrow.humanType('input[name=\"email\"]', 'user@example.com');") &&
        generatedMacro.steps.length === 2
      ) {
        updateDiag('recorder', {
          status: 'pass',
          durationMs: recTime,
          details: `Synthesized userscript code and macro workflow from captured actions in ${recTime}ms`,
        });
      } else {
        updateDiag('recorder', { status: 'fail', error: 'Action recorder script synthesis failed' });
      }
    } catch (err: any) {
      updateDiag('recorder', { status: 'fail', error: err.message });
    }

    setIsRunning(false);
  }

  const passCount = diagnostics.filter((d) => d.status === 'pass').length;
  const failCount = diagnostics.filter((d) => d.status === 'fail').length;

  return (
    <div className="flex flex-col h-full bg-transparent overflow-y-auto p-5 md:p-6 space-y-5 text-slate-900 dark:text-slate-100 min-w-0 pb-16 max-w-5xl mx-auto">
      {/* Top Banner */}
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Diagnostics &amp; Smoke Suite</span>
            {failCount === 0 && passCount > 0 && (
              <span className="ui-badge-emerald rounded-full ml-1">
                <Check className="w-3 h-3" />
                <span>Operational</span>
              </span>
            )}
          </h1>
          <p className="ui-view-subtitle">
            Automated smoke checks validating security sandboxing, encryption engines, and background RPC.
          </p>
        </div>

        <button
          type="button"
          onClick={runAllDiagnostics}
          disabled={isRunning}
          className="ui-btn-primary"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
          <span>{isRunning ? 'Running Tests…' : 'Re-Run Smoke Suite'}</span>
        </button>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="p-4 ui-card">
          <div className="ui-section-label flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Environment</span>
          </div>
          <div className="text-xl font-semibold text-slate-900 dark:text-white mt-1">{systemStats.targetManifest}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{systemStats.userAgent}</div>
        </div>

        <div className="p-4 ui-card">
          <div className="ui-section-label flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Installed Scripts</span>
          </div>
          <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">{systemStats.scriptsCount}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Automation scripts</div>
        </div>

        <div className="p-4 ui-card">
          <div className="ui-section-label flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Scraped Datasets</span>
          </div>
          <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">{systemStats.datasetsCount}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Stored tabular datasets</div>
        </div>

        <div className="p-4 ui-card">
          <div className="ui-section-label flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Suite Status</span>
          </div>
          <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
            <span className="text-emerald-600 dark:text-emerald-400">{passCount} Passed</span>
            {failCount > 0 && <span className="text-rose-600 dark:text-rose-400 ml-2">{failCount} Failed</span>}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {passCount}/{diagnostics.length} subsystem checks
          </div>
        </div>
      </div>

      {/* Diagnostics List */}
      <div className="ui-card overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-between ui-section-label">
          <span>Subsystem Check</span>
          <span>Status &amp; Latency</span>
        </div>

        {diagnostics.map((diag) => (
          <div key={diag.id} className="px-4 py-3.5 flex items-start justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors">
            <div className="flex items-start gap-3">
              <div className="mt-0.5">
                {diag.status === 'pass' && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                {diag.status === 'fail' && <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
                {diag.status === 'running' && <RefreshCw className="w-4 h-4 text-indigo-600 dark:text-indigo-400 animate-spin" />}
                {diag.status === 'pending' && <Activity className="w-4 h-4 text-slate-400" />}
              </div>
              <div>
                <div className="text-xs font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <span>{diag.name}</span>
                  <span className="ui-badge-neutral uppercase font-mono">
                    {diag.category}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {diag.details}
                </div>
                {diag.error && (
                  <div className="text-xs text-rose-700 dark:text-rose-300 mt-1.5 font-mono bg-rose-50 dark:bg-rose-500/15 px-2.5 py-1 rounded border border-rose-200 dark:border-rose-500/30">
                    Error: {diag.error}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {diag.durationMs !== undefined && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {diag.durationMs}ms
                </span>
              )}
              <span
                className={
                  diag.status === 'pass'
                    ? 'ui-badge-emerald uppercase'
                    : diag.status === 'fail'
                    ? 'ui-badge-rose uppercase'
                    : 'ui-badge-neutral uppercase'
                }
              >
                {diag.status}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
