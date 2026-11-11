import { describe, it, expect, vi } from 'vitest';
import { ScriptConfigEngine, ScriptConfigSchema } from '../src/utils/automation-modules/script-config';

describe('Script Config Schema & Parameter Engine', () => {
  const schema: ScriptConfigSchema = {
    maxItems: {
      type: 'number',
      label: 'Max Items to Scrape',
      default: 50,
    },
    targetKeyword: {
      type: 'string',
      label: 'Keyword Filter',
      default: 'frontend',
    },
    autoDownload: {
      type: 'boolean',
      label: 'Auto-download CSV',
      default: true,
    },
  };

  it('loads default values when no custom values are stored', async () => {
    const mockGet = vi.fn().mockResolvedValue(undefined);
    const mockSet = vi.fn();

    const config = await ScriptConfigEngine.initConfig('script_test', schema, mockGet, mockSet);

    expect(config.get('maxItems')).toBe(50);
    expect(config.get('targetKeyword')).toBe('frontend');
    expect(config.get('autoDownload')).toBe(true);
    expect(config.getAll()).toEqual({
      maxItems: 50,
      targetKeyword: 'frontend',
      autoDownload: true,
    });
  });

  it('merges stored values with defaults and updates persistently', async () => {
    const store: Record<string, any> = {
      cfg_maxItems: 120,
    };
    const mockGet = vi.fn().mockImplementation((key) => Promise.resolve(store[key]));
    const mockSet = vi.fn().mockImplementation((key, val) => {
      store[key] = val;
      return Promise.resolve();
    });

    const config = await ScriptConfigEngine.initConfig('script_test', schema, mockGet, mockSet);

    // Initial load: maxItems came from store (120), targetKeyword came from default ('frontend')
    expect(config.get('maxItems')).toBe(120);
    expect(config.get('targetKeyword')).toBe('frontend');

    // Update value
    await config.set('targetKeyword', 'fullstack');
    expect(config.get('targetKeyword')).toBe('fullstack');
    expect(mockSet).toHaveBeenCalledWith('cfg_targetKeyword', 'fullstack');
  });
});
