/**
 * Autobrow - Background Execution & Tab Keep-Alive Engine
 * Prevents Chromium from throttling timers, freezing DOM updates, or discarding background tabs
 * when the user switches tabs, minimizes the browser window, or focuses another application.
 *
 * Runs 100% locally inside the webpage without requiring constant service worker connection.
 */

export class BackgroundKeepAliveEngine {
  private static isEngaged: boolean = false;
  private static audioContext: any = null;
  private static audioElement: HTMLAudioElement | null = null;
  private static heartbeatInterval: any = null;
  private static visibilityPatched: boolean = false;
  private static listenersAttached: boolean = false;
  private static originalVisibilityStateGetter: any = null;
  private static originalHiddenGetter: any = null;
  private static originalHasFocus: any = null;
  private static worker: any = null;
  private static workerCallbacks: Map<number, () => void> = new Map();
  private static workerReqId: number = 0;
  private static port: any = null;

  /**
   * Engages anti-throttling keep-alive:
   * 1. Media Keep-Alive: Promotes tab to active media priority (disables Chrome background timer throttling & tab discard).
   * 2. Visibility Spoofing: Masks document.visibilityState to 'visible' and document.hidden to false across Isolated & Main worlds.
   * 3. Focus Masking: Sets document.hasFocus() to return true.
   * 4. Web Worker Timers: Ensures countdowns and sleep never freeze when minimized.
   * 5. Extension Port Keep-Alive: Connects to background service worker preventing service worker suspension.
   */
  public static engage(): void {
    if (this.isEngaged) return;
    this.isEngaged = true;

    // 1. Visibility & Focus Masking
    this.patchVisibilityAndFocus();

    // 2. Audio Keep-Alive (exempts tab from Chromium timer throttling)
    this.startAudioKeepAlive();

    // 3. Audio Context Guard
    this.startHeartbeat();

    // 4. Background service worker port connection for overnight resilience
    this.connectBackgroundPort();
  }

  /**
   * Releases background keep-alive when automation finishes or is stopped
   */
  public static release(): void {
    if (!this.isEngaged) return;
    this.isEngaged = false;

    // Disconnect port
    if (this.port) {
      try {
        this.port.disconnect();
      } catch {}
      this.port = null;
    }

    // Stop audio
    if (this.audioElement) {
      try {
        this.audioElement.pause();
        this.audioElement.remove();
      } catch {}
      this.audioElement = null;
    }

    if (this.audioContext) {
      try {
        if (typeof this.audioContext.close === 'function') {
          this.audioContext.close().catch(() => {});
        }
      } catch {}
      this.audioContext = null;
    }

    // Stop heartbeat
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }

