import { sendRuntimeMessage, storageLocalGet, storageLocalSet } from '../webext';
import { DraggableController, makeElementDraggable } from '../ui-draggable';
import { ResolvedUiTheme, resolveExtensionTheme, subscribeExtensionTheme } from '../ui-theme';

export const ZOOM_PROFILES_STORAGE_KEY = 'autobrow_zoom_profiles_v1';

export type ZoomScope = 'exact' | 'prefix' | 'domain';

export interface ZoomProfile {
  id: string;
  name: string;
  zoomPercent: number;
  isBuiltIn?: boolean;
}

export interface ZoomUrlRule {
  id: string;
  scope: ZoomScope;
  pattern: string;
  zoomPercent: number;
  profileId?: string;
  updatedAt: number;
}

export interface ZoomProfilesConfig {
  profiles: ZoomProfile[];
  rules: ZoomUrlRule[];
}

export const DEFAULT_ZOOM_PROFILES: ZoomProfile[] = [
  { id: 'zp_compact', name: 'Compact', zoomPercent: 80, isBuiltIn: true },
  { id: 'zp_comfort', name: 'Cozy', zoomPercent: 90, isBuiltIn: true },
  { id: 'zp_standard', name: 'Default', zoomPercent: 100, isBuiltIn: true },
  { id: 'zp_reading', name: 'Read', zoomPercent: 115, isBuiltIn: true },
  { id: 'zp_focus', name: 'Focus', zoomPercent: 125, isBuiltIn: true },
  { id: 'zp_large', name: 'Large', zoomPercent: 150, isBuiltIn: true },
];

let memoryZoomConfig: ZoomProfilesConfig | null = null;

export function resetZoomProfilesCache(): void {
  memoryZoomConfig = null;
}

export function clampZoomPercent(pct: number): number {
  const num = Number(pct);
  if (!Number.isFinite(num)) return 100;
  return Math.min(300, Math.max(30, Math.round(num)));
}

/**
 * Normalizes a URL into a deterministic matching pattern for the chosen rule scope.
 */
export function normalizeUrlForScope(rawUrl: string, scope: ZoomScope): string {
  try {
    const parsed = new URL(rawUrl);
    const hostname = parsed.hostname.toLowerCase();
    if (scope === 'domain') {
      return hostname;
    }
    if (scope === 'prefix') {
      const cleanPath =
        parsed.pathname.length > 1 && parsed.pathname.endsWith('/')
          ? parsed.pathname.slice(0, -1)
          : parsed.pathname;
      return `${parsed.origin.toLowerCase()}${cleanPath}`;
    }
    // exact: origin + pathname + search (ignore hash fragment)
    return `${parsed.origin.toLowerCase()}${parsed.pathname}${parsed.search}`;
  } catch {
    return String(rawUrl || '').split('#')[0].trim();
  }
}

/**
 * Resolves the highest-priority zoom rule matching a URL (`exact` > longest `prefix` > `domain`).
 */
export function resolveZoomForUrl(
  rawUrl: string,
  config: ZoomProfilesConfig
): { zoomPercent: number; rule: ZoomUrlRule; profile?: ZoomProfile } | null {
  if (!rawUrl || !config || !Array.isArray(config.rules) || config.rules.length === 0) {
    return null;
  }

  const exactCandidate = normalizeUrlForScope(rawUrl, 'exact');
  const prefixCandidate = normalizeUrlForScope(rawUrl, 'prefix');
  const domainCandidate = normalizeUrlForScope(rawUrl, 'domain');

  let matchedExact: ZoomUrlRule | null = null;
  let matchedPrefix: ZoomUrlRule | null = null;
  let matchedDomain: ZoomUrlRule | null = null;

  for (const rule of config.rules) {
    if (!rule || !rule.pattern) continue;
    const p = rule.pattern.trim().toLowerCase();
    if (rule.scope === 'exact') {
      if (exactCandidate === p) {
        matchedExact = rule;
        break;
      }
    } else if (rule.scope === 'prefix') {
      if (
        prefixCandidate === p ||
        prefixCandidate.startsWith(p.endsWith('/') ? p : `${p}/`)
      ) {
        if (!matchedPrefix || p.length > matchedPrefix.pattern.length) {
          matchedPrefix = rule;
        }
      }
    } else if (rule.scope === 'domain') {
      if (domainCandidate === p || domainCandidate.endsWith(`.${p}`)) {
        if (!matchedDomain || p.length > matchedDomain.pattern.length) {
          matchedDomain = rule;
        }
      }
    }
  }

  const winner = matchedExact || matchedPrefix || matchedDomain;
  if (!winner) return null;

  const profile = winner.profileId
    ? config.profiles.find((pr) => pr.id === winner.profileId)
    : undefined;

  return {
    zoomPercent: clampZoomPercent(profile ? profile.zoomPercent : winner.zoomPercent),
    rule: winner,
    profile,
  };
}

