import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_ZOOM_PROFILES,
  PageUtilityWidgets,
  clampZoomPercent,
  normalizeUrlForScope,
  removeZoomProfile,
  removeZoomRule,
  resetZoomProfilesCache,
  resolveZoomForUrl,
  upsertZoomProfile,
  upsertZoomRule,
} from '../src/utils/automation-modules/page-utilities';

describe('PageUtilityWidgets & Per-URL Zoom Profiles Engine', () => {
  const origDoc = (globalThis as any).document;
  const origWin = (globalThis as any).window;
  const origChrome = (globalThis as any).chrome;

  beforeEach(() => {
    resetZoomProfilesCache();
    PageUtilityWidgets.destroy();
  });

  afterEach(() => {
    PageUtilityWidgets.destroy();
    (globalThis as any).document = origDoc;
    (globalThis as any).window = origWin;
    (globalThis as any).chrome = origChrome;
    vi.restoreAllMocks();
  });

  it('clamps zoom percentages to safe browser range [30..300]', () => {
    expect(clampZoomPercent(10)).toBe(30);
    expect(clampZoomPercent(450)).toBe(300);
    expect(clampZoomPercent(114.6)).toBe(115);
    expect(clampZoomPercent(NaN)).toBe(100);
  });

  it('normalizes URLs accurately for domain, prefix, and exact scopes', () => {
    const raw = 'https://Docs.Example.com/guide/intro/?tab=2#section-1';
    expect(normalizeUrlForScope(raw, 'domain')).toBe('docs.example.com');
    expect(normalizeUrlForScope(raw, 'prefix')).toBe('https://docs.example.com/guide/intro');
    expect(normalizeUrlForScope(raw, 'exact')).toBe('https://docs.example.com/guide/intro/?tab=2');
  });

  it('resolves zoom rules with deterministic priority (exact > longest prefix > domain)', () => {
    let config = { profiles: [...DEFAULT_ZOOM_PROFILES], rules: [] as any[] };
    config = upsertZoomRule(config, {
      scope: 'domain',
      pattern: 'chatgpt.com',
      zoomPercent: 90,
      profileId: 'zp_comfort',
    });
    config = upsertZoomRule(config, {
      scope: 'prefix',
      pattern: 'https://chatgpt.com/g/project-a',
      zoomPercent: 115,
      profileId: 'zp_reading',
    });
    config = upsertZoomRule(config, {
      scope: 'exact',
      pattern: 'https://chatgpt.com/g/project-a/specific?view=wide',
      zoomPercent: 150,
      profileId: 'zp_large',
    });

    // Exact match wins over prefix & domain
    const exactHit = resolveZoomForUrl('https://chatgpt.com/g/project-a/specific?view=wide#top', config);
    expect(exactHit?.zoomPercent).toBe(150);
    expect(exactHit?.rule.scope).toBe('exact');
    expect(exactHit?.profile?.name).toBe('Large');

    // Prefix match wins over domain
    const prefixHit = resolveZoomForUrl('https://chatgpt.com/g/project-a/other', config);
    expect(prefixHit?.zoomPercent).toBe(115);
    expect(prefixHit?.rule.scope).toBe('prefix');

    // Domain match applies everywhere else on chatgpt.com (and subdomains)
    const domainHit = resolveZoomForUrl('https://chatgpt.com/c/new-chat', config);
    expect(domainHit?.zoomPercent).toBe(90);
    expect(domainHit?.rule.scope).toBe('domain');

    // Non-matching domain returns null
    expect(resolveZoomForUrl('https://github.com/devsarmadali/autobrow', config)).toBeNull();
  });

  it('upserts/removes rules & custom profiles while protecting built-in profiles', () => {
    let config = { profiles: [...DEFAULT_ZOOM_PROFILES], rules: [] as any[] };
    config = upsertZoomProfile(config, { name: 'Ultra Wide', zoomPercent: 75 });
    const custom = config.profiles.find((p) => p.name === 'Ultra Wide');
    expect(custom).toBeDefined();
    expect(custom?.zoomPercent).toBe(75);
    expect(custom?.isBuiltIn).toBe(false);

    // Built-in profiles cannot be deleted
    const countBefore = config.profiles.length;
    config = removeZoomProfile(config, 'zp_standard');
    expect(config.profiles.length).toBe(countBefore);

    // Custom profiles can be deleted cleanly
    config = removeZoomProfile(config, custom!.id);
    expect(config.profiles.some((p) => p.name === 'Ultra Wide')).toBe(false);

    // Upsert updates existing rule in place rather than creating duplicates
    config = upsertZoomRule(config, { scope: 'domain', pattern: 'news.ycombinator.com', zoomPercent: 110 });
    config = upsertZoomRule(config, { scope: 'domain', pattern: 'news.ycombinator.com', zoomPercent: 125 });
    expect(config.rules.length).toBe(1);
    expect(config.rules[0].zoomPercent).toBe(125);

    config = removeZoomRule(config, config.rules[0].id);
    expect(config.rules.length).toBe(0);
  });

  it('mounts tiny-icon Shadow DOM dock without innerHTML and opens zoom profile popover cleanly', async () => {
    const mkNode = (tag: string) => {
      const n: any = {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        textContent: '',
        style: { cssText: '' },
        attributes: {} as Record<string, string>,
        children: [] as any[],
        listeners: {} as Record<string, Function[]>,
        shadowRoot: null as any,
        setAttribute(k: string, v: string) {
          n.attributes[k] = v;
          if (k === 'id') n.id = v;
        },
        appendChild(c: any) {
          n.children.push(c);
          return c;
        },
        replaceChildren(...args: any[]) {
          n.children.length = 0;
          n.children.push(...args);
        },
        addEventListener(type: string, fn: Function) {
          n.listeners[type] = n.listeners[type] || [];
          n.listeners[type].push(fn);
        },
        attachShadow() {
          n.shadowRoot = mkNode('SHADOW');
          return n.shadowRoot;
        },
        remove() {
          const idx = body.children.indexOf(n);
          if (idx >= 0) body.children.splice(idx, 1);
        },
      };
      return n;
    };

    const body = mkNode('BODY');
    (globalThis as any).document = {
      body,
      createElement: (tag: string) => mkNode(tag),
      getElementById: (id: string) => body.children.find((c: any) => c.id === id) || null,
    };
    (globalThis as any).window = {
      location: { href: 'https://docs.example.com/page', reload: vi.fn() },
    };
    (globalThis as any).chrome = {
      runtime: { sendMessage: vi.fn().mockResolvedValue({ zoomFactor: 1.0 }) },
      storage: {
        local: {
          get: (_keys: any, cb: Function) => cb({}),
          set: (_items: any, cb: Function) => cb?.(),
        },
      },
    };

    await PageUtilityWidgets.configure({ hardRefresh: true, zoomProfiles: true, openZoomPopover: true });

    const host = (globalThis as any).document.getElementById('autobrow-utility-dock');
    expect(host).not.toBeNull();
    expect(host.shadowRoot).not.toBeNull();

    const serialized = JSON.stringify(host.shadowRoot.children);
    expect(serialized).toContain('autobrow-btn-hard-refresh');
    expect(serialized).toContain('autobrow-btn-zoom-profiles');
    expect(serialized).toContain('Per-URL Zoom Profiles');
    expect(serialized).toContain('100%');

    await PageUtilityWidgets.configure({ hardRefresh: false, zoomProfiles: false });
    expect((globalThis as any).document.getElementById('autobrow-utility-dock')).toBeNull();
  });
});
