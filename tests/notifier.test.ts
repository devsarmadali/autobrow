import { describe, it, expect, vi } from 'vitest';
import { NotifierEngine } from '../src/utils/automation-modules/notifier';

describe('Notification & Webhook Dispatcher', () => {
  it('blocks webhook execution if target URL is malformed or internal SSRF', async () => {
    const ssrfResult = await NotifierEngine.sendDiscord('http://169.254.169.254/webhook', 'alert');
    expect(ssrfResult.success).toBe(false);
    expect(ssrfResult.error).toContain('restricted');

    const invalidResult = await NotifierEngine.sendSlack('not_a_valid_url', 'hello');
    expect(invalidResult.success).toBe(false);
  });
});