export function upsertZoomRule(
  config: ZoomProfilesConfig,
  input: { scope: ZoomScope; pattern: string; zoomPercent: number; profileId?: string }
): ZoomProfilesConfig {
  const cleanPattern = input.pattern.trim().toLowerCase();
  const zoomPercent = clampZoomPercent(input.zoomPercent);
  const nextRules = [...(config.rules || [])];
  const idx = nextRules.findIndex(
    (r) => r.scope === input.scope && r.pattern.trim().toLowerCase() === cleanPattern
  );

  const rule: ZoomUrlRule = {
    id: idx >= 0 ? nextRules[idx].id : `zr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    scope: input.scope,
    pattern: cleanPattern,
    zoomPercent,
    profileId: input.profileId,
    updatedAt: Date.now(),
  };

  if (idx >= 0) {
    nextRules[idx] = rule;
  } else {
    nextRules.unshift(rule);
  }

  return { profiles: [...(config.profiles || [])], rules: nextRules };
}

export function removeZoomRule(config: ZoomProfilesConfig, ruleId: string): ZoomProfilesConfig {
  return {
    profiles: [...(config.profiles || [])],
    rules: (config.rules || []).filter((r) => r.id !== ruleId),
  };
}

export function upsertZoomProfile(
  config: ZoomProfilesConfig,
  input: { id?: string; name: string; zoomPercent: number }
): ZoomProfilesConfig {
  const cleanName = input.name.trim().slice(0, 28) || 'Custom';
  const zoomPercent = clampZoomPercent(input.zoomPercent);
  const nextProfiles = [...(config.profiles || [])];
  const idx = input.id ? nextProfiles.findIndex((p) => p.id === input.id) : -1;

  if (idx >= 0) {
    nextProfiles[idx] = { ...nextProfiles[idx], name: cleanName, zoomPercent };
  } else {
    nextProfiles.push({
      id: `zp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      zoomPercent,
      isBuiltIn: false,
    });
  }

  return { profiles: nextProfiles, rules: [...(config.rules || [])] };
}

export function removeZoomProfile(config: ZoomProfilesConfig, profileId: string): ZoomProfilesConfig {
  const target = (config.profiles || []).find((p) => p.id === profileId);
  if (!target || target.isBuiltIn) {
    return config;
  }
  return {
    profiles: config.profiles.filter((p) => p.id !== profileId),
    rules: config.rules.map((r) => (r.profileId === profileId ? { ...r, profileId: undefined } : r)),
  };
}

function normalizeConfig(raw: any): ZoomProfilesConfig {
  const existingProfiles: ZoomProfile[] = Array.isArray(raw?.profiles) ? raw.profiles : [];
  const mergedProfiles =
    existingProfiles.length > 0 ? existingProfiles : DEFAULT_ZOOM_PROFILES.map((p) => ({ ...p }));
  const rules: ZoomUrlRule[] = Array.isArray(raw?.rules) ? raw.rules : [];
  return { profiles: mergedProfiles, rules };
}

export async function loadZoomProfilesConfig(): Promise<ZoomProfilesConfig> {
  const res = await storageLocalGet<Record<string, any>>([ZOOM_PROFILES_STORAGE_KEY]);
  if (res && res[ZOOM_PROFILES_STORAGE_KEY]) {
    memoryZoomConfig = normalizeConfig(res[ZOOM_PROFILES_STORAGE_KEY]);
    return memoryZoomConfig;
  }
  if (memoryZoomConfig) return memoryZoomConfig;
  memoryZoomConfig = normalizeConfig(null);
  return memoryZoomConfig;
}

export async function saveZoomProfilesConfig(config: ZoomProfilesConfig): Promise<void> {
  const normalized = normalizeConfig(config);
  memoryZoomConfig = normalized;
  await storageLocalSet({ [ZOOM_PROFILES_STORAGE_KEY]: normalized });
}

export interface UtilityWidgetsOptions {
  hardRefresh?: boolean;
  zoomProfiles?: boolean;
  openZoomPopover?: boolean;
}

