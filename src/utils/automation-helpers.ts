import { CVProfile, ScrapedDataset } from '../types/script';
import { FormAutomationEngine, FormMatchReport } from './automation-modules/form-engine';
import { BatchQueueRunner, QueueOptions, TaskResult } from './automation-modules/batch-runner';
import { DataExportEngine } from './automation-modules/data-exporter';
import { ElementPicker } from './automation-modules/element-picker';
import { MacroEngine, MacroWorkflow, MacroStep, ElementFingerprint } from './automation-modules/macro-engine';
import { ScraperEngine, FieldMapping } from './automation-modules/scraper-engine';
import { HumanMimicEngine, HumanClickOptions, HumanTypeOptions } from './automation-modules/human-mimic';
import { PersistentQueueEngine, PersistentJob } from './automation-modules/persistent-queue';
import { VaultEngine } from './automation-modules/vault';
import { NotifierEngine } from './automation-modules/notifier';
import { FileUploadEngine } from './automation-modules/file-uploader';
import { InfiniteScrollEngine, InfiniteScrollOptions, InfiniteScrollResult } from './automation-modules/infinite-scroll';
import { NetworkInterceptor, InterceptFilter, NetworkResponseEvent, NetworkRequestEvent } from './automation-modules/network-interceptor';
import { MutationWatcherEngine, WatcherOptions } from './automation-modules/mutation-watcher';
import { TabOrchestrator, OpenTabOptions } from './automation-modules/tab-orchestrator';
import { ScriptConfigEngine, ScriptConfigSchema, ScriptConfigInstance, ConfigFieldDefinition, ConfigFieldType } from './automation-modules/script-config';
import { MemoryWatchdogEngine, MemoryHealthSnapshot } from './automation-modules/memory-watchdog';
import { StealthEngine } from './automation-modules/stealth-engine';
import { AutomationHUDEngine, HUDInitOptions } from './automation-modules/automation-hud';
import { DataPipelineEngine, PipelineRule, FilterOperator, TransformAction } from './automation-modules/data-pipeline';
import { CSPGuard } from './automation-modules/csp-guard';
import { WebhookDispatcher, WebhookConfig, WebhookPayload } from './automation-modules/webhook-dispatcher';
import type { ActionRecorderConfig, RecordedAction } from './automation-modules/action-recorder';
import { appendSegments, clearElement } from './dom-safe';

export {
  FormAutomationEngine,
  BatchQueueRunner,
  DataExportEngine,
  ElementPicker,
  MacroEngine,
  ScraperEngine,
  HumanMimicEngine,
  PersistentQueueEngine,
  VaultEngine,
  NotifierEngine,
  FileUploadEngine,
  InfiniteScrollEngine,
  NetworkInterceptor,
  MutationWatcherEngine,
  TabOrchestrator,
  ScriptConfigEngine,
  MemoryWatchdogEngine,
  StealthEngine,
  AutomationHUDEngine,
  DataPipelineEngine,
  CSPGuard,
  WebhookDispatcher,
  type MacroWorkflow,
  type MacroStep,
  type ElementFingerprint,
  type FieldMapping,
  type PersistentJob,
  type InfiniteScrollOptions,
  type InfiniteScrollResult,
  type InterceptFilter,
  type NetworkResponseEvent,
  type NetworkRequestEvent,
  type WatcherOptions,
  type OpenTabOptions,
  type ScriptConfigSchema,
  type ScriptConfigInstance,
  type ConfigFieldDefinition,
  type ConfigFieldType,
  type MemoryHealthSnapshot,
  type HUDInitOptions,
  type PipelineRule,
  type FilterOperator,
  type TransformAction,
  type WebhookConfig,
  type WebhookPayload,
  type ActionRecorderConfig,
  type RecordedAction,
};

/**
 * Dispatches realistic input events on an HTML element so React, Vue, Angular,
 * and vanilla forms recognize the new value.
 */
export function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
): void {
  FormAutomationEngine.setInputValue(element, value);
}

/**
 * Creates the Autobrow runtime automation API injected into userscripts.
 */
