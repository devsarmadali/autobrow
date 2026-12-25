/**
 * Resolves and subscribes to Autobrow's active UI theme (`light` | `dark`)
 * for Shadow DOM widgets, modals, pickers, and built-in userscript panels.
 */

export type ResolvedUiTheme = 'light' | 'dark';

export function resolveExtensionTheme(setting?: string): ResolvedUiTheme {
  if (setting === 'light') return 'light';
  if (setting === 'dark') return 'dark';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {}
  }
  return 'light';
}

export function subscribeExtensionTheme(
  onChange: (theme: ResolvedUiTheme) => void
): () => void {
  let currentSetting: string | undefined = 'system';
  let lastEmitted: ResolvedUiTheme | null = null;
  let disposed = false;

  const emit = (setting?: string) => {
    if (disposed) return;
    currentSetting = setting ?? 'system';
    const next = resolveExtensionTheme(currentSetting);
    if (next !== lastEmitted) {
      lastEmitted = next;
      onChange(next);
    }
  };

  // Emit immediate baseline so widgets never flash the wrong theme
  emit('system');

  const g = globalThis as any;
  const api = g.browser ?? g.chrome;
  if (api?.storage?.local?.get) {
    try {
      const maybePromise = api.storage.local.get(['autobrow_settings'], (res: any) => {
        if (api.runtime?.lastError) return;
        emit(res?.autobrow_settings?.theme);
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((res: any) => emit(res?.autobrow_settings?.theme))
          .catch(() => {});
      }
    } catch {}
  }

  const onStorageChanged = (changes: Record<string, any>, areaName: string) => {
    if (areaName !== 'local') return;
    if (changes?.autobrow_settings) {
      emit(changes.autobrow_settings.newValue?.theme);
    }
  };

  if (api?.storage?.onChanged?.addListener) {
    try {
      api.storage.onChanged.addListener(onStorageChanged);
    } catch {}
  }

  let mql: MediaQueryList | null = null;
  const onMediaChange = () => {
    if (!currentSetting || currentSetting === 'system') {
      emit('system');
    }
  };
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      mql = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onMediaChange);
      } else if (typeof (mql as any).addListener === 'function') {
        (mql as any).addListener(onMediaChange);
      }
    } catch {}
  }

  return () => {
    disposed = true;
    if (api?.storage?.onChanged?.removeListener) {
      try {
        api.storage.onChanged.removeListener(onStorageChanged);
      } catch {}
    }
    if (mql) {
      try {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', onMediaChange);
        } else if (typeof (mql as any).removeListener === 'function') {
          (mql as any).removeListener(onMediaChange);
        }
      } catch {}
    }
  };
}
