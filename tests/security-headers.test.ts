import { describe, it, expect } from 'vitest';
import { sanitizeRequestHeaders, RequestRateLimiter } from '../src/utils/security';

describe('Network Security & Rate Limiting', () => {
  describe('sanitizeRequestHeaders', () => {
    it('blocks CRLF injection attacks in headers', () => {
      const maliciousHeaders = {
        'X-Valid': 'SafeValue',
        'X-Injected\r\nSet-Cookie: evil=1': 'value',
        'X-Value-Injected': 'safe\r\nInjected-Header: 123',
      };

      const { cleanHeaders, warnings } = sanitizeRequestHeaders(maliciousHeaders);
      expect(cleanHeaders['X-Valid']).toBe('SafeValue');
      expect(cleanHeaders['X-Injected\r\nSet-Cookie: evil=1']).toBeUndefined();
      expect(cleanHeaders['X-Value-Injected']).toBeUndefined();
      expect(warnings.length).toBe(2);
    });

    it('strips forbidden browser-controlled headers', () => {
      const headers = {
        'Host': 'attacker.com',
        'Origin': 'https://bank.com',
        'Sec-Fetch-Mode': 'cors',
        'X-Custom-Token': 'abc-123',
      };

      const { cleanHeaders } = sanitizeRequestHeaders(headers);
      expect(cleanHeaders['Host']).toBeUndefined();
      expect(cleanHeaders['Origin']).toBeUndefined();
      expect(cleanHeaders['Sec-Fetch-Mode']).toBeUndefined();
      expect(cleanHeaders['X-Custom-Token']).toBe('abc-123');
    });
  });

  describe('RequestRateLimiter', () => {
    it('allows requests within capacity and blocks bursts exceeding capacity', () => {
      const limiter = new RequestRateLimiter(5, 1); // 5 capacity, 1 refill/sec

      // Acquire 5 tokens
      for (let i = 0; i < 5; i++) {
        expect(limiter.tryAcquire(1)).toBe(true);
      }

      // 6th request should be blocked
      expect(limiter.tryAcquire(1)).toBe(false);
    });
  });
});