export function createAutobrowHelper(
  scriptId: string,
  sendMessage: (msg: any) => Promise<any>
) {
  return {
    /**
     * Pauses execution for a specified duration in milliseconds.
     */
    sleep(ms: number): Promise<void> {
      return new Promise((resolve) => setTimeout(resolve, ms));
    },

    /**
     * Safely queries the DOM, gracefully catching syntax errors from Tailwind pseudo-classes
     * and falling back to resilient selectors for ChatGPT / ProseMirror inputs.
     */
    safeQuery(target: string | Element): Element | null {
      if (!target) return null;
      if (typeof target !== 'string') return target;
      try {
        return document.querySelector(target);
      } catch {
        try {
          const cleaned = target
            .replace(/\.[*:][^ >+~]+/g, '')
            .replace(/:focused/g, '')
            .replace(/\.ProseMirror-focused/g, '.ProseMirror')
            .replace(/\s*>\s*>\s*/g, ' > ')
            .replace(/>\s*$/, '')
            .trim();
          if (cleaned) {
            const el = document.querySelector(cleaned);
            if (el) return el;
          }
        } catch {}

        if (target.includes('ProseMirror') || target.includes('ComposerLayout')) {
          return document.querySelector('#prompt-textarea, [contenteditable="true"], .ProseMirror');
        }
        if (target.toLowerCase().includes('send') || target.toLowerCase().includes('submit')) {
          return document.querySelector('button[data-testid="send-button"], button[aria-label*="Send"], button[aria-label*="send"]');
        }
        return null;
      }
    },

    query(target: string | Element): Element | null {
      return this.safeQuery(target);
    },

    /**
     * Waits for an element matching the selector to appear in the DOM.
     */
    waitFor(selector: string, timeoutMs: number = 10000): Promise<Element | null> {
      return new Promise((resolve) => {
        const immediate = this.safeQuery(selector);
        if (immediate) return resolve(immediate);

        const startTime = Date.now();
        const observer = new MutationObserver(() => {
          const el = this.safeQuery(selector);
          if (el) {
            observer.disconnect();
            resolve(el);
          } else if (Date.now() - startTime >= timeoutMs) {
            observer.disconnect();
            resolve(null);
          }
        });

        observer.observe(document.documentElement || document.body, {
          childList: true,
          subtree: true,
        });

        setTimeout(() => {
          observer.disconnect();
          resolve(this.safeQuery(selector));
        }, timeoutMs);
      });
    },

    /**
     * Safely clicks an element (scrolls into view and dispatches full pointer/mouse event cycle).
     */
    async click(target: string | Element): Promise<boolean> {
      const el = this.safeQuery(target);
      if (!el || !(el instanceof HTMLElement)) return false;

      el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      await new Promise((r) => setTimeout(r, 150));

      const rect = el.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height / 2;

      const eventOpts: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX,
        clientY,
      };

      if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointerdown', eventOpts));
      el.dispatchEvent(new MouseEvent('mousedown', eventOpts));
      if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointerup', eventOpts));
      el.dispatchEvent(new MouseEvent('mouseup', eventOpts));
      el.dispatchEvent(new MouseEvent('click', eventOpts));
      return true;
    },

    /**
     * Dispatches right-click / contextmenu event sequence on target element.
     */
    async rightClick(target: string | Element): Promise<boolean> {
      const el = this.safeQuery(target);
      if (!el || !(el instanceof HTMLElement)) return false;

      el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      await new Promise((r) => setTimeout(r, 100));

      const rect = el.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height / 2;

      const eventOpts: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 2,
        buttons: 2,
        clientX,
        clientY,
      };

      if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointerdown', eventOpts));
      el.dispatchEvent(new MouseEvent('mousedown', eventOpts));
      el.dispatchEvent(new MouseEvent('contextmenu', eventOpts));
      if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointerup', eventOpts));
      el.dispatchEvent(new MouseEvent('mouseup', eventOpts));
      return true;
    },

    /**
     * Dispatches double-click event sequence on target element.
     */
    async doubleClick(target: string | Element): Promise<boolean> {
      const el = this.safeQuery(target);
      if (!el || !(el instanceof HTMLElement)) return false;

      await this.click(el);
      await new Promise((r) => setTimeout(r, 60));

      const rect = el.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height / 2;

      const eventOpts: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        detail: 2,
        clientX,
        clientY,
      };

      el.dispatchEvent(new MouseEvent('dblclick', eventOpts));
      return true;
    },

    /**
     * Simulates mouse hover and pointer movement over target element or coordinates.
     */
    async hover(target: string | Element, options: { coords?: { x?: number; y?: number }; delay?: number } = {}): Promise<boolean> {
      const el = this.safeQuery(target);
      if (!el || !(el instanceof HTMLElement)) return false;

      const rect = el.getBoundingClientRect();
      const clientX = options.coords?.x != null ? options.coords.x : rect.left + rect.width / 2;
      const clientY = options.coords?.y != null ? options.coords.y : rect.top + rect.height / 2;

      const eventOpts: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX,
        clientY,
      };

      if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointerover', eventOpts));
      el.dispatchEvent(new MouseEvent('mouseover', eventOpts));
      if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointermove', eventOpts));
      el.dispatchEvent(new MouseEvent('mousemove', eventOpts));

      if (options.delay) {
        await new Promise((r) => setTimeout(r, options.delay));
      }
      return true;
    },

    /**
     * Resolves an element using multi-strategy smart fingerprinting (id, class, text, aria, color, coords, xpath).
     */
    findSmart(selector?: string, fp?: ElementFingerprint): Element | null {
      return MacroEngine.findElementByFingerprint(selector, fp);
    },

    /**
     * Waits for an element predicate or resolver function to return a non-null Element.
     */
    waitForElement(resolver: () => Element | null, timeoutMs: number = 10000): Promise<Element | null> {
      return new Promise((resolve) => {
        const immediate = resolver();
        if (immediate) return resolve(immediate);

        const startTime = Date.now();
        const interval = setInterval(() => {
          const el = resolver();
          if (el) {
            clearInterval(interval);
            resolve(el);
          } else if (Date.now() - startTime >= timeoutMs) {
            clearInterval(interval);
            resolve(null);
          }
        }, 100);
      });
    },

    /**
     * Snapshots all visible inputs, textareas, and selects with values currently on the page.
     */
    snapshotFilledFields(container?: Element | string): Record<string, string> {
      const root = container ? (this.safeQuery(container) || document) : document;
      const fields: Record<string, string> = {};
      const inputs = root.querySelectorAll('input:not([type="hidden"]):not([type="password"]), textarea, select');
      inputs.forEach((input) => {
        const el = input as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const val = el.value?.trim();
        if (val) {
          const sel = FormAutomationEngine.generateCssSelector(el);
          fields[sel] = val;
        }
      });
      return fields;
    },

    /**
     * Fills a dictionary of selectors and values into the DOM.
     */
    fillFormFields(fields: Record<string, string>, container?: Element | string): number {
      const root = container ? (this.safeQuery(container) || document) : document;
      let filled = 0;
      for (const [selector, value] of Object.entries(fields)) {
        try {
          const el = root.querySelector(selector);
          if (el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
            setNativeValue(el, value);
            filled++;
          }
        } catch {}
      }
      return filled;
    },

    /**
     * Natural human click simulation with randomized coordinate jitter and pause intervals.
     */
    humanClick(target: string | Element, options?: HumanClickOptions): Promise<boolean> {
      const el = this.safeQuery(target);
      return HumanMimicEngine.click(el || target, options);
    },

    /**
     * Types text into an input, textarea, or contenteditable/ProseMirror element with React/Vue-compatible event dispatching.
     */
    async type(
      target: string | Element,
      text: string,
      options: { delay?: number; clear?: boolean } = {}
    ): Promise<boolean> {
      const el = this.safeQuery(target);
      if (!el || !(el instanceof HTMLElement)) return false;

      const isInput = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      const isContentEditable = el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.classList.contains('ProseMirror');

      if (!isInput && !isContentEditable) return false;

      el.focus();

      if (isInput) {
        const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
        if (options.clear !== false) {
          setNativeValue(inputEl, '');
        }

        if (options.delay && options.delay > 0) {
          for (const char of text) {
            setNativeValue(inputEl, inputEl.value + char);
            await new Promise((r) => setTimeout(r, options.delay));
          }
        } else {
          setNativeValue(inputEl, text);
        }

        inputEl.blur();
        return true;
      } else {
        // ContentEditable / ProseMirror
        if (options.clear !== false) {
          if (typeof window !== 'undefined' && window.getSelection) {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(el);
            selection?.removeAllRanges();
            selection?.addRange(range);
          }
          if (typeof document !== 'undefined' && document.execCommand) {
            document.execCommand('delete', false);
          } else {
            clearElement(el);
          }
        }

        if (options.delay && options.delay > 0) {
          for (const char of text) {
            if (typeof document !== 'undefined' && document.execCommand) {
              document.execCommand('insertText', false, char);
            } else {
              el.innerText = (el.innerText || '') + char;
            }
            el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: char }));
            await new Promise((r) => setTimeout(r, options.delay));
          }
        } else {
          if (typeof document !== 'undefined' && document.execCommand) {
            document.execCommand('insertText', false, text);
          } else {
            el.innerText = text;
          }
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        }

        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.blur();
        return true;
      }
    },

    /**
     * Natural human typing cadence simulation with variable keystroke delay and punctuation pauses.
     */
    humanType(target: string | Element, text: string, options?: HumanTypeOptions): Promise<boolean> {
      const el = this.safeQuery(target);
      return HumanMimicEngine.type(el || target, text, options);
    },

    /**
     * Selects an option in a `<select>` dropdown element.
     */
    select(target: string | HTMLSelectElement, valueOrLabel: string): boolean {
      const el = (this.safeQuery(target) as HTMLSelectElement | null) || (typeof target !== 'string' ? target : null);
      if (!el || !(el instanceof HTMLSelectElement)) return false;
      return FormAutomationEngine.selectOption(el, valueOrLabel);
    },

    /**
     * Triggers a background file download through the extension downloads API.
     */
    async download(url: string, filename?: string): Promise<{ success: boolean; downloadId?: number; error?: string }> {
      try {
        const res = await sendMessage({
          type: 'DOWNLOAD_FILE',
          url,
          filename,
        });
        return res || { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    },

    /**
     * Retrieves stored CV profile from extension storage.
     */
    async getCVProfile(idOrName?: string): Promise<CVProfile | null> {
      const res = await sendMessage({
        type: 'GET_CV_PROFILE',
        idOrName,
      });
      return res?.profile || null;
    },

    /**
     * High-level intelligent form filler using the FormAutomationEngine.
     */
    async smartFillCV(profileName?: string): Promise<FormMatchReport> {
      const profile = await this.getCVProfile(profileName);
      if (!profile) {
        console.warn('[Autobrow] No CV profile found to autofill.');
        return { filledCount: 0, totalInputsFound: 0, matchedFields: [], skippedFields: [] };
      }

      return FormAutomationEngine.autofill(profile);
    },

    /**
     * Encrypted Credential Vault access.
     */
    vault: {
      get(key: string, masterPass?: string): Promise<string | null> {
        return VaultEngine.getSecret(key, masterPass);
      },
      set(key: string, value: string, masterPass?: string, label?: string): Promise<void> {
        return VaultEngine.setSecret(key, value, masterPass, label);
      },
      list(): Promise<string[]> {
        return VaultEngine.listKeys();
      },
    },

    /**
     * Webhook and notification dispatchers.
     */
    notifyDiscord(webhookUrl: string, content: string, embeds?: any[]): Promise<{ success: boolean; error?: string }> {
      return NotifierEngine.sendDiscord(webhookUrl, content, embeds);
    },
    notifySlack(webhookUrl: string, text: string): Promise<{ success: boolean; error?: string }> {
      return NotifierEngine.sendSlack(webhookUrl, text);
    },
    notifyWebhook(url: string, data: any, headers?: Record<string, string>): Promise<{ success: boolean; status?: number; error?: string }> {
      return NotifierEngine.sendCustom(url, data, headers);
    },

    /**
     * Runs a batch queue of tasks with concurrency, automatic retries, and delay pacing.
     */
    queue<T, R = any>(
      items: T[],
      worker: (item: T, index: number) => Promise<R>,
      options?: QueueOptions<T>
    ): Promise<TaskResult<T, R>[]> {
      const runner = new BatchQueueRunner(items, worker, options);
      return runner.run();
    },

    /**
     * Resilient persistent batch queue that checkpoints progress to extension storage.
     */
    async persistentQueue<T, R = any>(
      jobId: string,
      jobName: string,
      items: T[],
      worker: (item: T, index: number) => Promise<R>,
      options: QueueOptions<T> = {}
    ): Promise<TaskResult<T, R>[]> {
      let job = await PersistentQueueEngine.getJob<T>(jobId);
      if (!job) {
        job = await PersistentQueueEngine.createJob<T>(jobId, jobName, items);
      }

      const startIndex = job.currentIndex > 0 ? job.currentIndex + 1 : 0;
      const remainingItems = items.slice(startIndex);

      const runner = new BatchQueueRunner(
        remainingItems,
        async (item, relativeIndex) => {
          const absoluteIndex = startIndex + relativeIndex;
          try {
            const res = await worker(item, absoluteIndex);
            await PersistentQueueEngine.updateProgress(jobId, absoluteIndex, { success: true, data: res });
            return res;
          } catch (err: any) {
            await PersistentQueueEngine.updateProgress(jobId, absoluteIndex, { success: false, error: err.message });
            throw err;
          }
        },
        options
      );

      return runner.run();
    },

    /**
     * Extracts structured tabular data from an HTML table.
     */
    scrapeTable(tableSelector: string): Array<Record<string, string>> {
      return ScraperEngine.extractTable(tableSelector);
    },

    /**
     * Extracts structured repeating cards using field selector/attribute mappings.
     */
    scrapeCards(containerSelector: string, mappings: FieldMapping[]): Array<Record<string, string | null>> {
      return ScraperEngine.extractCards(containerSelector, mappings);
    },

    /**
     * Exports structured records to CSV and triggers local download.
     */
    exportCSV<T extends Record<string, any>>(records: T[], filename: string = 'export.csv'): void {
      const csv = DataExportEngine.toCSV(records);
      DataExportEngine.downloadFile(csv, filename, 'text/csv;charset=utf-8;');
    },

    /**
     * Exports structured records to formatted JSON and triggers local download.
     */
    exportJSON<T>(records: T, filename: string = 'export.json'): void {
      const json = JSON.stringify(records, null, 2);
      DataExportEngine.downloadFile(json, filename, 'application/json');
    },

    /**
     * Opens the interactive visual element inspector on the page to discover CSS selectors.
     */
    pickElement(): Promise<string | null> {
      const picker = new ElementPicker();
      return picker.start();
    },

    /**
     * Automated pagination runner: executes an action on current page, clicks 'nextSelector',
     * and repeats up to maxPages.
     */
    async paginate(options: {
      nextSelector: string;
      maxPages?: number;
      delayBetweenPagesMs?: number;
      pageAction: (pageNumber: number) => Promise<void>;
    }): Promise<{ totalPagesProcessed: number }> {
      const maxPages = options.maxPages || 10;
      const delay = options.delayBetweenPagesMs || 2000;
      let pageNumber = 1;

      while (pageNumber <= maxPages) {
        await options.pageAction(pageNumber);

        if (pageNumber >= maxPages) break;

        const nextBtn = document.querySelector(options.nextSelector);
        if (!nextBtn) break;

        await this.click(nextBtn);
        await this.sleep(delay);
        pageNumber++;
      }

      return { totalPagesProcessed: pageNumber };
    },

    /**
     * Renders a lightweight floating toast notification on the page.
     */
    toast(message: string, duration: number = 3500) {
      const id = 'autobrow-toast-container';
      let container = document.getElementById(id);
      if (!container) {
        container = document.createElement('div');
        container.id = id;
        container.style.cssText = `
          position: fixed;
          bottom: 24px;
          right: 24px;
          z-index: 2147483647;
          display: flex;
          flex-direction: column;
          gap: 8px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          pointer-events: none;
        `;
        document.body.appendChild(container);
      }

      const toast = document.createElement('div');
      toast.style.cssText = `
        background: #1e1b4b;
        color: #f8fafc;
        border: 1px solid #6366f1;
        padding: 10px 16px;
        border-radius: 8px;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4);
        font-size: 13px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 8px;
        pointer-events: auto;
      `;
      appendSegments(toast, [
        { tag: 'span', style: 'display:inline-block;width:8px;height:8px;background:#10b981;border-radius:50%' },
        ` ${message}`,
      ]);

      container.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s ease';
        setTimeout(() => toast.remove(), 300);
      }, duration);
    },

    /**
     * Attaches a File or generated content to an HTML `<input type="file">`.
     */
    uploadFile(
      target: string | HTMLInputElement,
      fileOrContent: File | string,
      filename: string = 'resume.pdf',
      mimeType: string = 'application/pdf'
    ): boolean {
      return FileUploadEngine.attachFile(target, fileOrContent, filename, mimeType);
    },

    /**
     * Emulates human-like continuous scrolling on dynamic infinite feeds.
     */
    infiniteScroll(options: InfiniteScrollOptions = {}): Promise<InfiniteScrollResult> {
      return InfiniteScrollEngine.scrollUntil(options);
    },

    /**
     * Intercepts Fetch and XHR network traffic to inspect or harvest REST / GraphQL responses.
     */
    interceptNetwork(filter: InterceptFilter): { unregister: () => void } {
      return NetworkInterceptor.attach(filter);
    },

    /**
     * Persists structured scraped records to Autobrow extension datasets.
     */
    async saveDataset(
      name: string,
      records: Record<string, any>[],
      options: { sourceUrl?: string; columns?: string[] } = {}
    ): Promise<any> {
      return sendMessage({
        type: 'SAVE_DATASET',
        dataset: {
          name,
          records,
          sourceUrl: options.sourceUrl || (typeof window !== 'undefined' ? window.location?.href : ''),
          columns: options.columns,
        },
      });
    },

    /**
     * Retrieves all saved datasets from extension storage.
     */
    async getDatasets(): Promise<ScrapedDataset[]> {
      const res = await sendMessage({ type: 'GET_DATASETS' });
      return res?.datasets || [];
    },

    /**
     * Declarative DOM element watcher reacting to asynchronously rendered SPA components.
     */
    watch(options: WatcherOptions): { disconnect: () => void } {
      return MutationWatcherEngine.watch(options);
    },

    /**
     * Automatically discovers and dismisses blocking cookie banners, GDPR prompts, and overlays.
     */
    dismissOverlays(): { dismissedCount: number; dismissedSelectors: string[] } {
      return MutationWatcherEngine.dismissOverlays();
    },

    /**
     * Cross-tab orchestration and messaging namespace.
     */
    tabs: {
      open(url: string, options?: OpenTabOptions) {
        return TabOrchestrator.open(sendMessage, url, options);
      },
      close(tabId: number) {
        return TabOrchestrator.close(sendMessage, tabId);
      },
      broadcast(channel: string, payload: any) {
        return TabOrchestrator.broadcast(sendMessage, channel, payload);
      },
      on(channel: string, handler: (payload: any) => void) {
        return TabOrchestrator.on(channel, handler);
      },
    },

    /**
     * User-customizable script parameters and configuration schema.
     */
    async config<T extends Record<string, any>>(schema: ScriptConfigSchema): Promise<ScriptConfigInstance<T>> {
      const getVal = async (key: string, def?: any) => {
        const res = await sendMessage({ type: 'GET_STORAGE_VALUE', scriptId, key });
        return res?.value !== undefined ? res.value : def;
      };
      const setVal = async (key: string, value: any) => {
        await sendMessage({ type: 'SET_STORAGE_VALUE', scriptId, key, value });
      };
      return ScriptConfigEngine.initConfig<T>(scriptId, schema, getVal, setVal);
    },

    /**
     * DOM bloat and memory safeguards for heavy, long-running batch tasks.
     */
    memory: {
      getHealth(): MemoryHealthSnapshot {
        return MemoryWatchdogEngine.getHealth();
      },
      prune(selector: string, keepCount: number = 200): number {
        return MemoryWatchdogEngine.pruneExcessNodes(selector, keepCount);
      },
    },

    /**
     * Stealth and bot-evasion countermeasures (masks webdriver, Canvas noise).
     */
    stealth: {
      enable(): { applied: boolean; patches: string[] } {
        return StealthEngine.applyStealth();
      },
      isActive(): boolean {
        return StealthEngine.isStealthActive();
      },
    },

    /**
     * Isolated Shadow-DOM Heads-Up Display (HUD) widget for live in-page automation tracking.
     */
    hud: {
      create(options?: HUDInitOptions): boolean {
        return AutomationHUDEngine.init(options);
      },
      setProgress(current: number, message?: string): void {
        AutomationHUDEngine.setProgress(current, message);
      },
      log(message: string): void {
        AutomationHUDEngine.log(message);
      },
      close(): void {
        AutomationHUDEngine.destroy();
      },
    },

    /**
     * Data Cleaning & Pipeline Engine for tabular dataset transformations.
     */
    pipeline: {
      deduplicate(records: Record<string, any>[], keyField: string) {
        return DataPipelineEngine.deduplicate(records, keyField);
      },
      filter(records: Record<string, any>[], column: string, operator: FilterOperator, value?: string) {
        return DataPipelineEngine.filter(records, column, operator, value);
      },
      transform(records: Record<string, any>[], column: string, action: TransformAction, options?: any) {
        return DataPipelineEngine.transformColumn(records, column, action, options);
      },
      dropColumns(records: Record<string, any>[], columns: string[]) {
        return DataPipelineEngine.dropColumns(records, columns);
      },
      renameColumn(records: Record<string, any>[], oldName: string, newName: string) {
        return DataPipelineEngine.renameColumn(records, oldName, newName);
      },
      executePipeline(records: Record<string, any>[], rules: PipelineRule[]) {
        return DataPipelineEngine.executePipeline(records, rules);
      },
    },

    /**
     * Outbound webhook dispatcher with HMAC-SHA256 signature and SSRF protection.
     */
    async dispatchWebhook(config: WebhookConfig, payload: WebhookPayload, options?: any) {
      return sendMessage({
        type: 'DISPATCH_WEBHOOK',
        config,
        payload,
        options,
      });
    },

    /**
     * CSP & Context Sandbox boundary validators.
     */
    csp: {
      validatePostMessageOrigin(targetOrigin: string) {
        return CSPGuard.validatePostMessageOrigin(targetOrigin);
      },
      sanitizeIframeAttributes(attrs: Record<string, string>) {
        return CSPGuard.sanitizeIframeAttributes(attrs);
      },
    },

    /**
     * Visual Action Recorder for capturing user flows and generating userscripts.
     */
    recorder: {
      start(config?: ActionRecorderConfig) {
        return (window as any).__autobrowRecorderBridge?.start?.(config) ?? false;
      },
      pause() {
        return (window as any).__autobrowRecorderBridge?.pause?.();
      },
      resume() {
        return (window as any).__autobrowRecorderBridge?.resume?.();
      },
      stop() {
        return (window as any).__autobrowRecorderBridge?.stop?.() ?? [];
      },
      addWait(durationMs?: number) {
        return (window as any).__autobrowRecorderBridge?.addWait?.(durationMs);
      },
      generateScript(actions: RecordedAction[], options?: any) {
        return (window as any).__autobrowRecorderBridge?.generateUserScript?.(actions, options) ?? '';
      },
      generateMacro(actions: RecordedAction[], options?: any) {
        return (window as any).__autobrowRecorderBridge?.generateMacroWorkflow?.(actions, options);
      },
      isRecording() {
        return (window as any).__autobrowRecorderBridge?.isCurrentlyRecording?.() ?? false;
      },
    },
  };
}
