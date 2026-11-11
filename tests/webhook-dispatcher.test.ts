import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WebhookDispatcher, WebhookConfig, WebhookPayload } from '../src/utils/automation-modules/webhook-dispatcher';

describe('Webhook Dispatcher & Outbound Alerting Module', () => {
  beforeEach(() => {
    WebhookDispatcher.clearLogs();
  });

  it('computes consistent HMAC-SHA256 signatures using standard Web Crypto', async () => {
    const payload = JSON.stringify({ event: 'test', status: 'success' });
    const secret = 'super-secret-key-123';

    const sig1 = await WebhookDispatcher.signPayload(payload, secret);
    const sig2 = await WebhookDispatcher.signPayload(payload, secret);

    expect(sig1).toHaveLength(64); // SHA-256 hex length
    expect(sig1).toEqual(sig2);

    const differentSig = await WebhookDispatcher.signPayload(payload, 'different-key');
    expect(differentSig).not.toEqual(sig1);
  });

  it('formats template variables correctly', () => {
    const template = 'Event: {{event}} at {{timestamp}} for script {{scriptName}} (status: {{status}})';
    const context = {
      event: 'batch_completed',
      timestamp: 1700000000000,
      scriptName: 'Auto Scraper',
      status: 'OK',
    };

    const rendered = WebhookDispatcher.formatTemplate(template, context);
    expect(rendered).toBe('Event: batch_completed at 1700000000000 for script Auto Scraper (status: OK)');
  });

  it('blocks SSRF private IP targets by default', async () => {
    const config: WebhookConfig = {
      id: 'wh_ssrf',
      name: 'Malicious Private Listener',
      url: 'http://169.254.169.254/latest/meta-data/',
      enabled: true,
      events: ['batch_completed'],
    };

    const payload: WebhookPayload = {
      event: 'batch_completed',
      timestamp: Date.now(),
      status: 'success',
      source: 'batch_test',
      data: { processed: 10 },
    };

    const result = await WebhookDispatcher.dispatch(config, payload);
    expect(result.success).toBe(false);
    expect(result.error).toContain('security firewall');

    const logs = WebhookDispatcher.getDeliveryLogs();
    expect(logs.length).toBe(1);
    expect(logs[0].success).toBe(false);
  });

  it('dispatches webhook with HMAC signature and custom headers', async () => {
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const mockFetch = vi.fn(async (url: string, init: any) => {
      capturedHeaders = init.headers;
      capturedBody = init.body;
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
      } as any;
    });

    const config: WebhookConfig = {
      id: 'wh_remote',
      name: 'Discord / Remote Endpoint',
      url: 'https://webhook.site/test-autobrow-endpoint',
      secret: 'signing-secret-token',
      enabled: true,
      events: ['dataset_saved'],
      customHeaders: {
        'x-client-id': 'autobrow-worker',
      },
    };

    const payload: WebhookPayload = {
      event: 'dataset_saved',
      timestamp: 1710000000,
      status: 'success',
      source: 'scraper',
      data: { rowCount: 150 },
    };

    const result = await WebhookDispatcher.dispatch(config, payload, { fetchFn: mockFetch });

    expect(result.success).toBe(true);
    expect(result.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(capturedHeaders['x-autobrow-event']).toBe('dataset_saved');
    expect(capturedHeaders['x-client-id']).toBe('autobrow-worker');
    expect(capturedHeaders['x-autobrow-signature']).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(JSON.parse(capturedBody).data.rowCount).toBe(150);
  });

  it('retries on failed HTTP status codes up to maxRetries', async () => {
    let callCount = 0;
    const mockFetch = vi.fn(async () => {
      callCount++;
      return {
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      } as any;
    });

    const config: WebhookConfig = {
      id: 'wh_retry',
      name: 'Flaky Endpoint',
      url: 'https://api.flaky-server.com/hook',
      enabled: true,
      events: ['manual_test'],
    };

    const payload: WebhookPayload = {
      event: 'manual_test',
      timestamp: Date.now(),
      status: 'info',
      source: 'test_runner',
      data: {},
    };

    const result = await WebhookDispatcher.dispatch(config, payload, {
      maxRetries: 2,
      fetchFn: mockFetch,
    });

    expect(result.success).toBe(false);
    expect(result.statusCode).toBe(503);
    expect(callCount).toBe(3); // 1 initial + 2 retries
    expect(result.attempts).toBe(3);
  });
});
