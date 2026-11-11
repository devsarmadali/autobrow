import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AutomationHUDEngine } from '../src/utils/automation-modules/automation-hud';

describe('AutomationHUDEngine', () => {
  let mockBody: any;
  let elementRegistry: Map<string, any>;

  beforeEach(() => {
    elementRegistry = new Map();

    class MockNode {
      id = '';
      style: any = {};
      textContent = '';
      innerHTML = '';
      shadowRoot: any = null;
      addEventListener = () => {};

      attachShadow() {
        const sr = {
          innerHTML: '',
          getElementById: (id: string) => {
            if (!elementRegistry.has(id)) {
              elementRegistry.set(id, new MockNode());
            }
            return elementRegistry.get(id);
          },
          querySelector: (sel: string) => {
            if (sel === '.hud-title') {
              return { textContent: 'Scraping Job #42' };
            }
            return null;
          },
        };
        this.shadowRoot = sr;
        return sr;
      }

      remove() {
        if (mockBody.children) {
          const idx = mockBody.children.indexOf(this);
          if (idx >= 0) mockBody.children.splice(idx, 1);
        }
      }
    }

    mockBody = {
      children: [] as any[],
      appendChild: (node: any) => {
        mockBody.children.push(node);
        return node;
      },
    };

    (globalThis as any).document = {
      body: mockBody,
      createElement: () => new MockNode(),
      getElementById: (id: string) => {
        return mockBody.children.find((c: any) => c.id === id) || null;
      },
    };

    AutomationHUDEngine.destroy();
  });

  afterEach(() => {
    AutomationHUDEngine.destroy();
    delete (globalThis as any).document;
  });

  it('initializes floating HUD with shadow root', () => {
    const initialized = AutomationHUDEngine.init({
      title: 'Scraping Job #42',
      totalSteps: 50,
      initialMessage: 'Ready...',
    });

    expect(initialized).toBe(true);

    const host = document.getElementById('autobrow-automation-hud-host') as any;
    expect(host).not.toBeNull();
    expect(host?.shadowRoot).not.toBeNull();

    const titleEl = host?.shadowRoot?.querySelector('.hud-title');
    expect(titleEl?.textContent).toBe('Scraping Job #42');
  });

  it('updates progress counter and status message', () => {
    AutomationHUDEngine.init({ totalSteps: 100 });
    AutomationHUDEngine.setProgress(25, 'Processing batch 1 of 4...');

    const host = document.getElementById('autobrow-automation-hud-host') as any;
    const counterEl = host?.shadowRoot?.getElementById('hud-counter');
    const statusEl = host?.shadowRoot?.getElementById('hud-status');
    const progressFill = host?.shadowRoot?.getElementById('hud-progress-fill');

    expect(counterEl?.textContent).toBe('25 / 100');
    expect(statusEl?.textContent).toBe('Processing batch 1 of 4...');
    expect(progressFill?.style.width).toBe('25%');
  });

  it('updates live ticker via log()', () => {
    AutomationHUDEngine.init();
    AutomationHUDEngine.log('Item saved to dataset');

    const host = document.getElementById('autobrow-automation-hud-host') as any;
    const statusEl = host?.shadowRoot?.getElementById('hud-status');
    expect(statusEl?.textContent).toBe('Item saved to dataset');
  });

  it('removes host element completely upon destroy()', () => {
    AutomationHUDEngine.init();
    expect(document.getElementById('autobrow-automation-hud-host')).not.toBeNull();

    AutomationHUDEngine.destroy();
    expect(document.getElementById('autobrow-automation-hud-host')).toBeNull();
  });
});