function mk(tag: string, attrs?: Record<string, string>, text?: string): HTMLElement {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') el.className = v;
      else if (k === 'style' && el.style) el.style.cssText = v;
      else if (typeof el.setAttribute === 'function') el.setAttribute(k, v);
    }
  }
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

function clearNode(node: any): void {
  if (!node) return;
  if (typeof node.replaceChildren === 'function') {
    node.replaceChildren();
    return;
  }
  if (typeof node.removeChild === 'function') {
    while (node.firstChild) node.removeChild(node.firstChild);
  }
}

/**
 * Compact floating Shadow-DOM dock hosting optional tiny icon controls
 * (Hard Refresh & Per-URL Zoom Profiles Manager) with zero innerHTML.
 */
export class PageUtilityWidgets {
  private static readonly HOST_ID = 'autobrow-utility-dock';
  private static readonly POS_STORAGE_KEY = 'autobrow_pos_zoom_dock';
  private static hostEl: HTMLElement | null = null;
  private static shadowRootRef: ShadowRoot | null = null;
  private static dragController: DraggableController | null = null;
  private static unsubscribeTheme: (() => void) | null = null;
  private static currentTheme: ResolvedUiTheme = resolveExtensionTheme('system');
  private static state: {
    hardRefresh: boolean;
    zoomProfiles: boolean;
    popoverOpen: boolean;
    currentZoomPercent: number;
    selectedScope: ZoomScope;
    activeProfileId?: string;
    config: ZoomProfilesConfig;
    statusNote: string;
  } = {
    hardRefresh: false,
    zoomProfiles: false,
    popoverOpen: false,
    currentZoomPercent: 100,
    selectedScope: 'domain',
    config: { profiles: DEFAULT_ZOOM_PROFILES.map((p) => ({ ...p })), rules: [] },
    statusNote: '',
  };

  static async configure(opts: UtilityWidgetsOptions): Promise<void> {
    if (opts.hardRefresh !== undefined) this.state.hardRefresh = Boolean(opts.hardRefresh);
    if (opts.zoomProfiles !== undefined) this.state.zoomProfiles = Boolean(opts.zoomProfiles);
    if (opts.openZoomPopover) {
      this.state.zoomProfiles = true;
      this.state.popoverOpen = true;
    } else if (!this.state.hardRefresh && !this.state.zoomProfiles) {
      this.state.popoverOpen = false;
      this.destroy();
      return;
    }

    this.state.config = await loadZoomProfilesConfig();
    const matched =
      typeof window !== 'undefined' && window.location?.href
        ? resolveZoomForUrl(window.location.href, this.state.config)
        : null;

    if (!this.state.hardRefresh && !this.state.popoverOpen && !matched) {
      this.destroy();
      return;
    }

    await this.applyMatchedZoomForCurrentUrl();
    if (!this.state.hardRefresh && !this.state.popoverOpen && !resolveZoomForUrl(window.location?.href || '', this.state.config)) {
      this.destroy();
      return;
    }
    this.mountAndRender();
  }

  static async applyMatchedZoomForCurrentUrl(): Promise<void> {
    if (typeof window === 'undefined' || !window.location?.href) return;
    const cfg = await loadZoomProfilesConfig();
    this.state.config = cfg;

    const match = resolveZoomForUrl(window.location.href, cfg);
    if (match) {
      this.state.currentZoomPercent = match.zoomPercent;
      this.state.activeProfileId = match.profile?.id;
      this.state.selectedScope = match.rule.scope;
      await sendRuntimeMessage({ type: 'SET_TAB_ZOOM', zoomFactor: match.zoomPercent / 100 });
    } else {
      const current = await sendRuntimeMessage<{ zoomFactor?: number | null }>({ type: 'GET_TAB_ZOOM' });
      if (typeof current?.zoomFactor === 'number') {
        this.state.currentZoomPercent = clampZoomPercent(current.zoomFactor * 100);
      } else {
        this.state.currentZoomPercent = 100;
      }
      this.state.activeProfileId = undefined;
      if (!this.state.hardRefresh && !this.state.popoverOpen) {
        this.destroy();
        return;
      }
    }
    if (this.hostEl) {
      this.render();
    }
  }

  private static async applyZoomPercent(pct: number, profileId?: string): Promise<void> {
    const clamped = clampZoomPercent(pct);
    this.state.currentZoomPercent = clamped;
    this.state.activeProfileId = profileId;
    const ok = await sendRuntimeMessage({ type: 'SET_TAB_ZOOM', zoomFactor: clamped / 100 });
    if (!ok && typeof document !== 'undefined' && document.documentElement) {
      (document.documentElement.style as any).zoom = `${clamped}%`;
    }
    this.render();
  }

