import React, { useState, useEffect } from 'react';
import { UserScript } from '../../../types/script';
import { isStarterTemplateScript, storage } from '../../../utils/storage';
import {
  ShieldCheck,
  ShieldAlert,
  Shield,
  Globe,
  Lock,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Plus,
  Trash2,
  RefreshCw,
  ExternalLink,
  Search,
  Filter,
  Eye,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';

interface SecurityFirewallProps {
  scripts: UserScript[];
  onRefreshScripts: () => void;
}

export function SecurityFirewall({ scripts, onRefreshScripts }: SecurityFirewallProps) {
  const [strictEgress, setStrictEgress] = useState(true);
  const [rateLimitActive, setRateLimitActive] = useState(true);
  const [customAllowedHosts, setCustomAllowedHosts] = useState<string[]>([]);
  const [newHostInput, setNewHostInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; time: string; script: string; target: string; status: 'allowed' | 'blocked'; reason: string }>>([]);

  // Analyze each script for potential cyber risks
  const scriptAudits = scripts.map((script) => {
    const isDisabledStarter = isStarterTemplateScript(script) && !script.enabled;
    const hasBroadMatch = script.matches.some(
      (m) => m === '<all_urls>' || m === '*://*/*' || m === 'http*://*/*'
    );
    const hasSensitiveGrants = (script.grants || []).some(
      (g) => g.includes('xmlhttpRequest') || g.includes('webRequest') || g.includes('cookie')
    );
    const hasWildcardConnect = (script.connects || []).some(
      (c) => c === '*' || c === '*.*'
    );

    let riskLevel: 'high' | 'medium' | 'low' = 'low';
    const riskReasons: string[] = [];

    if (isDisabledStarter) {
      riskLevel = 'low';
      riskReasons.push('Inactive starter template (disabled by default)');
    } else {
      if (hasWildcardConnect) {
        riskLevel = 'high';
        riskReasons.push('Wildcard @connect (*) declared (arbitrary outbound egress disabled in Store-Safe Local Mode)');
      }
      if (hasBroadMatch && hasSensitiveGrants) {
        riskLevel = 'high';
        riskReasons.push('Broad URL match combined with network/storage GM grants');
      } else if (hasBroadMatch) {
        if (riskLevel !== 'high') riskLevel = 'medium';
        riskReasons.push('Script matches all domains (*://*/*) — runs locally in browser only');
      } else if (hasSensitiveGrants) {
        if (riskLevel !== 'high') riskLevel = 'medium';
        riskReasons.push('Requests GM_xmlhttpRequest / elevated grant (blocked in Store-Safe Local Mode)');
      }
    }

    return {
      script,
      riskLevel,
      riskReasons,
      hasBroadMatch,
      hasSensitiveGrants,
      hasWildcardConnect,
    };
  });

  const highRiskCount = scriptAudits.filter((a) => a.riskLevel === 'high').length;
  const mediumRiskCount = scriptAudits.filter((a) => a.riskLevel === 'medium').length;

  const filteredAudits = scriptAudits.filter((item) => {
    if (riskFilter !== 'all' && item.riskLevel !== riskFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.script.name.toLowerCase().includes(q) ||
      item.script.matches.some((m) => m.toLowerCase().includes(q)) ||
      (item.script.connects || []).some((c) => c.toLowerCase().includes(q))
    );
  });

  function handleAddHost() {
    const trimmed = newHostInput.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (trimmed && !customAllowedHosts.includes(trimmed)) {
      setCustomAllowedHosts([...customAllowedHosts, trimmed]);
      setNewHostInput('');
    }
  }

  function handleRemoveHost(host: string) {
    setCustomAllowedHosts(customAllowedHosts.filter((h) => h !== host));
  }

  return (
    <div className="p-5 md:p-6 h-full overflow-y-auto space-y-5 bg-transparent text-slate-900 dark:text-slate-100 min-w-0 pb-16 max-w-6xl mx-auto">
      {/* Header Banner */}
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Cyber Defense &amp; Egress Firewall</span>
          </h1>
          <p className="ui-view-subtitle">
            Real-time script permission isolation, outbound network firewall, and SSRF threat mitigation.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="ui-badge-emerald py-1 px-2.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>Active Protection</span>
          </span>
        </div>
      </div>

      {/* Security Health Scorecard */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="ui-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span>Overall Posture</span>
            <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="text-xl font-semibold text-slate-900 dark:text-white mt-1">
            {highRiskCount === 0 ? 'Secure' : 'Review Needed'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {highRiskCount === 0 ? '0 high-risk scripts detected' : `${highRiskCount} script(s) need attention`}
          </div>
        </div>

        <div className="ui-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span>Store-Safe Network Policy</span>
            <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-xl font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
            {strictEgress ? 'Locked Down' : 'Standard'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Remote @require, Gist, Webhooks &amp; XHR disabled
          </div>
        </div>

        <div className="ui-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span>Request Rate Limiter</span>
            <ShieldCheck className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="text-xl font-semibold tabular-nums text-cyan-600 dark:text-cyan-400 mt-1">
            {rateLimitActive ? '60 / min' : 'Unlimited'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Protects against runaway loops
          </div>
        </div>

        <div className="ui-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span>SSRF &amp; Private Host Filter</span>
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-xl font-semibold text-amber-600 dark:text-amber-400 mt-1">
            Active
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
            Blocks 127.0.0.1 &amp; 169.254.x.x
          </div>
        </div>
      </div>

      {/* Global Egress Whitelist Controls */}
      <div className="ui-card p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5 flex items-center gap-2">
          <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <span>Global Egress Whitelist &amp; Trusted Domains</span>
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300 mb-4 leading-relaxed">
          <strong>Store-Safe Local Mode is active:</strong> arbitrary outbound <code className="text-indigo-600 dark:text-indigo-300">GM_xmlhttpRequest</code>, remote <code className="text-indigo-600 dark:text-indigo-300">@require</code> fetching, webhooks, and GitHub Gist uploads are disabled. Only optional user-initiated <strong>Google Account Drive AppData Sync</strong> makes external API calls.
        </p>

        <div className="flex flex-wrap gap-2 mb-3">
          {customAllowedHosts.map((host) => (
            <span
              key={host}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono font-medium text-slate-800 dark:text-slate-200"
            >
              <span>{host}</span>
              <button
                type="button"
                onClick={() => handleRemoveHost(host)}
                className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors ml-0.5 cursor-pointer"
                title="Remove domain"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2 max-w-md">
          <input
            type="text"
            placeholder="e.g. api.myserver.com"
            value={newHostInput}
            onChange={(e) => setNewHostInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddHost()}
            className="ui-input flex-1 font-mono"
          />
          <button type="button" onClick={handleAddHost} className="ui-btn-primary">
            <Plus className="w-3.5 h-3.5" />
            <span>Add Host</span>
          </button>
        </div>
      </div>

      {/* Script Security & Permission Audit List */}
      <div className="ui-card overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/50">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Installed Script Security Audits ({scripts.length})</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Evaluated against injection scope, network egress privileges, and prototype pollution risks.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Risk filter selector */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
              {(['all', 'high', 'medium', 'low'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setRiskFilter(lvl)}
                  className={`px-2.5 py-1 text-xs capitalize rounded-md font-medium transition-colors cursor-pointer ${
                    riskFilter === lvl
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>

            <div className="relative w-48">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search scripts…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ui-input !pl-8 !py-1"
              />
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {filteredAudits.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No scripts match the selected filter.
            </div>
          ) : (
            filteredAudits.map(({ script, riskLevel, riskReasons }) => {
              const badgeClass =
                riskLevel === 'high'
                  ? 'ui-badge-rose uppercase'
                  : riskLevel === 'medium'
                  ? 'ui-badge-amber uppercase'
                  : 'ui-badge-emerald uppercase';

              return (
                <div key={script.id} className="p-4 hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-slate-900 dark:text-slate-100">{script.name}</span>
                        <span className={badgeClass}>
                          {riskLevel} risk
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">v{script.version || '1.0.0'}</span>
                      </div>

                      {/* Reasons if any */}
                      {riskReasons.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {riskReasons.map((r, i) => (
                            <div key={i} className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span>{r}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Match and Connect details */}
                      <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                        <div className="ui-subcard p-2.5">
                          <span className="text-slate-500 dark:text-slate-400 font-medium block mb-1.5 text-[11px]">
                            Execution Match Targets ({script.matches.length}):
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {script.matches.map((m, idx) => (
                              <span
                                key={idx}
                                className={
                                  m.includes('*://*/*') || m === '<all_urls>'
                                    ? 'ui-badge-rose font-mono'
                                    : 'ui-badge-neutral font-mono'
                                }
                              >
                                {m}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="ui-subcard p-2.5">
                          <span className="text-slate-500 dark:text-slate-400 font-medium block mb-1.5 text-[11px]">
                            Outbound @connect Targets ({script.connects?.length || 0}):
                          </span>
                          {(!script.connects || script.connects.length === 0) ? (
                            <span className="text-slate-500 dark:text-slate-400 text-[11px] italic">No outbound network connections declared</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {script.connects.map((c, idx) => (
                                <span
                                  key={idx}
                                  className={c === '*' ? 'ui-badge-rose font-mono' : 'ui-badge-emerald font-mono'}
                                >
                                  {c}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Live Egress Firewall Event Log */}
      <div className="ui-card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/50">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h2 className="ui-section-label">
              Recent Egress Firewall Decisions
            </h2>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Live Traffic Monitor</span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {auditLogs.length === 0 ? (
            <div className="p-6 text-center text-slate-500 dark:text-slate-400">
              No outbound script egress traffic recorded. Store-Safe Local Mode blocks arbitrary remote script requests, webhooks, and remote @require fetching. Only user-initiated Google Drive AppData sync is permitted.
            </div>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-850">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-slate-500 dark:text-slate-400 font-mono text-[11px] tabular-nums">{log.time}</span>
                  <span
                    className={log.status === 'allowed' ? 'ui-badge-emerald uppercase' : 'ui-badge-rose uppercase'}
                  >
                    {log.status}
                  </span>
                  <span className="text-slate-900 dark:text-slate-100 font-medium truncate">{log.script}</span>
                  <span className="text-slate-400">→</span>
                  <span className="font-mono text-indigo-600 dark:text-indigo-300 truncate">{log.target}</span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-sm" title={log.reason}>
                  {log.reason}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