    // Terminate worker
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {}
      this.worker = null;
      this.workerCallbacks.clear();
    }

    // Restore visibility and focus getters
    if (this.visibilityPatched) {
      try {
        if (typeof Document !== 'undefined' && Document.prototype) {
          const proto = Document.prototype;
          if (this.originalVisibilityStateGetter) {
            Object.defineProperty(proto, 'visibilityState', {
              get: this.originalVisibilityStateGetter,
              configurable: true,
            });
          }
          if (this.originalHiddenGetter) {
            Object.defineProperty(proto, 'hidden', {
              get: this.originalHiddenGetter,
              configurable: true,
            });
          }
        }
        if (this.originalHasFocus && typeof document !== 'undefined') {
          document.hasFocus = this.originalHasFocus;
        }
      } catch {}
      this.visibilityPatched = false;
      try {
        if (typeof document !== 'undefined' && (document.head || document.documentElement)) {
          const script = document.createElement('script');
          script.textContent = 'try { window.__autobrowKeepAliveActive = false; } catch(e) {}';
          (document.head || document.documentElement).appendChild(script);
          script.remove();
        }
      } catch {}
    }
  }

  public static isRunning(): boolean {
    return this.isEngaged;
  }

  /**
   * High-precision sleep timer that avoids background timer drift using Web Workers or delta-checked timers
   */
  public static sleep(ms: number): Promise<void> {
    const worker = this.getWorker();
    if (worker) {
      return new Promise((resolve) => {
        const id = ++this.workerReqId;
        this.workerCallbacks.set(id, resolve);
        try {
          worker.postMessage({ id, ms });
        } catch {
          this.workerCallbacks.delete(id);
          this.fallbackSleep(ms).then(resolve);
        }
      });
    }

    return this.fallbackSleep(ms);
  }

  private static fallbackSleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const start = Date.now();
      const check = () => {
        const elapsed = Date.now() - start;
        if (elapsed >= ms) {
          resolve();
        } else {
          const remaining = ms - elapsed;
          setTimeout(check, Math.min(remaining, 500));
        }
      };
      setTimeout(check, Math.min(ms, 500));
    });
  }

  private static getWorker(): any {
    if (this.worker) return this.worker;
    try {
      if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        const workerCode = `
          self.onmessage = function(e) {
            var id = e.data.id;
            var ms = e.data.ms;
            setTimeout(function() {
              self.postMessage({ id: id });
            }, ms);
          };
        `;
        const blob = new Blob([workerCode], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        this.worker = new Worker(url);
        try { URL.revokeObjectURL(url); } catch {}
        this.worker.onmessage = (e: any) => {
          const cb = this.workerCallbacks.get(e.data?.id);
          if (cb) {
            this.workerCallbacks.delete(e.data.id);
            cb();
          }
        };
        return this.worker;
      }
    } catch {}
    return null;
  }

  private static patchVisibilityAndFocus(): void {
    if (this.visibilityPatched || typeof document === 'undefined') return;

    try {
      if (typeof Document !== 'undefined' && Document.prototype) {
        const proto = Document.prototype;
        const visDesc = Object.getOwnPropertyDescriptor(proto, 'visibilityState');
        const hidDesc = Object.getOwnPropertyDescriptor(proto, 'hidden');

        if (visDesc?.get) this.originalVisibilityStateGetter = visDesc.get;
        if (hidDesc?.get) this.originalHiddenGetter = hidDesc.get;

        Object.defineProperty(proto, 'visibilityState', {
          get: () => 'visible',
          configurable: true,
        });

        Object.defineProperty(proto, 'hidden', {
          get: () => false,
          configurable: true,
        });
      }

      // Also patch document directly if present
      if (typeof document !== 'undefined') {
        try {
          Object.defineProperty(document, 'visibilityState', {
            get: () => 'visible',
            configurable: true,
          });
          Object.defineProperty(document, 'hidden', {
            get: () => false,
            configurable: true,
          });
        } catch {}
      }

      if (typeof document.hasFocus === 'function') {
        this.originalHasFocus = document.hasFocus;
        document.hasFocus = () => true;
      }

      if (typeof window !== 'undefined' && window.document) {
        window.document.hasFocus = () => true;
      }

      const swallow = (e: Event) => {
        if (BackgroundKeepAliveEngine.isEngaged) {
          e.stopImmediatePropagation();
        }
      };

      // Suppress visibilitychange & blur on both window & document (attach once per page lifetime)
      if (!this.listenersAttached) {
        this.listenersAttached = true;
        if (typeof window !== 'undefined') {
          window.addEventListener('visibilitychange', swallow, true);
          window.addEventListener('blur', swallow, true);
        }
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', swallow, true);
        }
      }

      // Direct MAIN WORLD script tag injection with nonce fallback
      try {
        if (typeof document !== 'undefined' && (document.head || document.documentElement)) {
          const nonceEl = document.querySelector('script[nonce], meta[nonce]') as any;
          const nonce = nonceEl?.nonce || nonceEl?.getAttribute?.('nonce') || nonceEl?.getAttribute?.('content');
          const script = document.createElement('script');
          if (nonce) script.setAttribute('nonce', nonce);
          script.textContent = `
            try {
              window.__autobrowKeepAliveActive = true;
              if (typeof Document !== 'undefined' && Document.prototype) {
                Object.defineProperty(Document.prototype, 'visibilityState', { get: () => 'visible', configurable: true });
                Object.defineProperty(Document.prototype, 'hidden', { get: () => false, configurable: true });
              }
              if (typeof document !== 'undefined') {
                document.hasFocus = () => true;
                Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
                Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
              }
              if (!window.__autobrowKeepAliveHooked) {
                window.__autobrowKeepAliveHooked = true;
                const stop = (e) => { if (window.__autobrowKeepAliveActive) e.stopImmediatePropagation(); };
                window.addEventListener('visibilitychange', stop, true);
                document.addEventListener('visibilitychange', stop, true);
                window.addEventListener('blur', stop, true);
              }
            } catch(e) {}
          `;
          (document.head || document.documentElement).appendChild(script);
          script.remove();
        }
      } catch {}

      this.visibilityPatched = true;
    } catch {}
  }

  private static startAudioKeepAlive(): void {
    // A. Web Audio API oscillator with near-zero gain (exempts tab from Chromium throttling)
    try {
      const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || (window as any).webkitAudioContext);
      if (AudioCtx && !this.audioContext) {
        this.audioContext = new AudioCtx();
        const osc = this.audioContext.createOscillator();
        const gain = this.audioContext.createGain();
        gain.gain.value = 0.00001; // completely inaudible to human ear
        osc.connect(gain);
        gain.connect(this.audioContext.destination);
        osc.start();
        if (this.audioContext.state === 'suspended') {
          this.audioContext.resume().catch(() => {});
        }
      }
    } catch {}

    // B. Silent HTML5 audio fallback ONLY if AudioContext is unavailable
    if (this.audioContext) return;
    try {
      if (!this.audioElement && typeof document !== 'undefined') {
        const audio = document.createElement('audio');
        // 1-second silent WAV base64
        audio.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
        audio.loop = true;
        audio.volume = 0.01;
        audio.style.display = 'none';
        document.body?.appendChild(audio);
        audio.play().catch(() => {});
        this.audioElement = audio;
      }
    } catch {}
  }

  private static startHeartbeat(): void {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    this.heartbeatInterval = setInterval(() => {
      if (!this.isEngaged) return;

      // Keep audio context awake if suspended
      try {
        if (this.audioContext && this.audioContext.state === 'suspended') {
          this.audioContext.resume().catch(() => {});
        }
      } catch {}

      // Ping background service worker port to prevent service worker hibernation
      if (this.port) {
        try {
          this.port.postMessage({ type: 'PING', timestamp: Date.now() });
        } catch {
          this.connectBackgroundPort();
        }
      }
    }, 15000);
  }

  private static connectBackgroundPort(): void {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.connect) {
        this.port = chrome.runtime.connect({ name: 'autobrow-keepalive' });
        this.port.onDisconnect.addListener(() => {
          if (BackgroundKeepAliveEngine.isEngaged) {
            setTimeout(() => {
              if (BackgroundKeepAliveEngine.isEngaged) {
                BackgroundKeepAliveEngine.connectBackgroundPort();
              }
            }, 1000);
          }
        });
      }
    } catch {}
  }
}