  private static async handleHardRefresh(clearOriginCaches: boolean): Promise<void> {
    if (clearOriginCaches && typeof window !== 'undefined' && (window as any).caches?.keys) {
      try {
        const keys: string[] = await (window as any).caches.keys();
        await Promise.all(keys.map((k) => (window as any).caches.delete(k)));
      } catch {}
    }
    const res = await sendRuntimeMessage({ type: 'HARD_REFRESH_TAB' });
    if (!res && typeof window !== 'undefined' && window.location?.reload) {
      window.location.reload();
    }
  }

  private static mountAndRender(): void {
    if (typeof document === 'undefined' || !document.body) return;

    const existing = document.getElementById(this.HOST_ID);
    if (existing && this.hostEl === existing && this.shadowRootRef) {
      this.render();
      return;
    }
    if (existing) {
      try {
        existing.remove();
      } catch {}
    }

    const host = document.createElement('div');
    host.id = this.HOST_ID;
    host.style.cssText =
      'position:fixed;bottom:16px;right:16px;z-index:2147483645;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;';

    this.hostEl = host;
    this.shadowRootRef = host.attachShadow({ mode: 'open' });
    document.body.appendChild(host);

    if (!this.unsubscribeTheme) {
      this.unsubscribeTheme = subscribeExtensionTheme((theme) => {
        this.currentTheme = theme;
        if (this.hostEl && this.shadowRootRef) {
          this.render();
        }
      });
    }
    this.render();
  }

