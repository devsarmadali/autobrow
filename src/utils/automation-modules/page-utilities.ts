import { sendRuntimeMessage, storageLocalGet, storageLocalSet } from '../webext';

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
  private static hostEl: HTMLElement | null = null;
  private static shadowRootRef: ShadowRoot | null = null;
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
      'position:fixed;bottom:14px;right:14px;z-index:2147483645;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;';

    this.hostEl = host;
    this.shadowRootRef = host.attachShadow({ mode: 'open' });
    document.body.appendChild(host);
    this.render();
  }

  private static render(): void {
    const sr = this.shadowRootRef as any;
    if (!sr || typeof sr.appendChild !== 'function') return;

    clearNode(sr);

    const styleEl = document.createElement('style');
    styleEl.textContent = `
      * { box-sizing: border-box; font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
      .wrap { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
      .dock {
        display: inline-flex; align-items: center; gap: 4px; padding: 4px;
        background: rgba(15, 23, 42, 0.88); backdrop-filter: blur(8px);
        border: 1px solid rgba(148, 163, 184, 0.28); border-radius: 9999px;
        box-shadow: 0 8px 20px -4px rgba(0, 0, 0, 0.45);
        opacity: 0.62; transition: opacity 0.16s ease, transform 0.16s ease;
      }
      .dock:hover, .dock.open { opacity: 1; }
      .icon-btn {
        height: 24px; min-width: 24px; padding: 0 6px; border: none; border-radius: 9999px;
        background: rgba(30, 41, 59, 0.9); color: #e2e8f0; cursor: pointer;
        display: inline-flex; align-items: center; justify-content: center; gap: 4px;
        font-size: 11px; font-weight: 600; line-height: 1; transition: background 0.15s ease, color 0.15s ease;
      }
      .icon-btn:hover { background: #4f46e5; color: #ffffff; }
      .icon-btn.active { background: #4f46e5; color: #ffffff; }
      .pop {
        width: 274px; background: #0f172a; color: #f8fafc;
        border: 1px solid #334155; border-radius: 12px; padding: 10px;
        box-shadow: 0 20px 40px -10px rgba(0, 0, 0, 0.65); font-size: 11px;
        display: flex; flex-direction: column; gap: 8px;
      }
      .pop-head { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 12px; }
      .close-x { background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 13px; padding: 0 4px; }
      .close-x:hover { color: #ffffff; }
      .row { display: flex; align-items: center; gap: 5px; }
      .stepper {
        display: flex; align-items: center; justify-content: space-between;
        background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 4px 6px;
      }
      .step-btn {
        background: #334155; border: none; color: #f8fafc; width: 22px; height: 22px;
        border-radius: 6px; cursor: pointer; font-weight: 700; font-size: 12px;
      }
      .step-btn:hover { background: #4f46e5; }
      .zoom-val { font-family: ui-monospace, monospace; font-weight: 700; font-size: 13px; color: #a5b4fc; }
      .chips { display: flex; flex-wrap: wrap; gap: 4px; }
      .chip {
        display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px;
        border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #cbd5e1;
        font-size: 10px; font-weight: 600; cursor: pointer;
      }
      .chip:hover { border-color: #6366f1; color: #ffffff; }
      .chip.on { background: #4f46e5; border-color: #6366f1; color: #ffffff; }
      .chip-del { color: #fca5a5; margin-left: 2px; font-weight: 700; }
      .seg-btn {
        flex: 1; padding: 4px 5px; border-radius: 6px; border: 1px solid #334155;
        background: #1e293b; color: #94a3b8; font-size: 10px; font-weight: 600; cursor: pointer;
      }
      .seg-btn.on { background: rgba(99, 102, 241, 0.25); border-color: #6366f1; color: #e0e7ff; }
      .pattern-preview {
        background: #020617; border: 1px solid #1e293b; border-radius: 6px; padding: 4px 6px;
        font-family: ui-monospace, monospace; font-size: 10px; color: #94a3b8;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .primary-btn {
        flex: 1; background: #4f46e5; color: #ffffff; border: none; border-radius: 6px;
        padding: 5px 8px; font-size: 11px; font-weight: 600; cursor: pointer;
      }
      .primary-btn:hover { background: #4338ca; }
      .sec-btn {
        background: #1e293b; color: #cbd5e1; border: 1px solid #334155; border-radius: 6px;
        padding: 4px 7px; font-size: 10px; font-weight: 600; cursor: pointer;
      }
      .sec-btn:hover { border-color: #64748b; color: #ffffff; }
      .txt-in {
        flex: 1; background: #020617; color: #f8fafc; border: 1px solid #334155;
        border-radius: 6px; padding: 4px 6px; font-size: 11px; min-width: 0;
      }
      .rules-list { max-height: 96px; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
      .rule-item {
        display: flex; align-items: center; justify-content: space-between; gap: 4px;
        background: #131c31; border: 1px solid #1e293b; border-radius: 6px; padding: 3px 6px;
      }
      .rule-pat { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, monospace; font-size: 10px; color: #cbd5e1; }
      .note { font-size: 10px; color: #34d399; font-weight: 600; }
    `;
    sr.appendChild(styleEl);

    const wrap = mk('div', { className: 'wrap' });

    // Popover when Zoom Profiles panel is open
    if (this.state.zoomProfiles && this.state.popoverOpen) {
      const currentHref = typeof window !== 'undefined' && window.location?.href ? window.location.href : 'https://example.com/';
      const activeMatch = resolveZoomForUrl(currentHref, this.state.config);
      const currentPattern = normalizeUrlForScope(currentHref, this.state.selectedScope);

      const pop = mk('div', { className: 'pop', id: 'autobrow-zoom-popover' });

      const head = mk('div', { className: 'pop-head' });
      head.appendChild(mk('span', undefined, '🔍 Per-URL Zoom Profiles'));
      const closeBtn = mk('button', { type: 'button', className: 'close-x', title: 'Close' }, '✕');
      closeBtn.addEventListener('click', () => {
        this.state.popoverOpen = false;
        this.render();
      });
      head.appendChild(closeBtn);
      pop.appendChild(head);

      // Stepper row (- / 100% / + / Reset)
      const stepper = mk('div', { className: 'stepper' });
      const btnMinus = mk('button', { type: 'button', className: 'step-btn', title: 'Zoom out 5%' }, '−');
      btnMinus.addEventListener('click', () => this.applyZoomPercent(this.state.currentZoomPercent - 5));
      const valSpan = mk('span', { className: 'zoom-val', id: 'autobrow-zoom-readout' }, `${this.state.currentZoomPercent}%`);
      const btnPlus = mk('button', { type: 'button', className: 'step-btn', title: 'Zoom in 5%' }, '+');
      btnPlus.addEventListener('click', () => this.applyZoomPercent(this.state.currentZoomPercent + 5));
      const btnReset = mk('button', { type: 'button', className: 'sec-btn', title: 'Reset to 100%' }, '100%');
      btnReset.addEventListener('click', () => this.applyZoomPercent(100, 'zp_standard'));
      stepper.appendChild(btnMinus);
      stepper.appendChild(valSpan);
      stepper.appendChild(btnPlus);
      stepper.appendChild(btnReset);
      pop.appendChild(stepper);

      // Range slider
      const slider = mk('input', {
        type: 'range',
        min: '50',
        max: '200',
        step: '5',
        value: String(Math.min(200, Math.max(50, this.state.currentZoomPercent))),
        style: 'width:100%; accent-color:#6366f1; cursor:pointer;',
      }) as HTMLInputElement;
      slider.addEventListener('change', () => {
        this.applyZoomPercent(parseInt(slider.value, 10) || 100);
      });
      pop.appendChild(slider);

      // Profile chips
      const chipsWrap = mk('div', { className: 'chips' });
      for (const prof of this.state.config.profiles) {
        const isOn = this.state.activeProfileId
          ? this.state.activeProfileId === prof.id
          : this.state.currentZoomPercent === prof.zoomPercent;
        const chip = mk('button', {
          type: 'button',
          className: `chip${isOn ? ' on' : ''}`,
          title: `Apply "${prof.name}" (${prof.zoomPercent}%)`,
        });
        chip.appendChild(mk('span', undefined, `${prof.name} ${prof.zoomPercent}%`));
        chip.addEventListener('click', () => this.applyZoomPercent(prof.zoomPercent, prof.id));
        if (!prof.isBuiltIn) {
          const del = mk('span', { className: 'chip-del', title: 'Delete custom profile' }, '×');
          del.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            this.state.config = removeZoomProfile(this.state.config, prof.id);
            await saveZoomProfilesConfig(this.state.config);
            this.state.statusNote = `Removed profile "${prof.name}"`;
            this.render();
          });
          chip.appendChild(del);
        }
        chipsWrap.appendChild(chip);
      }
      pop.appendChild(chipsWrap);

      // Scope selector (Domain / Prefix / Exact URL)
      const scopeRow = mk('div', { className: 'row' });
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
          profileId: this.state.activeProfileId,
        });
        await saveZoomProfilesConfig(this.state.config);
        this.state.statusNote = `Saved ${this.state.currentZoomPercent}% (${this.state.selectedScope})`;
        await this.applyZoomPercent(this.state.currentZoomPercent, this.state.activeProfileId);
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

      // Save new reusable named profile row
      const newProfRow = mk('div', { className: 'row' });
      const profInput = mk('input', {
        type: 'text',
        className: 'txt-in',
        placeholder: 'New profile name (e.g. Docs)',
      }) as HTMLInputElement;
      const addProfBtn = mk('button', { type: 'button', className: 'sec-btn' }, '+ Profile');
      addProfBtn.addEventListener('click', async () => {
        const label = profInput.value.trim();
        if (!label) return;
        this.state.config = upsertZoomProfile(this.state.config, {
          name: label,
          zoomPercent: this.state.currentZoomPercent,
        });
        await saveZoomProfilesConfig(this.state.config);
        this.state.statusNote = `Saved profile "${label}" (${this.state.currentZoomPercent}%)`;
        this.render();
      });
      newProfRow.appendChild(profInput);
      newProfRow.appendChild(addProfBtn);
      pop.appendChild(newProfRow);

      // Saved per-URL rules list
      if (this.state.config.rules.length > 0) {
        pop.appendChild(
          mk('div', { style: 'font-size:10px;color:#94a3b8;font-weight:600;' }, `Saved URL Rules (${this.state.config.rules.length})`)
        );
        const listEl = mk('div', { className: 'rules-list' });
        for (const r of this.state.config.rules.slice(0, 15)) {
          const item = mk('div', { className: 'rule-item' });
          item.appendChild(mk('span', { className: 'rule-pat', title: `${r.scope}: ${r.pattern}` }, `[${r.scope}] ${r.pattern}`));
          const pctBtn = mk('button', { type: 'button', className: 'sec-btn', style: 'padding:2px 5px;' }, `${r.zoomPercent}%`);
          pctBtn.addEventListener('click', () => this.applyZoomPercent(r.zoomPercent, r.profileId));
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

    // Floating tiny-icon dock pill
    const dock = mk('div', { className: `dock${this.state.popoverOpen ? ' open' : ''}` });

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
      const activeProf = this.state.activeProfileId
        ? this.state.config.profiles.find((p) => p.id === this.state.activeProfileId)
        : undefined;
      const badgeLabel = activeProf ? `${activeProf.name} ${this.state.currentZoomPercent}%` : `${this.state.currentZoomPercent}%`;
      const btnZoom = mk(
        'button',
        {
          type: 'button',
          className: `icon-btn${this.state.popoverOpen ? ' active' : ''}`,
          id: 'autobrow-btn-zoom-profiles',
          title: 'Per-URL Zoom Profiles',
        },
        `🔍 ${badgeLabel}`
      );
      btnZoom.addEventListener('click', () => {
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
  }

  static destroy(): void {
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
