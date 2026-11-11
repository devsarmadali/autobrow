import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NetworkInterceptor } from '../src/utils/automation-modules/network-interceptor';

describe('Network Interceptor Module', () => {
  const originalGlobalFetch = globalThis.fetch;

  beforeEach(() => {
    if (typeof (globalThis as any).window === 'undefined') {
      (globalThis as any).window = globalThis;
    }
    NetworkInterceptor.restore();
  });

  afterEach(() => {
    NetworkInterceptor.restore();
    globalThis.fetch = originalGlobalFetch;
  });

  it('intercepts matching fetch requests and extracts payload', async () => {
    const mockJson = { items: [1, 2, 3], status: 'ok' };
    const originalFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(mockJson), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    (globalThis as any).window.fetch = originalFetch;

    const capturedEvents: any[] = [];
    const handle = NetworkInterceptor.attach({
      urlPattern: '/api/v1/jobs',
      onResponse: (ev) => {
        capturedEvents.push(ev);
      },
    });

    const resp = await (globalThis as any).window.fetch('https://example.com/api/v1/jobs?page=1');
    const data = await resp.json();

    expect(data.status).toBe('ok');
    // Wait for async clone.text() to resolve
    await new Promise((r) => setTimeout(r, 20));

    expect(capturedEvents.length).toBe(1);
    expect(capturedEvents[0].url).toContain('/api/v1/jobs');
    expect(capturedEvents[0].responseJson).toEqual(mockJson);

    handle.unregister();
  });

  it('restores original fetch after unregistering all filters', () => {
    const dummyFetch = vi.fn();
    (globalThis as any).window.fetch = dummyFetch;

    const handle = NetworkInterceptor.attach({
      urlPattern: 'test',
    });
    expect((globalThis as any).window.fetch).not.toBe(dummyFetch);

    handle.unregister();
    expect((globalThis as any).window.fetch).toBe(dummyFetch);
  });
});