  private static render(): void {
    const sr = this.shadowRootRef as any;
    if (!sr || typeof sr.appendChild !== 'function') return;

    this.dragController?.destroy();
    this.dragController = null;
    clearNode(sr);

    const isDark = this.currentTheme === 'dark';
    const styleEl = document.createElement('style');
    styleEl.textContent = `
      :host { all: initial; }
      * { box-sizing: border-box; font-family: "Segoe UI Variable", "Segoe UI", Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
      .wrap {
        --bg: ${isDark ? '#0f172a' : '#ffffff'};
        --surface: ${isDark ? '#1e293b' : '#f8fafc'};
        --surface-hover: ${isDark ? '#334155' : '#eef2f7'};
        --border: ${isDark ? '#334155' : '#e2e8f0'};
        --border-strong: ${isDark ? '#475569' : '#cbd5e1'};
        --text: ${isDark ? '#f8fafc' : '#0f172a'};
        --text-2: ${isDark ? '#cbd5e1' : '#334155'};
        --muted: ${isDark ? '#94a3b8' : '#64748b'};
        --accent: #4f46e5;
        --accent-hover: #4338ca;
        --accent-soft: ${isDark ? 'rgba(99, 102, 241, 0.22)' : '#eef2ff'};
        --accent-text: ${isDark ? '#c7d2fe' : '#4338ca'};
        --code-bg: ${isDark ? '#020617' : '#f1f5f9'};
        --dock-bg: ${isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.96)'};
        --ok: ${isDark ? '#34d399' : '#047857'};
        --ok-bg: ${isDark ? 'rgba(16, 185, 129, 0.16)' : '#ecfdf5'};
        --danger: ${isDark ? '#fca5a5' : '#be123c'};
        --danger-bg: ${isDark ? 'rgba(244, 63, 94, 0.16)' : '#fff1f2'};
        --shadow: ${isDark ? '0 22px 46px -12px rgba(0, 0, 0, 0.72)' : '0 20px 44px -12px rgba(15, 23, 42, 0.22), 0 2px 8px rgba(15, 23, 42, 0.08)'};

        display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
      }
      .dock {
        display: inline-flex; align-items: center; gap: 4px; padding: 4px 5px;
        background: var(--dock-bg); backdrop-filter: blur(10px);
        border: 1px solid var(--border-strong); border-radius: 9999px;
        box-shadow: var(--shadow);
        opacity: 0.9; transition: opacity 0.16s ease, border-color 0.16s ease;
        user-select: none;
      }
      .dock:hover, .dock.open { opacity: 1; border-color: var(--accent); }
      .grip {
        display: inline-flex; align-items: center; justify-content: center;
        color: var(--muted); font-size: 12px; line-height: 1; letter-spacing: -1px;
        padding: 0 3px; cursor: grab; user-select: none;
      }
      .icon-btn {
        height: 28px; min-width: 28px; padding: 0 10px; border: 1px solid transparent; border-radius: 9999px;
        background: var(--surface); color: var(--text); cursor: pointer;
        display: inline-flex; align-items: center; justify-content: center; gap: 5px;
        font-size: 12px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums;
        transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
      }
      .icon-btn:hover { background: var(--accent); color: #ffffff; }
      .icon-btn:active { transform: scale(0.96); }
      .icon-btn.active { background: var(--accent); color: #ffffff; }
      @keyframes ab-pop-in {
        from { opacity: 0; transform: translateY(6px) scale(0.98); }
        to { opacity: 1; transform: none; }
      }
      .pop {
        width: 300px; max-width: calc(100vw - 24px);
        background: ${isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)'};
        backdrop-filter: blur(12px);
        color: var(--text);
        border: 1px solid var(--border-strong); border-radius: 14px; padding: 14px;
        box-shadow: var(--shadow); font-size: 12px; line-height: 1.45;
        display: flex; flex-direction: column; gap: 11px;
        animation: ab-pop-in 180ms cubic-bezier(.22, 1, .36, 1);
      }
      .pop-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        font-weight: 700; font-size: 13px; color: var(--text);
        padding-bottom: 8px; border-bottom: 1px solid var(--border);
        cursor: grab; user-select: none;
      }
      .pop-title { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
      .close-x {
        background: transparent; border: 0; color: var(--muted); cursor: pointer;
        width: 24px; height: 24px; border-radius: 7px; font-size: 15px; line-height: 1;
        display: inline-flex; align-items: center; justify-content: center;
      }
      .close-x:hover { background: var(--danger-bg); color: var(--danger); }
      .row { display: flex; align-items: center; gap: 6px; }
      .stepper-card {
        display: flex; flex-direction: column; gap: 9px;
        background: var(--surface); border: 1px solid var(--border);
        border-radius: 11px; padding: 10px 11px;
      }
      .stepper { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .step-btn {
        background: var(--bg); border: 1px solid var(--border-strong); color: var(--text);
        width: 32px; height: 32px; border-radius: 8px; cursor: pointer;
        font-weight: 700; font-size: 16px; line-height: 1;
        display: inline-flex; align-items: center; justify-content: center;
        transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.1s ease;
      }
      .step-btn:hover { background: var(--accent); border-color: var(--accent); color: #ffffff; }
      .step-btn:active { transform: scale(0.94); }
      .zoom-input-wrap {
        display: inline-flex; align-items: center; gap: 2px;
        background: var(--bg); border: 1px solid var(--border-strong); border-radius: 8px;
        padding: 0 8px; height: 32px;
      }
      .zoom-num {
        width: 48px; border: 0; background: transparent; color: var(--accent-text);
        font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
        font-weight: 800; font-size: 16px; text-align: right; outline: none;
        font-variant-numeric: tabular-nums;
      }
      .zoom-pct-sign {
        font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
        font-weight: 700; font-size: 13px; color: var(--muted);
      }
      .slider-wrap { display: flex; flex-direction: column; gap: 4px; }
      input[type="range"] {
        -webkit-appearance: none; appearance: none; width: 100%; height: 6px;
        border-radius: 999px; background: var(--border-strong); outline: none; cursor: pointer;
      }
      input[type="range"]::-webkit-slider-thumb {
        -webkit-appearance: none; appearance: none; width: 16px; height: 16px;
        border-radius: 50%; background: var(--accent); border: 2px solid var(--bg);
        box-shadow: 0 1px 4px rgba(15, 23, 42, 0.3); cursor: pointer;
        transition: transform 0.12s ease, box-shadow 0.12s ease;
      }
      input[type="range"]::-webkit-slider-thumb:hover {
        transform: scale(1.1); box-shadow: 0 0 0 4px var(--accent-soft);
      }
      input[type="range"]::-moz-range-track {
        height: 6px; border-radius: 999px; background: var(--border-strong);
      }
      input[type="range"]::-moz-range-thumb {
        width: 16px; height: 16px; border-radius: 50%; background: var(--accent);
        border: 2px solid var(--bg); box-shadow: 0 1px 4px rgba(15, 23, 42, 0.3); cursor: pointer;
      }
      .slider-ticks {
        display: flex; justify-content: space-between; font-size: 10.5px;
        color: var(--muted); font-family: ui-monospace, Consolas, monospace; font-weight: 600;
      }
      .seg-group {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;
        background: var(--surface); border: 1px solid var(--border);
        border-radius: 9px; padding: 3px;
      }
      .seg-btn {
        padding: 5px 6px; border-radius: 6px; border: 0;
        background: transparent; color: var(--text-2);
        font-size: 11.5px; font-weight: 600; cursor: pointer;
        transition: background 0.14s ease, color 0.14s ease;
      }
      .seg-btn:hover { color: var(--text); }
      .seg-btn.on { background: var(--accent); color: #ffffff; }
      .pattern-preview {
        background: var(--code-bg); border: 1px solid var(--border); border-radius: 8px;
        padding: 6px 9px; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
        font-size: 11.5px; color: var(--text-2);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .primary-btn {
        flex: 1; background: var(--accent); color: #ffffff; border: 0; border-radius: 9px;
        height: 34px; padding: 0 12px; font-size: 12px; font-weight: 700; cursor: pointer;
        transition: background 0.14s ease, transform 0.1s ease;
      }
      .primary-btn:hover { background: var(--accent-hover); }
      .primary-btn:active { transform: scale(0.97); }
      .sec-btn {
        background: var(--bg); color: var(--text-2); border: 1px solid var(--border-strong);
        border-radius: 8px; height: 32px; padding: 0 10px; font-size: 11.5px; font-weight: 600;
        cursor: pointer; white-space: nowrap;
        transition: background 0.14s ease, color 0.14s ease, transform 0.1s ease;
      }
      .sec-btn:hover { background: var(--surface-hover); color: var(--text); }
      .sec-btn:active { transform: scale(0.96); }
      .sec-btn.sm { height: 24px; padding: 0 7px; font-size: 11px; border-radius: 6px; }
      @media (prefers-reduced-motion: reduce) {
        .pop, .dock, .icon-btn, .step-btn, .primary-btn, .sec-btn, input[type="range"]::-webkit-slider-thumb {
          animation: none !important; transition: none !important;
        }
      }
      .section-lbl { font-size: 11px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
      .rules-list { max-height: 118px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
      .rule-item {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 5px 8px;
      }
      .rule-pat {
        flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: var(--text-2);
      }
      .note {
        font-size: 11.5px; color: var(--ok); background: var(--ok-bg);
        border-radius: 8px; padding: 6px 9px; font-weight: 600;
      }
    `;
    sr.appendChild(styleEl);

    const wrap = mk('div', { className: 'wrap' });
    let popHeadForDrag: HTMLElement | null = null;

    // Popover when Zoom popover is open
    if (this.state.zoomProfiles && this.state.popoverOpen) {
      const currentHref = typeof window !== 'undefined' && window.location?.href ? window.location.href : 'https://example.com/';
      const activeMatch = resolveZoomForUrl(currentHref, this.state.config);
      const currentPattern = normalizeUrlForScope(currentHref, this.state.selectedScope);

      const pop = mk('div', { className: 'pop', id: 'autobrow-zoom-popover' });

      const head = mk('div', { className: 'pop-head', title: 'Drag to move · Double-click to reset position' });
      popHeadForDrag = head;
      const titleGroup = mk('span', { className: 'pop-title' });
      titleGroup.appendChild(mk('span', { className: 'grip' }, '⋮⋮'));
      titleGroup.appendChild(mk('span', undefined, 'Per-URL Zoom Profiles'));
      head.appendChild(titleGroup);
      const closeBtn = mk('button', { type: 'button', className: 'close-x', title: 'Close' }, '×');
      closeBtn.addEventListener('click', () => {
        this.state.popoverOpen = false;
        if (
          !this.state.hardRefresh &&
          !resolveZoomForUrl(window.location?.href || '', this.state.config)
        ) {
          this.destroy();
          return;
        }
        this.render();
      });
      head.appendChild(closeBtn);
      pop.appendChild(head);

      // Custom zoom stepper card (user sets exact percentage directly — no preset badges)
      const stepperCard = mk('div', { className: 'stepper-card' });
      const stepper = mk('div', { className: 'stepper' });
      const btnMinus = mk('button', { type: 'button', className: 'step-btn', title: 'Zoom out 5%' }, '−');
      btnMinus.addEventListener('click', () => this.applyZoomPercent(this.state.currentZoomPercent - 5));

      const zoomInputWrap = mk('div', { className: 'zoom-input-wrap' });
      const zoomInput = mk('input', {
        type: 'number',
        min: '30',
        max: '300',
        step: '5',
        className: 'zoom-num',
        id: 'autobrow-zoom-readout',
        value: String(this.state.currentZoomPercent),
        'aria-label': 'Zoom percentage',
      }) as HTMLInputElement;
      zoomInput.addEventListener('change', () => {
        this.applyZoomPercent(parseInt(zoomInput.value, 10) || 100);
      });
      zoomInput.addEventListener('keydown', (ev: KeyboardEvent) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          this.applyZoomPercent(parseInt(zoomInput.value, 10) || 100);
        }
      });
      zoomInputWrap.appendChild(zoomInput);
      zoomInputWrap.appendChild(mk('span', { className: 'zoom-pct-sign' }, '%'));

