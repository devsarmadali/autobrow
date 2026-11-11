import { validateUrl, sanitizeRequestHeaders } from '../security';

export class NotifierEngine {
  /**
   * Dispatches a message to a Discord Incoming Webhook URL.
   */
  static async sendDiscord(
    webhookUrl: string,
    content: string,
    embeds?: Array<{ title: string; description: string; color?: number }>
  ): Promise<{ success: boolean; error?: string }> {
    const urlValidation = validateUrl(webhookUrl);
    if (!urlValidation.valid) {
      return { success: false, error: urlValidation.error };
    }

    try {
      const payload: Record<string, any> = { content };
      if (embeds && embeds.length > 0) {
        payload.embeds = embeds;
      }

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        return { success: false, error: `Discord replied with status ${res.status}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Dispatches a message to a Slack Incoming Webhook URL.
   */
  static async sendSlack(webhookUrl: string, text: string): Promise<{ success: boolean; error?: string }> {
    const urlValidation = validateUrl(webhookUrl);
    if (!urlValidation.valid) {
      return { success: false, error: urlValidation.error };
    }

    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });

      if (!res.ok) {
        return { success: false, error: `Slack replied with status ${res.status}` };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Dispatches an HTTP POST payload to any custom webhook endpoint.
   */
  static async sendCustom(
    url: string,
    data: any,
    headers: Record<string, string> = {}
  ): Promise<{ success: boolean; status?: number; error?: string }> {
    const urlValidation = validateUrl(url);
    if (!urlValidation.valid) {
      return { success: false, error: urlValidation.error };
    }

    const { cleanHeaders } = sanitizeRequestHeaders(headers);
    cleanHeaders['Content-Type'] = cleanHeaders['Content-Type'] || 'application/json';

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: cleanHeaders,
        body: typeof data === 'string' ? data : JSON.stringify(data),
      });

      return { success: res.ok, status: res.status };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}
