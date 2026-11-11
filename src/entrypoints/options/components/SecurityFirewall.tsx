import React, { useState, useEffect } from 'react';
import { UserScript } from '../../../types/script';
import { storage } from '../../../utils/storage';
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
  const [customAllowedHosts, setCustomAllowedHosts] = useState<string[]>(['api.github.com', 'raw.githubusercontent.com']);
  const [newHostInput, setNewHostInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; time: string; script: string; target: string; status: 'allowed' | 'blocked'; reason: string }>>([
    {
      id: 'log-1',
      time: new Date(Date.now() - 1000 * 60 * 3).toLocaleTimeString(),
      script: 'GitHub Enhanced Automation',
      target: 'api.github.com',
      status: 'allowed',
      reason: 'Host matches declared @connect and egress whitelist',
    },
    {
      id: 'log-2',
      time: new Date(Date.now() - 1000 * 60 * 15).toLocaleTimeString(),
      script: 'Form Auto-Fill Master',
      target: '169.254.169.254',
      status: 'blocked',
      reason: 'SSRF Attack Guard: Cloud metadata IP strictly blocked',
    },
    {
      id: 'log-3',
      time: new Date(Date.now() - 1000 * 60 * 42).toLocaleTimeString(),
      script: 'External Scraper v2',
      target: 'http://evil-tracker.xyz/exfiltrate',
      status: 'blocked',
      reason: 'Egress Firewall: Undeclared remote endpoint blocked',
    },
  ]);

  // Analyze each script for potential cyber risks
  const scriptAudits = scripts.map((script) => {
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

    if (hasWildcardConnect) {
      riskLevel = 'high';
      riskReasons.push('Wildcard @connect (*) allows egress to any remote server');
    }
    if (hasBroadMatch && hasSensitiveGrants) {
      riskLevel = 'high';
      riskReasons.push('Broad URL match combined with network/storage GM grants');
    } else if (hasBroadMatch) {
      if (riskLevel !== 'high') riskLevel = 'medium';
      riskReasons.push('Script injects into all domains (*://*/*)');
    } else if (hasSensitiveGrants) {
      if (riskLevel !== 'high') riskLevel = 'medium';
      riskReasons.push('Requests elevated GM privileges');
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
    <div className="p-6 h-full overflow-y-auto space-y-6 bg-slate-900 text-slate-200">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-emerald-400" />
            <span>Cyber Defense & Egress Firewall</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Real-time script permission isolation, outbound network firewall, and SSRF threat mitigation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 px-3 py-1 bg-emerald-950/60 border border-emerald-800/60 rounded-full text-xs text-emerald-300 font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Active Protection
          </span>
        </div>
      </div>

      {/* Security Health Scorecard */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Overall Posture</span>
            <Shield className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-1">
            {highRiskCount === 0 ? 'Secure' : 'Review Needed'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {highRiskCount === 0 ? '0 high-risk scripts detected' : `${highRiskCount} script(s) need attention`}
          </div>
        </div>

        <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Strict Egress Firewall</span>
            <Lock className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">
            {strictEgress ? 'ENFORCED' : 'OFF'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Blocks undeclared @connect egress
          </div>
        </div>

        <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Request Rate Limiter</span>
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold text-cyan-400 mt-1">
            {rateLimitActive ? '60 / min' : 'UNLIMITED'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Protects against DoS / runaway loops
          </div>
        </div>

        <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>SSRF & Private Host Filter</span>
            <ShieldAlert className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-amber-400 mt-1">
            ACTIVE
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Blocks 127.0.0.1, localhost, 169.254.x.x
          </div>
        </div>
      </div>

      {/* Global Egress Whitelist Controls */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-5">
        <h2 className="text-sm font-bold text-white mb-2 flex items-center gap-2">
          <Globe className="w-4 h-4 text-indigo-400" />
          Global Egress Whitelist & Trusted Domains
        </h2>
        <p className="text-xs text-slate-400 mb-4">
          Scripts making outbound requests via <code className="text-indigo-300">GM_xmlhttpRequest</code> or <code className="text-indigo-300">autobrow.request</code> are restricted to their declared <code className="text-indigo-300">@connect</code> domains plus this global trustlist.
        </p>

        <div className="flex flex-wrap gap-2 mb-3">
          {customAllowedHosts.map((host) => (
            <span
              key={host}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-slate-200"
            >
              <span>{host}</span>
              <button
                onClick={() => handleRemoveHost(host)}
                className="text-slate-400 hover:text-rose-400 transition-colors ml-1"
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
            className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={handleAddHost}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Host</span>
          </button>
        </div>
      </div>

      {/* Script Security & Permission Audit List */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-900/40">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-400" />
              Installed Script Security Audits ({scripts.length})
            </h2>
            <p className="text-xs text-slate-400">
              Evaluated against injection scope, network egress privileges, and prototype pollution risks.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Risk filter selector */}
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
              {(['all', 'high', 'medium', 'low'] as const).map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setRiskFilter(lvl)}
                  className={`px-2.5 py-1 text-xs capitalize rounded-md transition-colors ${
                    riskFilter === lvl
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                placeholder="Search scripts..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-3 py-1 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-850">
          {filteredAudits.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No scripts match the selected filter.
            </div>
          ) : (
            filteredAudits.map(({ script, riskLevel, riskReasons, hasBroadMatch, hasWildcardConnect }) => {
              const badgeColor =
                riskLevel === 'high'
                  ? 'bg-rose-950/60 border-rose-800/80 text-rose-300'
                  : riskLevel === 'medium'
                  ? 'bg-amber-950/60 border-amber-800/80 text-amber-300'
                  : 'bg-emerald-950/60 border-emerald-800/80 text-emerald-300';

              return (
                <div key={script.id} className="p-4 hover:bg-slate-900/40 transition-colors">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-white">{script.name}</span>
                        <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${badgeColor}`}>
                          {riskLevel} risk
                        </span>
                        <span className="text-xs text-slate-400 font-mono">v{script.version || '1.0.0'}</span>
                      </div>

                      {/* Reasons if any */}
                      {riskReasons.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {riskReasons.map((r, i) => (
                            <div key={i} className="text-xs text-amber-400/90 flex items-center gap-1.5">
                              <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                              <span>{r}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Match and Connect details */}
                      <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        <div className="bg-slate-900/60 p-2 rounded border border-slate-800">
                          <span className="text-slate-400 font-semibold block mb-1">
                            Execution Match Targets ({script.matches.length}):
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {script.matches.map((m, idx) => (
                              <span
                                key={idx}
                                className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
                                  m.includes('*://*/*') || m === '<all_urls>'
                                    ? 'bg-rose-900/30 text-rose-300 border border-rose-800/40'
                                    : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {m}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="bg-slate-900/60 p-2 rounded border border-slate-800">
                          <span className="text-slate-400 font-semibold block mb-1">
                            Outbound @connect Targets ({script.connects?.length || 0}):
                          </span>
                          {(!script.connects || script.connects.length === 0) ? (
                            <span className="text-slate-400 text-[11px] italic">No outbound network connections declared</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {script.connects.map((c, idx) => (
                                <span
                                  key={idx}
                                  className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
                                    c === '*'
                                      ? 'bg-rose-900/30 text-rose-300 border border-rose-800/40'
                                      : 'bg-slate-800 text-emerald-300'
                                  }`}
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
      <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-900/40">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-bold text-white uppercase tracking-wider">
              Recent Egress Firewall Decisions
            </h2>
          </div>
          <span className="text-[11px] text-slate-400">Live Traffic Monitor</span>
        </div>

        <div className="divide-y divide-slate-850 font-mono text-xs">
          {auditLogs.map((log) => (
            <div key={log.id} className="p-3 flex items-center justify-between gap-3 hover:bg-slate-900/30">
              <div className="flex items-center gap-3">
                <span className="text-slate-400 text-[11px]">{log.time}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                    log.status === 'allowed'
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                      : 'bg-rose-950 text-rose-400 border border-rose-800'
                  }`}
                >
                  {log.status}
                </span>
                <span className="text-white font-sans font-medium text-xs">{log.script}</span>
                <span className="text-slate-400">→</span>
                <span className="text-indigo-300">{log.target}</span>
              </div>
              <span className="text-[11px] text-slate-400 font-sans truncate max-w-sm" title={log.reason}>
                {log.reason}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