      const btnPlus = mk('button', { type: 'button', className: 'step-btn', title: 'Zoom in 5%' }, '+');
      btnPlus.addEventListener('click', () => this.applyZoomPercent(this.state.currentZoomPercent + 5));
      const btnReset = mk('button', { type: 'button', className: 'sec-btn', title: 'Reset to 100%' }, '100%');
      btnReset.addEventListener('click', () => this.applyZoomPercent(100));
      stepper.appendChild(btnMinus);
      stepper.appendChild(zoomInputWrap);
      stepper.appendChild(btnPlus);
      stepper.appendChild(btnReset);
      stepperCard.appendChild(stepper);

      // Range slider with live readout & scale labels
      const sliderWrap = mk('div', { className: 'slider-wrap' });
      const slider = mk('input', {
        type: 'range',
        min: '50',
        max: '200',
        step: '5',
        value: String(Math.min(200, Math.max(50, this.state.currentZoomPercent))),
        style: 'width:100%; accent-color:#4f46e5; cursor:pointer; height:6px;',
      }) as HTMLInputElement;
      slider.addEventListener('input', () => {
        zoomInput.value = slider.value;
      });
      slider.addEventListener('change', () => {
        this.applyZoomPercent(parseInt(slider.value, 10) || 100);
      });
      const ticks = mk('div', { className: 'slider-ticks' });
      ticks.appendChild(mk('span', undefined, '50%'));
      ticks.appendChild(mk('span', undefined, '100%'));
      ticks.appendChild(mk('span', undefined, '150%'));
      ticks.appendChild(mk('span', undefined, '200%'));
      sliderWrap.appendChild(slider);
      sliderWrap.appendChild(ticks);
      stepperCard.appendChild(sliderWrap);
      pop.appendChild(stepperCard);

