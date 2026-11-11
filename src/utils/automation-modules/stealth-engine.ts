/**
 * Stealth & Anti-Fingerprinting Engine for Autobrow.
 * Protects userscripts from automated bot detection, headless browser flags,
 * Canvas fingerprinting, and navigator.webdriver inspection without breaking page functionality.
 */

export class StealthEngine {
  private static isApplied = false;

  /**
   * Applies stealth evasion patches to the current execution context.
   */
  static applyStealth(): { applied: boolean; patches: string[] } {
    if (this.isApplied || typeof window === 'undefined') {
      return { applied: false, patches: [] };
    }

    const patches: string[] = [];

    // 1. Mask navigator.webdriver flag
    try {
      if (typeof navigator !== 'undefined' && 'webdriver' in navigator) {
        Object.defineProperty(navigator, 'webdriver', {
          get: () => false,
          configurable: true,
        });
        patches.push('navigator.webdriver = false');
      }
    } catch {}

    // 2. Ensure realistic navigator.languages
    try {
      if (typeof navigator !== 'undefined' && (!navigator.languages || navigator.languages.length === 0)) {
        Object.defineProperty(navigator, 'languages', {
          get: () => ['en-US', 'en'],
          configurable: true,
        });
        patches.push('navigator.languages spoofed');
      }
    } catch {}

    // 3. Canvas noise injection (evades hash-based Canvas Fingerprinting)
    try {
      if (typeof HTMLCanvasElement !== 'undefined') {
        const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function (type?: string, ...args: any[]) {
          // Inject subtle, imperceptible shift only for png exports
          if (!type || type === 'image/png') {
            try {
              const ctx = this.getContext('2d');
              if (ctx && this.width > 0 && this.height > 0) {
                const imgData = ctx.getImageData(0, 0, Math.min(this.width, 4), Math.min(this.height, 4));
                // Invert lowest-order bit of first pixel
                if (imgData.data.length > 0) {
                  imgData.data[0] = imgData.data[0] ^ 1;
                  ctx.putImageData(imgData, 0, 0);
                }
              }
            } catch {}
          }
          return originalToDataURL.apply(this, [type, ...args] as any);
        };
        patches.push('Canvas.toDataURL noise injection');
      }
    } catch {}

    // 4. Mask window.chrome runtime if running in isolated context
    try {
      if (typeof window !== 'undefined' && !(window as any).chrome) {
        (window as any).chrome = {
          app: { isInstalled: false },
          webstore: {},
          runtime: { id: 'autobrow-stealth' },
        };
        patches.push('window.chrome runtime spoof');
      }
    } catch {}

    this.isApplied = true;
    return { applied: true, patches };
  }

  /**
   * Returns current stealth status.
   */
  static isStealthActive(): boolean {
    return this.isApplied;
  }
}
