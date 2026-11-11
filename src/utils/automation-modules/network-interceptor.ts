/**
 * Network Interceptor module for Autobrow.
 * Allows userscripts to intercept, spy on, or harvest data directly from
 * background Fetch and XMLHttpRequest network payloads (REST / GraphQL)
 * without complex DOM parsing.
 */

export interface NetworkResponseEvent {
  url: string;
  method: string;
  status: number;
  responseJson?: any;
  responseText?: string;
  timestamp: number;
}

export interface NetworkRequestEvent {
  url: string;
  method: string;
  body?: any;
  headers?: Record<string, string>;
  timestamp: number;
}

export interface InterceptFilter {
  urlPattern: string | RegExp;
  method?: string;
  onResponse?: (event: NetworkResponseEvent) => void;
  onRequest?: (event: NetworkRequestEvent) => void;
}

export class NetworkInterceptor {
  private static originalFetch: typeof window.fetch | null = null;
  private static originalXhrOpen: typeof XMLHttpRequest.prototype.open | null = null;
  private static originalXhrSend: typeof XMLHttpRequest.prototype.send | null = null;
  private static activeFilters: InterceptFilter[] = [];
  private static isHooked = false;

  /**
   * Registers a network listener matching a specific URL pattern.
   * Returns a handle with an `unregister` method.
   */
  static attach(filter: InterceptFilter): { unregister: () => void } {
    this.activeFilters.push(filter);
    if (!this.isHooked && typeof window !== 'undefined') {
      this.hookNetwork();
    }

    return {
      unregister: () => {
        this.activeFilters = this.activeFilters.filter((f) => f !== filter);
        if (this.activeFilters.length === 0) {
          this.restore();
        }
      },
    };
  }

  /**
   * Restores original browser network APIs and clears all listeners.
   */
  static restore(): void {
    if (this.originalFetch && typeof window !== 'undefined') {
      window.fetch = this.originalFetch;
      this.originalFetch = null;
    }

    if (this.originalXhrOpen && typeof XMLHttpRequest !== 'undefined') {
      XMLHttpRequest.prototype.open = this.originalXhrOpen;
      this.originalXhrOpen = null;
    }

    if (this.originalXhrSend && typeof XMLHttpRequest !== 'undefined') {
      XMLHttpRequest.prototype.send = this.originalXhrSend;
      this.originalXhrSend = null;
    }

    this.activeFilters = [];
    this.isHooked = false;
  }

  private static matchesFilter(filter: InterceptFilter, url: string, method: string): boolean {
    if (filter.method && filter.method.toUpperCase() !== method.toUpperCase()) {
      return false;
    }

    if (typeof filter.urlPattern === 'string') {
      return url.includes(filter.urlPattern);
    } else if (filter.urlPattern instanceof RegExp) {
      return filter.urlPattern.test(url);
    }
    return false;
  }

  private static hookNetwork(): void {
    if (this.isHooked) return;
    this.isHooked = true;

    // 1. Hook window.fetch
    if (typeof window !== 'undefined' && window.fetch) {
      this.originalFetch = window.fetch;
      const self = this;

      window.fetch = async function (...args: Parameters<typeof fetch>): Promise<Response> {
        const input = args[0];
        const init = args[1];

        const url = typeof input === 'string'
          ? input
          : input instanceof Request
            ? input.url
            : String(input);
        const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();

        // Dispatch onRequest listeners
        self.activeFilters.forEach((f) => {
          if (self.matchesFilter(f, url, method) && f.onRequest) {
            try {
              let body: any = init?.body;
              try {
                if (typeof body === 'string') body = JSON.parse(body);
              } catch {}
              f.onRequest({
                url,
                method,
                body,
                timestamp: Date.now(),
              });
            } catch (err) {
              console.warn('[Autobrow Interceptor] onRequest error:', err);
            }
          }
        });

        const response = await self.originalFetch!.apply(this, args);

        // Check if any filter needs this response
        const matchingFilters = self.activeFilters.filter((f) => self.matchesFilter(f, url, method) && f.onResponse);

        if (matchingFilters.length > 0) {
          try {
            const clone = response.clone();
            clone.text().then((text) => {
              let parsedJson: any = undefined;
              try {
                parsedJson = JSON.parse(text);
              } catch {}

              matchingFilters.forEach((f) => {
                f.onResponse?.({
                  url,
                  method,
                  status: response.status,
                  responseText: text,
                  responseJson: parsedJson,
                  timestamp: Date.now(),
                });
              });
            }).catch(() => {});
          } catch {}
        }

        return response;
      };
    }

    // 2. Hook XMLHttpRequest
    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype.open && XMLHttpRequest.prototype.send) {
      this.originalXhrOpen = XMLHttpRequest.prototype.open;
      this.originalXhrSend = XMLHttpRequest.prototype.send;
      const self = this;

      XMLHttpRequest.prototype.open = function (
        method: string,
        url: string | URL,
        ...rest: any[]
      ): any {
        (this as any)._autobrow_url = typeof url === 'string' ? url : url.toString();
        (this as any)._autobrow_method = method;
        return self.originalXhrOpen!.apply(this, [method, url, ...rest] as any);
      };

      XMLHttpRequest.prototype.send = function (body?: any): any {
        const url = (this as any)._autobrow_url || '';
        const method = ((this as any)._autobrow_method || 'GET').toUpperCase();

        const matchingFilters = self.activeFilters.filter((f) => self.matchesFilter(f, url, method));

        if (matchingFilters.length > 0) {
          matchingFilters.forEach((f) => {
            if (f.onRequest) {
              try {
                let parsedBody = body;
                if (typeof body === 'string') {
                  try { parsedBody = JSON.parse(body); } catch {}
                }
                f.onRequest({ url, method, body: parsedBody, timestamp: Date.now() });
              } catch {}
            }
          });

          this.addEventListener('load', function () {
            try {
              const text = this.responseText;
              let json: any = undefined;
              try { json = JSON.parse(text); } catch {}

              matchingFilters.forEach((f) => {
                f.onResponse?.({
                  url,
                  method,
                  status: this.status,
                  responseText: text,
                  responseJson: json,
                  timestamp: Date.now(),
                });
              });
            } catch {}
          });
        }

        return self.originalXhrSend!.apply(this, [body] as any);
      };
    }
  }
}
