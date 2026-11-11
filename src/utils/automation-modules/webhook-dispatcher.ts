/**
 * Enterprise Webhook Dispatcher & Outbound Alerting Module for Autobrow.
 * Dispatches cryptographically signed HMAC-SHA256 notifications to remote webhooks,
 * Discord/Slack alert channels, or local APIs upon workflow completion, batch runs,
 * or scheduled automations.
 */

import { validateUrl, sanitizeRequestHeaders } from '../security';

export type WebhookEventType =
  | 'batch_completed'
  | 'schedule_triggered'
  | 'dataset_saved'
  | 'workflow_step'
  | 'security_alert'
  | 'manual_test';

export interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  secret?: string; // HMAC-SHA256 shared signing key
  enabled: boolean;
  events: WebhookEventType[];
  customHeaders?: Record<string, string>;
}

export interface WebhookPayload {
  event: WebhookEventType;
  timestamp: number;
  status: 'success' | 'failure' | 'info';
  source: string;
  data: Record<string, any>;
}

export interface WebhookDispatchResult {
  success: boolean;
  statusCode?: number;
  durationMs: number;
  attempts: number;
  error?: string;
  signature?: string;
}

export interface WebhookLogEntry {
  id: string;
  timestamp: number;
  webhookName: string;
  url: string;
  event: WebhookEventType;
  success: boolean;
  statusCode?: number;
  durationMs: number;
  error?: string;
}

export class WebhookDispatcher {
  private static deliveryLogs: WebhookLogEntry[] = [];
  private static readonly MAX_LOGS = 50;

  /**
   * Generates an HMAC-SHA256 hex signature using standard Web Crypto API.
   */
  static async signPayload(payloadStr: string, secret: string): Promise<string> {
    if (!secret) return '';

    const encoder = new TextEncoder();
    const keyData = encoder.encode(secret);
    const messageData = encoder.encode(payloadStr);

    const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (!cryptoObj?.subtle) {
      throw new Error('Web Crypto subtle API is not available');
    }

    const cryptoKey = await cryptoObj.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );

    const signatureBuffer = await cryptoObj.subtle.sign('HMAC', cryptoKey, messageData);
    const bytes = Array.from(new Uint8Array(signatureBuffer));
    return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Formats a template string by replacing {{key}} tokens with values.
   */
  static formatTemplate(template: string, context: Record<string, any>): string {
    return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
      const val = context[key];
      if (val === undefined || val === null) return '';
      if (typeof val === 'object') return JSON.stringify(val);
      return String(val);
    });
  }

  /**
   * Dispatches a webhook request with SSRF validation, header sanitization,
   * HMAC signature calculation, and exponential backoff retries.
   */
  static async dispatch(
    config: WebhookConfig,
    payload: WebhookPayload,
    options: {
      maxRetries?: number;
      fetchFn?: typeof fetch;
      allowPrivateHosts?: boolean;
    } = {}
  ): Promise<WebhookDispatchResult> {
    const startTime = performance.now();
    const maxRetries = options.maxRetries ?? 2;
    const fetchFn = options.fetchFn || (typeof globalThis !== 'undefined' ? globalThis.fetch : undefined);

    if (!fetchFn) {
      return {
        success: false,
        durationMs: 0,
        attempts: 0,
        error: 'Global fetch API is not available',
      };
    }

    // SSRF & Target Validation
    const urlCheck = validateUrl(config.url, { allowPrivateHosts: options.allowPrivateHosts });
    if (!urlCheck.valid) {
      const err = `Webhook target rejected by security firewall: ${urlCheck.error}`;
      this.recordLog({
        id: 'wh_' + Date.now(),
        timestamp: Date.now(),
        webhookName: config.name,
        url: config.url,
        event: payload.event,
        success: false,
        durationMs: Math.round(performance.now() - startTime),
        error: err,
      });
      return {
        success: false,
        durationMs: Math.round(performance.now() - startTime),
        attempts: 0,
        error: err,
      };
    }

    const payloadJson = JSON.stringify(payload);
    let signature = '';
    if (config.secret) {
      try {
        signature = await this.signPayload(payloadJson, config.secret);
      } catch (err: any) {
        console.warn('[WebhookDispatcher] Failed to sign payload:', err);
      }
    }

    // Prepare headers
    const sanitizedCustom = sanitizeRequestHeaders(config.customHeaders || {}).cleanHeaders;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'user-agent': 'Autobrow-Webhook-Dispatcher/1.0',
      'x-autobrow-event': payload.event,
      'x-autobrow-timestamp': String(payload.timestamp),
      ...sanitizedCustom,
    };

    if (signature) {
      headers['x-autobrow-signature'] = `sha256=${signature}`;
    }

    let attempts = 0;
    let lastError: string | undefined;
    let lastStatus: number | undefined;

    while (attempts <= maxRetries) {
      attempts++;
      try {
        const response = await fetchFn(config.url, {
          method: 'POST',
          headers,
          body: payloadJson,
        });

        lastStatus = response.status;
        const durationMs = Math.round(performance.now() - startTime);

        if (response.ok || (response.status >= 200 && response.status < 300)) {
          this.recordLog({
            id: 'wh_' + Date.now(),
            timestamp: Date.now(),
            webhookName: config.name,
            url: config.url,
            event: payload.event,
            success: true,
            statusCode: response.status,
            durationMs,
          });

          return {
            success: true,
            statusCode: response.status,
            durationMs,
            attempts,
            signature,
          };
        } else {
          lastError = `HTTP ${response.status} ${response.statusText || ''}`.trim();
        }
      } catch (err: any) {
        lastError = err.message || 'Network dispatch failed';
      }

      // Exponential backoff delay before retry
      if (attempts <= maxRetries) {
        const backoffDelay = Math.min(100 * Math.pow(2, attempts - 1), 1000);
        await new Promise((r) => setTimeout(r, backoffDelay));
      }
    }

    const totalDuration = Math.round(performance.now() - startTime);
    this.recordLog({
      id: 'wh_' + Date.now(),
      timestamp: Date.now(),
      webhookName: config.name,
      url: config.url,
      event: payload.event,
      success: false,
      statusCode: lastStatus,
      durationMs: totalDuration,
      error: lastError,
    });

    return {
      success: false,
      statusCode: lastStatus,
      durationMs: totalDuration,
      attempts,
      error: lastError,
      signature,
    };
  }

  /**
   * Internal circular buffer for recent delivery logs.
   */
  private static recordLog(entry: WebhookLogEntry) {
    this.deliveryLogs.unshift(entry);
    if (this.deliveryLogs.length > this.MAX_LOGS) {
      this.deliveryLogs.pop();
    }
  }

  /**
   * Retrieves recent webhook delivery audit logs.
   */
  static getDeliveryLogs(): WebhookLogEntry[] {
    return [...this.deliveryLogs];
  }

  /**
   * Clears delivery audit logs.
   */
  static clearLogs(): void {
    this.deliveryLogs = [];
  }
}