      // Scope selector (Domain / URL Prefix / Exact URL)
      const scopeRow = mk('div', { className: 'seg-group' });
      const scopes: Array<{ id: ZoomScope; label: string }> = [
        { id: 'domain', label: 'Domain' },
        { id: 'prefix', label: 'URL Prefix' },
        { id: 'exact', label: 'Exact URL' },
      ];
      for (const sc of scopes) {
        const seg = mk(
          'button',
          { type: 'button', className: `seg-btn${this.state.selectedScope === sc.id ? ' on' : ''}` },
          sc.label
        );
        seg.addEventListener('click', () => {
          this.state.selectedScope = sc.id;
          this.render();
        });
        scopeRow.appendChild(seg);
      }
      pop.appendChild(scopeRow);
      pop.appendChild(mk('div', { className: 'pattern-preview', title: currentPattern }, currentPattern));

      // Save for URL / Clear Rule buttons
      const saveRow = mk('div', { className: 'row' });
      const saveUrlBtn = mk(
        'button',
        { type: 'button', className: 'primary-btn', id: 'autobrow-save-zoom-rule' },
        `Save ${this.state.currentZoomPercent}% for URL`
      );
      saveUrlBtn.addEventListener('click', async () => {
        this.state.config = upsertZoomRule(this.state.config, {
          scope: this.state.selectedScope,
          pattern: currentPattern,
          zoomPercent: this.state.currentZoomPercent,
        });
        await saveZoomProfilesConfig(this.state.config);
        this.state.activeProfileId = undefined;
        this.state.statusNote = `Saved ${this.state.currentZoomPercent}% (${this.state.selectedScope})`;
        await this.applyZoomPercent(this.state.currentZoomPercent);
      });
      saveRow.appendChild(saveUrlBtn);

