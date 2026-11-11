import { describe, it, expect, vi } from 'vitest';
import { parseUserScript } from '../src/utils/parser';
import {
  computeScriptHash,
  validateScriptCode,
  validateScriptConnect,
  validateUrl,
  RequestRateLimiter,
  deepFreeze,
} from '../src/utils/security';
import { createAutobrowHelper } from '../src/utils/automation-helpers';
import { storage } from '../src/utils/storage';

describe('End-to-End Enterprise Automation Smoke Test Suite', () => {
  it('executes full automation lifecycle with cyber defense barriers intact', async () => {
    // 1. Raw userscript code authoring
    const userScriptSource = `// ==UserScript==
// @name         E2E Production Scraper & Autofiller
// @namespace    autobrow
// @version      1.2.0
// @description  Automates job applications, scrapes company data, and stores datasets.
// @match        https://example.com/jobs/*
// @connect      api.example.com
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @tag          production
// @tag          scraping
// ==/UserScript==

(async function() {
  console.log("Running Autobrow Script");
})();`;

    // 2. Parse metadata block
    const { metadata, cleanCode } = parseUserScript(userScriptSource);
    expect(metadata.name).toBe('E2E Production Scraper & Autofiller');
    expect(metadata.version).toBe('1.2.0');
    expect(metadata.connects).toEqual(['api.example.com']);
    expect(metadata.grants).toContain('GM_xmlhttpRequest');

    // 3. Cryptographic integrity hash
    const sha256 = await computeScriptHash(userScriptSource);
    expect(sha256).toBeDefined();
    expect(sha256.length).toBeGreaterThan(10);

    // 4. Static AST & attack pattern scanner
    const scanReport = validateScriptCode(userScriptSource);
    expect(scanReport.safe).toBe(true);
    expect(scanReport.warnings.length).toBe(0);

    // 5. Outbound Egress Firewall validation
    const allowedRequest = validateScriptConnect('https://api.example.com/v1/jobs', metadata.connects);
    expect(allowedRequest.permitted).toBe(true);

    const blockedExfiltration = validateScriptConnect('https://rogue-c2.attacker.com/leak', metadata.connects);
    expect(blockedExfiltration.permitted).toBe(false);
    expect(blockedExfiltration.reason).toContain('Autobrow Egress Firewall');

    // 6. Token Bucket Rate Limiter
    const rateLimiter = new RequestRateLimiter(10, 10);
    expect(rateLimiter.tryAcquire(5)).toBe(true);
    expect(rateLimiter.availableTokens).toBeLessThanOrEqual(5);

    // 7. Initialize Runtime Helper with mock RPC bridge
    const mockStorage: Record<string, any> = {};
    const mockSendMessage = vi.fn().mockImplementation(async (msg: any) => {
      if (msg.type === 'SET_STORAGE_VALUE') {
        mockStorage[msg.key] = msg.value;
        return { success: true };
      }
      if (msg.type === 'GET_STORAGE_VALUE') {
        return { value: mockStorage[msg.key] };
      }
      if (msg.type === 'SAVE_DATASET') {
        return { success: true, dataset: msg.dataset };
      }
      if (msg.type === 'GET_DATASETS') {
        return { datasets: [] };
      }
      return { success: true };
    });

    const autobrow = deepFreeze(createAutobrowHelper('e2e_script_1', mockSendMessage));

    // Verify deep freeze prevents modification
    expect(Object.isFrozen(autobrow)).toBe(true);
    expect(() => {
      (autobrow as any).tampered = true;
    }).toThrow();

    // 8. Script Configuration Engine test
    const config = await autobrow.config({
      scrapeLimit: { type: 'number', label: 'Scrape Limit', default: 25 },
      targetTag: { type: 'string', label: 'Tag', default: 'remote' },
    });

    expect(config.get('scrapeLimit')).toBe(25);
    await config.set('scrapeLimit', 75);
    expect(config.get('scrapeLimit')).toBe(75);
    expect(mockStorage['cfg_scrapeLimit']).toBe(75);

    // 9. Dataset storage test
    const saved = await autobrow.saveDataset('Scraped Jobs Data', [
      { id: 1, title: 'Senior AI Engineer', salary: '$180k' },
      { id: 2, title: 'Automation Architect', salary: '$195k' },
    ]);
    expect(saved.success).toBe(true);

    // 10. Memory Watchdog snapshot
    const memory = autobrow.memory.getHealth();
    expect(memory).toBeDefined();
    expect(memory.isMemoryHeavy).toBe(false);
  });
});