      if (activeMatch) {
        const clearBtn = mk('button', { type: 'button', className: 'sec-btn', title: 'Remove matched URL rule' }, 'Clear');
        clearBtn.addEventListener('click', async () => {
          this.state.config = removeZoomRule(this.state.config, activeMatch.rule.id);
          await saveZoomProfilesConfig(this.state.config);
          await sendRuntimeMessage({ type: 'SET_TAB_ZOOM', zoomFactor: 1.0 });
          this.state.currentZoomPercent = 100;
          this.state.activeProfileId = undefined;
          if (!this.state.hardRefresh) {
            this.destroy();
            return;
          }
          this.state.statusNote = 'Cleared URL rule';
          this.render();
        });
        saveRow.appendChild(clearBtn);
      }
      pop.appendChild(saveRow);

      // Saved per-URL rules list
      if (this.state.config.rules.length > 0) {
        pop.appendChild(
          mk('div', { className: 'section-lbl' }, `Saved URL Rules (${this.state.config.rules.length})`)
        );
        const listEl = mk('div', { className: 'rules-list' });
        for (const r of this.state.config.rules.slice(0, 15)) {
          const item = mk('div', { className: 'rule-item' });
          item.appendChild(mk('span', { className: 'rule-pat', title: `${r.scope}: ${r.pattern}` }, `[${r.scope}] ${r.pattern}`));
          const pctBtn = mk('button', { type: 'button', className: 'sec-btn sm' }, `${r.zoomPercent}%`);
          pctBtn.addEventListener('click', () => this.applyZoomPercent(r.zoomPercent));
          const delBtn = mk('button', { type: 'button', className: 'close-x', title: 'Delete rule' }, '×');
          delBtn.addEventListener('click', async () => {
            this.state.config = removeZoomRule(this.state.config, r.id);
            await saveZoomProfilesConfig(this.state.config);
            if (
              !this.state.hardRefresh &&
              !this.state.popoverOpen &&
              !resolveZoomForUrl(window.location?.href || '', this.state.config)
            ) {
              this.destroy();
              return;
            }
            this.state.statusNote = `Deleted rule for ${r.pattern}`;
            this.render();
          });
          item.appendChild(pctBtn);
          item.appendChild(delBtn);
          listEl.appendChild(item);
        }
        pop.appendChild(listEl);
      }

      if (this.state.statusNote) {
        pop.appendChild(mk('div', { className: 'note' }, this.state.statusNote));
      }

      wrap.appendChild(pop);
    }

    // Floating dock pill (sleek percentage-only badge — no preset names)
    const dock = mk('div', { className: `dock${this.state.popoverOpen ? ' open' : ''}` });
    dock.appendChild(mk('span', { className: 'grip', title: 'Drag to move · Double-click to reset position' }, '⋮⋮'));

    if (this.state.hardRefresh) {
      const btnRefresh = mk(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          id: 'autobrow-btn-hard-refresh',
          title: 'Hard Refresh (bypass cache) · Shift+Click to clear site caches too',
        },
        '⟳'
      );
      btnRefresh.addEventListener('click', (e: MouseEvent) => {
        this.handleHardRefresh(Boolean(e.shiftKey));
      });
      dock.appendChild(btnRefresh);
    }

    if (this.state.zoomProfiles) {
      const badgeLabel = `${this.state.currentZoomPercent}%`;
      const btnZoom = mk(
        'button',
        {
          type: 'button',
          className: `icon-btn${this.state.popoverOpen ? ' active' : ''}`,
          id: 'autobrow-btn-zoom-profiles',
          title: 'Per-URL Zoom',
        },
        `🔍 ${badgeLabel}`
      );
      btnZoom.addEventListener('click', () => {
        if (this.dragController?.wasRecentlyDragged()) return;
        this.state.popoverOpen = !this.state.popoverOpen;
        this.state.statusNote = '';
        if (
          !this.state.popoverOpen &&
          !this.state.hardRefresh &&
          !resolveZoomForUrl(window.location?.href || '', this.state.config)
        ) {
          this.destroy();
          return;
        }
        this.render();
      });
      dock.appendChild(btnZoom);
    }

    wrap.appendChild(dock);
    sr.appendChild(wrap);

    if (this.hostEl) {
      const handle = popHeadForDrag || dock;
      this.dragController = makeElementDraggable({
        target: this.hostEl,
        handle,
        storageKey: this.POS_STORAGE_KEY,
        preferBottomAnchor: true,
      });
      this.dragController.clampToViewport();
    }
  }

  static destroy(): void {
    this.dragController?.destroy();
    this.dragController = null;
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
    if (this.hostEl) {
      try {
        this.hostEl.remove();
      } catch {}
      this.hostEl = null;
      this.shadowRootRef = null;
    }
    this.state.popoverOpen = false;
  }
}
