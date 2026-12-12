/**
 * Autobrow - High Performance Excel Batch Automation Engine
 * Runs completely client-side in the content script with ZERO network dependencies,
 * ZERO eval() or new Function() calls (100% compliant with strict CSP like ChatGPT & WhatsApp).
 */
import type * as XLSXTypes from 'xlsx';
// @ts-ignore Pre-minified SheetJS mini bundle avoids pulling legacy format writers & codepages
import * as XLSXMini from 'xlsx/dist/xlsx.mini.min.js';
const XLSX: typeof XLSXTypes = ((XLSXMini as any)?.default || XLSXMini) as typeof XLSXTypes;
import { BackgroundKeepAliveEngine } from './background-keepalive';
import { isExcelBatchTargetUrl } from '../matcher';
import { sendRuntimeMessage } from '../webext';
import {
  appendSegments,
  clearElement,
  renderSegments,
  RichSegment,
  setMultilineText,
} from '../dom-safe';
import {
  ExcelBatchTask,
  getInMemoryActiveExcelTaskIdCache,
  getInMemoryExcelTasksCache,
  getLocalStorageActiveExcelTaskId,
  getLocalStorageExcelTasks,
  getStoredActiveExcelTaskId,
  getStoredExcelTasks,
  isExcelExtensionContextValid,
  setInMemoryActiveExcelTaskIdCache,
  setInMemoryExcelTasksCache,
  setStoredActiveExcelTaskId,
  setStoredExcelTasks,
} from '../excel-task-storage';

export type { ExcelBatchTask };

export interface ExcelPromptExtrasConfig {
  suffixEnabled: boolean;
  suffixText: string;
  postBatchEnabled: boolean;
  postBatchText: string;
}

export class ExcelBatchRunner {
  private static instance: ExcelBatchRunner | null = null;
  public static readonly MAX_BATCH_ROWS = 500;
  public static readonly STORAGE_TASKS_KEY = 'autobrow_batch_tasks';
  public static readonly STORAGE_ACTIVE_TASK_KEY = 'autobrow_batch_active_task_id';
  public static readonly STORAGE_PROMPT_EXTRAS_KEY = 'autobrow_excel_prompt_extras_v1';
  public static readonly DEFAULT_PROMPT_SUFFIX =
    'Upload the generated image to the relevant folder in Google Drive and verify its upload is complete. Do not overthink.';
  public static readonly DEFAULT_POST_BATCH_PROMPT =
    'Review the Google Drive folder to check all uploaded images and find any missing images. If any images were already generated in this chat but not uploaded yet, upload those already generated images as far as possible. Then provide the list of remaining missing images ONLY as row/scene numbers inside a single code block like:\n\n```\n146\n147\n148\n149\n150\n```\n\nIf all images are already uploaded and no missing images remain, output ONLY:\n\n```\nNONE\n```\n\nDo not include any other text before or after the code block, and do not perform further checks or ask follow-up questions.';
  public static readonly DEFAULT_INPUT_SELECTOR = '#pending-conversation-input, #prompt-textarea, [contenteditable="true"], .ProseMirror, textarea[placeholder*="Ask"]';
  public static readonly DEFAULT_SUBMIT_SELECTOR = 'button[data-testid="send-button"], button[aria-label="Send"], button[aria-label*="Send"], [data-composer-trailing-controls] button';
  public static readonly DEFAULT_IMAGE_SELECTOR = 'img[alt*="Generated"], img[alt*="KnowSights"], div[data-message-author-role="assistant"] img, main img';
  private static readonly CF_FRAME_SELECTOR =
    'iframe[src*="cloudflare"], iframe[src*="turnstile"], iframe[src*="challenges"], #challenge-form, #cf-challenge-running';
  private static readonly CF_TITLE_REGEX = /just a moment|attention required/i;
  private static readonly CF_TEXT_REGEX = /verify you are human|attention required.*cloudflare|ray id.*cloudflare/i;
  private static readonly QUOTA_LIMIT_REGEX =
    /you('ve| have) (hit|reached) (your|the) ([\w\s-]{0,40})?\blimit\b|plan limit for image|limit for image generation|image generations? requests?|when the limit resets|limit resets (at|in)|too many requests|usage limit|rate limit|hourly limit|daily limit|limit reached|wait until|capacity|our systems are currently experiencing high demand|try again (in \d+|after)/i;
  private static readonly UNUSUAL_ACTIVITY_REGEX = /unusual activity( has been)? detected/i;
  private static readonly AUTH_REGEX =
    /(please sign in|sign in with google|sign in to continue|log in to continue|session expired|authentication required)/i;
  private static readonly COMBINED_ERROR_SELECTOR =
    '[role="alert"], [data-testid*="error"], div.text-red-500, div[class*="text-token-text-error"], div[class*="border-red-"], div[class*="bg-red-500"], [data-message-author-role="assistant"] [class*="error"], .border-danger, [class*="text-danger"]';
  private static readonly EXPLICIT_ERROR_TEXT_REGEX =
    /(error|failed|could not|unable to|no response|check your connection|something went wrong|try again|limit|quota|too many requests|capacity|high demand|sign in|log in|session expired|blocked|cloudflare|network)/i;
  private static readonly ERROR_VISUAL_CLASS_REGEX = /(danger|red-|text-token-text-error|error)/i;
  private static readonly TRANSIENT_ERROR_REGEX =
    /(no response from chatgpt|check your connection|could not send this chatgpt message|there was an error generating a response|something went wrong\. if this issue persists|network error occurred|error in body stream|unusual activity( has been)? detected)/i;
  private static readonly STOP_BUTTON_SELECTOR =
    'button[data-testid="stop-button"], button[data-testid="fruitjuice-stop-button"], button[aria-label="Stop generating"], button[aria-label="Stop generating prompt"], button[aria-label="Stop streaming"], form button[aria-label*="Stop" i], .result-streaming, [data-is-streaming="true"]';
  private static readonly SEND_BUTTON_SELECTOR =
    'button[data-testid="send-button"], button[aria-label="Send prompt"], button[aria-label="Send"], button[data-testid="fruitjuice-send-button"], form button[aria-label*="Send"]';
  private static readonly TILE_SELECTOR =
    '[data-web-image-tile="true"], [data-image-transparency-backdrop-scope], [class*="generated-image-preview"]';
  private static readonly ERROR_CONTAINER_BTN_SELECTOR =
    '[role="alert"] button, [role="alert"] [role="button"], [data-testid*="error"] button, [data-testid*="error"] [role="button"], .text-danger button, .text-danger [role="button"], [class*="text-danger"] button, div.text-red-500 button, div.text-red-500 [role="button"], div[class*="text-token-text-error"] button, div[class*="text-token-text-error"] [role="button"], div[class*="border-red-"] button, div[class*="bg-red-500"] button, [data-message-author-role="assistant"] [class*="error"] button';
  private static chimeCtx: any = null;
  private isRunning: boolean = false;
  private isPaused: boolean = false;
  private shouldStop: boolean = false;
  private runGenerationId: number = 0;
  private currentIndex: number = 0;
  private rawTable: any[][] = [];
  private rows: string[] = [];
  private selectedMode: string = 'all_space';
  private skipHeader: boolean = true;
  private workbook: XLSXTypes.WorkBook | null = null;
  private currentSheetName: string = '';
  private currentFileName: string = '';
  private currentFileKey: string = '';
  private currentTaskId: string = '';
  private statusColIdx: number = -1;
  private processedRows: Set<number> = new Set();
  private postBatchChecked: boolean = false;

  public static isActiveRunning(): boolean {
    return !!ExcelBatchRunner.instance?.isRunning;
  }

  public static handleRouteChange(url: string, isConfiguredTarget?: boolean): void {
    if (typeof document === 'undefined') return;
    const hud = document.getElementById('autobrow-excel-hud');
    if (hud?.getAttribute?.('data-autobrow-manual') === '1') {
      if (hud.getAttribute?.('data-autobrow-hidden') === '1') {
        hud.style.display = 'block';
        hud.removeAttribute?.('data-autobrow-hidden');
      }
      return;
    }
    const isTarget =
      typeof isConfiguredTarget === 'boolean'
        ? isConfiguredTarget
        : isExcelBatchTargetUrl(url, ExcelBatchRunner.isActiveRunning());
    if (!isTarget && !ExcelBatchRunner.isActiveRunning()) {
      if (hud && hud.style.display !== 'none') {
        hud.style.display = 'none';
        hud.setAttribute?.('data-autobrow-hidden', '1');
      }
      return;
    }
    if (isTarget) {
      if (hud && hud.getAttribute?.('data-autobrow-hidden') === '1') {
        hud.style.display = 'block';
        hud.removeAttribute?.('data-autobrow-hidden');
      }
    }
  }

  public static mount(manualLaunch: boolean = false): ExcelBatchRunner {
    if (!ExcelBatchRunner.instance) {
      ExcelBatchRunner.instance = new ExcelBatchRunner();
    }
    ExcelBatchRunner.instance.renderHud(manualLaunch);
    return ExcelBatchRunner.instance;
  }

  /**
   * Toggles HUD visibility for global keyboard shortcuts (Alt+Shift+H)
   */
  public static toggleVisibility(): void {
    if (typeof document === 'undefined') return;

    const hud = document.getElementById('autobrow-excel-hud');
    if (!hud) {
      ExcelBatchRunner.mount(true);
      return;
    }
    hud.removeAttribute?.('data-autobrow-hidden');
    if (hud.style.display === 'none') {
      hud.style.display = 'block';
    } else {
      hud.style.display = 'none';
    }
  }

  /**
   * Plays a subtle pleasant audio chime using Web Audio API (zero external sound files),
   * reusing a shared AudioContext across notifications.
   */
  public static playChime(type: 'success' | 'alert' | 'error'): void {
    try {
      const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || (window as any).webkitAudioContext);
      if (!AudioCtx) return;
      let ctx = this.chimeCtx;
      if (!ctx || ctx.state === 'closed') {
        ctx = new AudioCtx();
        this.chimeCtx = ctx;
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      if (type === 'success') {
        // Melodic ascending chord: C5 (523Hz) -> E5 (659Hz) -> G5 (784Hz) -> C6 (1046Hz)
        const notes = [523.25, 659.25, 783.99, 1046.50];
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.09);
          gain.gain.setValueAtTime(0, now + i * 0.09);
          gain.gain.linearRampToValueAtTime(0.12, now + i * 0.09 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.09);
          osc.stop(now + i * 0.09 + 0.4);
        });
      } else {
        // Warning alert double-tone: 880Hz -> 440Hz
        const tones = [
          { freq: 880, start: 0, dur: 0.18 },
          { freq: 440, start: 0.22, dur: 0.28 },
        ];
        tones.forEach((t) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(t.freq, now + t.start);
          gain.gain.setValueAtTime(0.15, now + t.start);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + t.start);
          osc.stop(now + t.start + t.dur + 0.05);
        });
      }
    } catch {}
  }

  public renderHud(manualLaunch: boolean = false): void {
    // 1. Remove any legacy duplicate HUD in DOM cleanly via O(1) ID lookups
    if (typeof document !== 'undefined') {
      const legacyHud = document.getElementById('autobrow-chatgpt-hud');
      if (legacyHud) legacyHud.remove();
      const oldBatchHud = document.getElementById('autobrow-batch-hud');
      if (oldBatchHud) oldBatchHud.remove();
    }

    const existing = document.getElementById('autobrow-excel-hud');
    if (existing) {
      if (manualLaunch) {
        existing.setAttribute?.('data-autobrow-manual', '1');
      }
      existing.removeAttribute?.('data-autobrow-hidden');
      existing.style.display = 'block';
      // Brief visual highlight to draw user attention
      existing.style.outline = '3px solid #6366f1';
      setTimeout(() => {
        if (existing) existing.style.outline = 'none';
      }, 1500);
      return;
    }

    const hud = document.createElement('div');
    hud.id = 'autobrow-excel-hud';
    if (manualLaunch) {
      hud.setAttribute('data-autobrow-manual', '1');
    }
    
    // Auto-detect initial theme based on ChatGPT/host page or stored preference
    const initialTheme = (() => {
      try {
        const stored = localStorage.getItem('autobrow_hud_theme');
        if (stored === 'dark' || stored === 'light') return stored;
      } catch {}
      if (typeof document !== 'undefined') {
        if (document.documentElement?.classList?.contains?.('dark') || document.body?.classList?.contains?.('dark')) {
          return 'dark';
        }
      }
      return 'light';
    })();
    hud.setAttribute('data-hud-theme', initialTheme);

    hud.style.cssText = `
      position: fixed;
      top: 16px;
      right: 16px;
      width: 380px;
      max-width: 95vw;
      background: var(--hud-bg, rgba(255, 255, 255, 0.96));
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      color: var(--hud-text, #0f172a);
      border: 1px solid var(--hud-border, rgba(203, 213, 225, 0.9));
      border-radius: 12px;
      box-shadow: 0 20px 45px -12px rgba(15, 23, 42, 0.25), 0 0 0 1px rgba(15, 23, 42, 0.05);
      z-index: 2147483647;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 12px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
      overflow: hidden;
      transition: opacity 0.15s ease;
    `;

    hud.innerHTML = `
      <style>
        #autobrow-excel-hud {
          --hud-bg: rgba(255, 255, 255, 0.97);
          --hud-text: #0f172a;
          --hud-muted: #64748b;
          --hud-border: #cbd5e1;
          --hud-subcard-bg: #f8fafc;
          --hud-subcard-border: #e2e8f0;
          --hud-input-bg: #ffffff;
          --hud-input-border: #cbd5e1;
          --hud-status-bg: #f1f5f9;
          --hud-status-border: #e2e8f0;
          --hud-status-text: #0f172a;
          --hud-accent: #4f46e5;
          --hud-success: #15803d;
          --hud-success-bg: #f0fdf4;
          --hud-success-border: #86efac;
          --hud-danger: #dc2626;
          --hud-warn: #d97706;
          --hud-badge-active-bg: #e0e7ff;
          --hud-badge-active-text: #3730a3;
        }
        #autobrow-excel-hud[data-hud-theme="dark"] {
          --hud-bg: rgba(15, 23, 42, 0.97);
          --hud-text: #f1f5f9;
          --hud-muted: #94a3b8;
          --hud-border: #334155;
          --hud-subcard-bg: #131b2b;
          --hud-subcard-border: #1e293b;
          --hud-input-bg: #0b0f19;
          --hud-input-border: #334155;
          --hud-status-bg: #131b2b;
          --hud-status-border: #334155;
          --hud-status-text: #f1f5f9;
          --hud-accent: #818cf8;
          --hud-success: #34d399;
          --hud-success-bg: rgba(16, 185, 129, 0.12);
          --hud-success-border: rgba(52, 211, 153, 0.32);
          --hud-danger: #f87171;
          --hud-warn: #fbbf24;
          --hud-badge-active-bg: rgba(99, 102, 241, 0.22);
          --hud-badge-active-text: #c7d2fe;
        }
        #autobrow-excel-hud, #autobrow-excel-hud * {
          box-sizing: border-box;
          font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        }
        #autobrow-excel-hud input:not([type="checkbox"]),
        #autobrow-excel-hud select {
          background: var(--hud-input-bg) !important;
          color: var(--hud-text) !important;
          border: 1px solid var(--hud-input-border) !important;
          border-radius: 7px;
          padding: 5px 9px;
          font-size: 12px;
          width: 100%;
          outline: none;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        #autobrow-excel-hud[data-hud-theme="dark"] select option {
          background: #0f172a;
          color: #f1f5f9;
        }
        #autobrow-excel-hud input:focus,
        #autobrow-excel-hud select:focus {
          border-color: #6366f1 !important;
          box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.22) !important;
        }
        #autobrow-excel-hud input[type="checkbox"] {
          width: 14px;
          height: 14px;
          accent-color: #4f46e5;
          cursor: pointer;
        }
      </style>

      <div id="autobrow-hud-header" style="background: linear-gradient(135deg, #4f46e5 0%, #4338ca 100%); color: white; padding: 9px 12px; font-weight: 600; display: flex; align-items: center; justify-content: space-between; cursor: move; user-select: none;">
        <div id="autobrow-header-title-wrap" style="display: flex; align-items: center; gap: 7px;">
          <span style="font-size: 14px;">📊</span>
          <span id="autobrow-header-title" style="font-size: 13px; letter-spacing: -0.01em;">Excel Batch HUD</span>
          <span id="autobrow-row-badge" style="font-size: 11px; background: rgba(255, 255, 255, 0.18); color: white; padding: 1px 7px; border-radius: 9999px; font-weight: 600; font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums;">0 rows</span>
        </div>
        <div id="autobrow-header-controls" style="display: flex; align-items: center; gap: 4px;">
          <button id="autobrow-btn-theme" title="Toggle Light / Dark Theme" style="background: rgba(255,255,255,0.14); border: 1px solid rgba(255,255,255,0.2); color: white; cursor: pointer; font-size: 11px; padding: 2px 6px; border-radius: 6px;">🌙</button>
          <button id="autobrow-btn-minimize" title="Minimize to Edge Pill / Expand" style="background: rgba(255,255,255,0.14); border: 1px solid rgba(255,255,255,0.2); color: white; cursor: pointer; font-size: 12px; font-weight: 600; padding: 2px 7px; border-radius: 6px;">−</button>
          <button id="autobrow-btn-close" title="Close" style="background: rgba(255,255,255,0.14); border: 1px solid rgba(255,255,255,0.2); color: white; cursor: pointer; font-size: 12px; font-weight: 600; padding: 2px 7px; border-radius: 6px;">✕</button>
        </div>
      </div>

      <div id="autobrow-hud-body" style="padding: 12px; display: flex; flex-direction: column; gap: 9px; max-height: 80vh; overflow-y: auto;">
        <!-- Active Task Session & Multi-Task Management -->
        <div id="autobrow-task-container" style="background: var(--hud-subcard-bg); border: 1px solid var(--hud-subcard-border); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 5px;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <label style="font-size: 11px; font-weight: 600; color: var(--hud-muted); display: flex; align-items: center; gap: 5px;">
              <span>📁 Task Session</span>
            </label>
            <div style="display: flex; gap: 6px; align-items: center;">
              <button id="autobrow-btn-delete-task" title="Delete current task from memory" style="display: none; background: none; border: none; color: var(--hud-danger); font-size: 11px; font-weight: 600; cursor: pointer; padding: 0 2px;">🗑️ Delete</button>
            </div>
          </div>
          <select id="autobrow-task-select" style="width: 100%; font-size: 12px; cursor: pointer;">
            <option value="new">+ Upload New File / Start New Task</option>
          </select>
        </div>

        <!-- Live Mini-Table & Recent Progress Drawer -->
        <div id="autobrow-live-table-container" style="background: var(--hud-subcard-bg); border: 1px solid var(--hud-subcard-border); border-radius: 8px; overflow: hidden;">
          <div id="autobrow-live-table-header" style="padding: 7px 10px; display: flex; align-items: center; justify-content: space-between; cursor: pointer; user-select: none;">
            <span style="font-size: 12px; font-weight: 600; color: var(--hud-text); display: flex; align-items: center; gap: 6px;">
              <span>📋 Queue &amp; Recent Rows</span>
              <span id="autobrow-live-table-badge" style="font-size: 11px; background: #4f46e5; color: white; padding: 1px 6px; border-radius: 9999px; font-weight: 600; font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums;">0/0</span>
            </span>
            <span id="autobrow-live-table-toggle-icon" style="font-size: 11px; color: var(--hud-muted); font-weight: 600;">▶</span>
          </div>
          <div id="autobrow-live-table-body" style="display: none; max-height: 180px; overflow-y: auto; padding: 6px 8px; flex-direction: column; gap: 4px; border-top: 1px solid var(--hud-subcard-border);">
            <div style="font-size: 11px; color: var(--hud-muted); padding: 4px; text-align: center;">No rows loaded yet. Upload a file below.</div>
          </div>
        </div>

        <div>
          <label style="display: block; font-size: 11px; font-weight: 600; color: var(--hud-muted); margin-bottom: 4px;">
            1. Spreadsheet (.xlsx, .csv)
          </label>
          <input type="file" id="autobrow-file-input" accept=".xlsx, .xls, .csv, .txt, .tsv" style="display: block; width: 100%; font-size: 12px; border: 1px dashed var(--hud-input-border); padding: 7px 8px; border-radius: 8px; background: var(--hud-subcard-bg); cursor: pointer;" />
        </div>

        <!-- Worksheet Selection (shown for multi-sheet Excel files) -->
        <div id="autobrow-sheet-container" style="display: none; flex-direction: column; gap: 4px;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <label style="font-size: 11px; font-weight: 600; color: var(--hud-muted);">
              2. Worksheet
            </label>
            <span id="autobrow-sheet-count" style="font-size: 11px; color: var(--hud-accent); font-weight: 600;"></span>
          </div>
          <select id="autobrow-sheet-select" style="width: 100%; font-size: 12px; cursor: pointer;">
          </select>
        </div>

        <!-- Column Selection & Header Row Controls -->
        <div id="autobrow-col-container" style="display: none; flex-direction: column; gap: 6px;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <label style="font-size: 11px; font-weight: 600; color: var(--hud-muted);">
              3. Prompt Column
            </label>
            <label style="font-size: 11px; color: var(--hud-muted); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 500;">
              <input type="checkbox" id="autobrow-skip-header" checked style="cursor: pointer;" />
              Skip Header
            </label>
          </div>
          <select id="autobrow-col-select" style="width: 100%; font-size: 12px; cursor: pointer;">
          </select>

          <!-- Custom Multi-Column Combination Box -->
          <div id="autobrow-custom-cols-box" style="display: none; background: var(--hud-success-bg); border: 1px solid var(--hud-success-border); border-radius: 8px; padding: 8px 10px; flex-direction: column; gap: 6px;">
            <div style="display: flex; gap: 8px; align-items: flex-end;">
              <div style="flex: 2;">
                <label style="font-size: 11px; font-weight: 600; color: var(--hud-success); display: block; margin-bottom: 3px;">
                  Columns to Combine (e.g. 1, 2 or A, C):
                </label>
                <input id="autobrow-custom-cols-input" type="text" value="1, 2" placeholder="e.g. 1, 3 or A, B, C" style="width: 100%; font-size: 12px;" />
              </div>
              <div style="flex: 1.3;">
                <label style="font-size: 11px; font-weight: 600; color: var(--hud-success); display: block; margin-bottom: 3px;">
                  Delimiter:
                </label>
                <select id="autobrow-custom-delim-select" style="width: 100%; font-size: 12px; cursor: pointer;">
                  <option value=" ">Space ( )</option>
                  <option value="\n">Newline</option>
                  <option value=", ">Comma (, )</option>
                  <option value=" - ">Dash ( - )</option>
                  <option value=" | ">Pipe ( | )</option>
                  <option value="custom">Custom...</option>
                </select>
              </div>
            </div>
            <div id="autobrow-custom-delim-custom-wrap" style="display: none;">
              <input id="autobrow-custom-delim-custom-input" type="text" placeholder="Type custom delimiter (e.g. :: or ->)" style="width: 100%; font-size: 12px;" />
            </div>
          </div>

          <div id="autobrow-preview-box" style="background: var(--hud-subcard-bg); border: 1px solid var(--hud-subcard-border); border-radius: 8px; padding: 7px 10px; font-size: 12px; color: var(--hud-muted); max-height: 56px; overflow-y: auto; line-height: 1.4;">
            <strong style="color: var(--hud-accent); font-weight: 600;">Preview:</strong> <span id="autobrow-preview-text" style="color: var(--hud-text);">...</span>
          </div>
        </div>

        <div id="autobrow-status-bar" style="background: var(--hud-status-bg); border: 1px solid var(--hud-status-border); border-radius: 8px; padding: 8px 10px; font-size: 12px; color: var(--hud-status-text); min-height: 36px; display: flex; align-items: center; line-height: 1.4;">
          Upload your Excel file to begin (up to 500 rows supported).
        </div>

        <!-- Compact Automation Timing, Advanced Selectors & Active Button Guard Section -->
        <details style="font-size: 11px; background: var(--hud-subcard-bg); border: 1px solid var(--hud-subcard-border); border-radius: 8px; padding: 7px 10px;">
          <summary style="cursor: pointer; font-weight: 600; color: var(--hud-text); user-select: none; font-size: 12px; display: flex; align-items: center; justify-content: space-between;">
            <span>⚙️ Timing &amp; Options</span>
            <span style="font-size: 11px; font-weight: 500; color: var(--hud-muted);">Expand</span>
          </summary>

          <!-- Timing Controls Grid -->
          <div style="margin-top: 8px; display: grid; grid-template-columns: 1fr 1fr; gap: 7px;">
            <div>
              <label style="font-weight: 500; font-size: 11px; color: var(--hud-muted); display: block; margin-bottom: 2px;">Check / Retry (s):</label>
              <input id="autobrow-wait-seconds" type="number" min="3" max="60" value="10" title="Checks generation status and retries submission every 10 seconds (never waits a rigid 60s)" />
            </div>
            <div>
              <label style="font-weight: 500; font-size: 11px; color: var(--hud-muted); display: block; margin-bottom: 2px;">Send Delay (s):</label>
              <input id="autobrow-send-delay-seconds" type="number" min="1" max="30" value="3" />
            </div>
            <div>
              <label style="font-weight: 500; font-size: 11px; color: var(--hud-muted); display: block; margin-bottom: 2px;">Cooldown (s):</label>
              <input id="autobrow-cooldown-seconds" type="number" min="0" max="60" value="2" />
            </div>
            <div>
              <label style="font-weight: 500; font-size: 11px; color: var(--hud-muted); display: block; margin-bottom: 2px;">Max Stop Wait (s):</label>
              <input id="autobrow-busy-timeout-seconds" type="number" min="10" max="300" value="120" title="Safety timeout while ChatGPT's Stop button is active before proceeding" />
            </div>
            <div style="grid-column: span 2;">
              <label style="font-weight: 500; font-size: 11px; color: var(--hud-muted); display: block; margin-bottom: 2px;">Error Auto-Retry (s):</label>
              <input id="autobrow-error-retry-seconds" type="number" min="5" max="3600" value="30" title="First 5 retries run every N seconds (default 30s). If errors remain unresolved after 5 retries, waits 15 minutes (900s) before retrying again infinitely." />
            </div>
          </div>
          <div style="padding-top: 6px; margin-top: 6px; border-top: 1px dashed var(--hud-subcard-border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px;">
            <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 500;" title="Checks if ChatGPT's Stop button is still active before continuing to the next row">
              <input type="checkbox" id="autobrow-wait-for-stop" checked style="cursor: pointer;" />
              <span>Wait for Stop</span>
            </label>
            <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 500;" title="Hold on current row until error is cleared AND a new generated image appears before pasting next prompt">
              <input type="checkbox" id="autobrow-require-image" checked style="cursor: pointer;" />
              <span>Require image</span>
            </label>
            <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 500;">
              <input type="checkbox" id="autobrow-download-toggle" style="cursor: pointer;" />
              <span>Auto-download</span>
            </label>
          </div>
          <div style="padding-top: 6px; margin-top: 6px; border-top: 1px dashed var(--hud-subcard-border); display: flex; align-items: center; justify-content: space-between;">
            <label style="font-size: 11px; color: var(--hud-success); font-weight: 600; display: flex; align-items: center; gap: 6px; cursor: pointer; user-select: none;" title="Keep running uninterrupted in background tab, minimized browser, or when other OS windows are in focus">
              <input type="checkbox" id="autobrow-background-mode" checked style="cursor: pointer;" />
              <span>⚡ Background Tab Keep-Alive</span>
            </label>
          </div>
        </details>

        <!-- Collapsible Prompt Suffix & Post-Batch Audit Prompt (collapsed by default) -->
        <details id="autobrow-prompt-extras-details" style="font-size: 11px; background: var(--hud-subcard-bg); border: 1px solid var(--hud-subcard-border); border-radius: 8px; padding: 7px 10px;">
          <summary style="cursor: pointer; font-weight: 600; color: var(--hud-text); user-select: none; font-size: 12px; display: flex; align-items: center; justify-content: space-between;">
            <span>📝 Prompt Suffix &amp; Post-Batch</span>
            <span id="autobrow-extras-badge" style="font-size: 11px; font-weight: 500; color: var(--hud-accent);">Suffix + Post</span>
          </summary>
          <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 8px;">
            <div style="display: flex; flex-direction: column; gap: 4px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
                <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 600;">
                  <input type="checkbox" id="autobrow-suffix-enabled" checked style="cursor: pointer;" />
                  <span>Append instruction to every prompt</span>
                </label>
                <button type="button" id="autobrow-btn-reset-suffix" style="background: none; border: none; color: var(--hud-accent); font-size: 11px; font-weight: 600; text-decoration: underline; cursor: pointer; padding: 0;">Reset</button>
              </div>
              <textarea id="autobrow-suffix-input" rows="2" spellcheck="false" style="width: 100%; resize: vertical; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 11px; padding: 5px 7px; border-radius: 6px; background: var(--hud-input-bg); color: var(--hud-text); border: 1px solid var(--hud-input-border); line-height: 1.35;"></textarea>
            </div>
            <div style="padding-top: 6px; border-top: 1px dashed var(--hud-subcard-border); display: flex; flex-direction: column; gap: 4px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
                <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 600;">
                  <input type="checkbox" id="autobrow-post-batch-enabled" checked style="cursor: pointer;" />
                  <span>Send audit prompt when batch completes</span>
                </label>
                <button type="button" id="autobrow-btn-reset-post-batch" style="background: none; border: none; color: var(--hud-accent); font-size: 11px; font-weight: 600; text-decoration: underline; cursor: pointer; padding: 0;">Reset</button>
              </div>
              <textarea id="autobrow-post-batch-input" rows="4" spellcheck="false" style="width: 100%; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; padding: 5px 7px; border-radius: 6px; background: var(--hud-input-bg); color: var(--hud-text); border: 1px solid var(--hud-input-border); line-height: 1.35;"></textarea>
            </div>
          </div>
        </details>

        <!-- Collapsible Re-run Specific Missed Rows / Scenes (collapsed by default) -->
        <details id="autobrow-rerun-details" style="font-size: 11px; background: var(--hud-subcard-bg); border: 1px solid var(--hud-subcard-border); border-radius: 8px; padding: 7px 10px;">
          <summary style="cursor: pointer; font-weight: 600; color: var(--hud-text); user-select: none; font-size: 12px; display: flex; align-items: center; justify-content: space-between;">
            <span>🔁 Re-run Missed Rows / Scenes</span>
            <span id="autobrow-rerun-badge" style="font-size: 11px; font-weight: 500; color: var(--hud-muted);">Optional</span>
          </summary>
          <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 6px;">
            <div style="font-size: 11px; color: var(--hud-muted); line-height: 1.35;">
              Paste missed scene/row numbers (one per line, commas, or ranges like <code style="color: var(--hud-accent);">1-5, 7, 32</code>). Runs only these rows and bypasses <i>Skip processed</i>.
            </div>
            <textarea id="autobrow-rerun-rows-input" rows="4" spellcheck="false" placeholder="1&#10;2&#10;7&#10;32&#10;58" style="width: 100%; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11.5px; padding: 6px 8px; border-radius: 6px; background: var(--hud-input-bg); color: var(--hud-text); border: 1px solid var(--hud-input-border); line-height: 1.4;"></textarea>
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
              <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 500;" title="Unchecked: 1 = 1st scene/prompt (Row 1 header already skipped). Checked: numbers are raw Excel row numbers where Row 1 is the header and Row 2 = 1st prompt.">
                <input type="checkbox" id="autobrow-rerun-excel-row-mode" style="cursor: pointer;" />
                <span>Excel Row # (Row 1 = Header)</span>
              </label>
              <button type="button" id="autobrow-btn-clear-rerun" style="background: none; border: none; color: var(--hud-danger); font-size: 11px; font-weight: 600; text-decoration: underline; cursor: pointer; padding: 0;">Clear</button>
            </div>
            <div id="autobrow-rerun-preview" style="display: none; font-size: 11px; color: var(--hud-accent); font-weight: 500; line-height: 1.35;"></div>
          </div>
        </details>

        <!-- Progress Tracking & Resume Controls -->
        <div id="autobrow-resume-banner" style="display: none; background: var(--hud-success-bg); border: 1px solid var(--hud-success-border); border-radius: 8px; padding: 8px 10px; font-size: 12px; color: var(--hud-success); flex-direction: column; gap: 5px;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <span id="autobrow-resume-text" style="font-weight: 600;">💾 0 of 0 rows processed.</span>
            <div style="display: flex; gap: 6px; align-items: center;">
              <button id="autobrow-btn-export" title="Export updated Excel file with Status column" style="display: none; background: #15803d; color: white !important; border: none; border-radius: 6px; padding: 3px 8px; font-size: 11px; font-weight: 600; cursor: pointer;">📥 Export</button>
              <button id="autobrow-btn-reset-progress" title="Reset saved progress and restart from Row 1" style="background: none; border: none; color: var(--hud-danger); font-size: 11px; font-weight: 600; text-decoration: underline; cursor: pointer; padding: 0;">Reset</button>
            </div>
          </div>
          <div style="display: flex; align-items: center; justify-content: space-between; padding-top: 4px; border-top: 1px dashed var(--hud-success-border);">
            <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; font-weight: 500;">
              <input type="checkbox" id="autobrow-skip-processed" checked style="cursor: pointer;" />
              <span>Skip processed</span>
            </label>
            <label style="font-size: 11px; color: var(--hud-text); display: flex; align-items: center; gap: 5px; font-weight: 500;">
              <span>Start row:</span>
              <input type="number" id="autobrow-start-row" min="1" value="1" style="width: 52px; padding: 2px 6px; font-size: 11px;" />
            </label>
          </div>
        </div>

        <div style="display: flex; gap: 7px;">
          <button id="autobrow-btn-start" disabled style="flex: 2; padding: 8px 12px; background: #4f46e5; color: #ffffff !important; border: none; border-radius: 8px; font-weight: 600; font-size: 12px; cursor: pointer; opacity: 0.5; transition: all 0.15s ease;">
            ▶ Start Loop
          </button>
          <button id="autobrow-btn-pause" disabled style="flex: 1; padding: 8px 10px; background: #d97706; color: #ffffff !important; border: none; border-radius: 8px; font-weight: 600; font-size: 12px; cursor: pointer; opacity: 0.5; transition: all 0.15s ease;">
            ⏸ Pause
          </button>
          <button id="autobrow-btn-stop" disabled style="flex: 1; padding: 8px 10px; background: #dc2626; color: #ffffff !important; border: none; border-radius: 8px; font-weight: 600; font-size: 12px; cursor: pointer; opacity: 0.5; transition: all 0.15s ease;">
            ⏹ Stop
          </button>
        </div>
      </div>
    `;

    const initialThemeBtn = hud.querySelector('#autobrow-btn-theme') as HTMLElement | null;
    if (initialThemeBtn) {
      initialThemeBtn.textContent = initialTheme === 'dark' ? '☀️' : '🌙';
    }
    document.body.appendChild(hud);
    this.attachEventListeners(hud);
  }

  private attachEventListeners(hud: HTMLElement): void {
    const header = hud.querySelector('#autobrow-hud-header') as HTMLElement;
    const body = hud.querySelector('#autobrow-hud-body') as HTMLElement;
    const btnClose = hud.querySelector('#autobrow-btn-close') as HTMLElement;
    const btnMinimize = hud.querySelector('#autobrow-btn-minimize') as HTMLElement;
    const btnTheme = hud.querySelector('#autobrow-btn-theme') as HTMLElement | null;
    const fileInput = hud.querySelector('#autobrow-file-input') as HTMLInputElement;
    const statusBar = hud.querySelector('#autobrow-status-bar') as HTMLElement;
    const btnStart = hud.querySelector('#autobrow-btn-start') as HTMLButtonElement;
    const btnPause = hud.querySelector('#autobrow-btn-pause') as HTMLButtonElement;
    const btnStop = hud.querySelector('#autobrow-btn-stop') as HTMLButtonElement;
    const colContainer = hud.querySelector('#autobrow-col-container') as HTMLElement;
    const colSelect = hud.querySelector('#autobrow-col-select') as HTMLSelectElement;
    const sheetContainer = hud.querySelector('#autobrow-sheet-container') as HTMLElement;
    const sheetSelect = hud.querySelector('#autobrow-sheet-select') as HTMLSelectElement;
    const sheetCountBadge = hud.querySelector('#autobrow-sheet-count') as HTMLElement;
    const skipHeaderCheckbox = hud.querySelector('#autobrow-skip-header') as HTMLInputElement;
    const previewBox = hud.querySelector('#autobrow-preview-box') as HTMLElement;
    const previewText = hud.querySelector('#autobrow-preview-text') as HTMLElement;
    const rowBadge = hud.querySelector('#autobrow-row-badge') as HTMLElement;
    const customColsBox = hud.querySelector('#autobrow-custom-cols-box') as HTMLElement;
    const customColsInput = hud.querySelector('#autobrow-custom-cols-input') as HTMLInputElement;
    const customDelimSelect = hud.querySelector('#autobrow-custom-delim-select') as HTMLSelectElement;
    const customDelimWrap = hud.querySelector('#autobrow-custom-delim-custom-wrap') as HTMLElement;
    const customDelimInput = hud.querySelector('#autobrow-custom-delim-custom-input') as HTMLInputElement;
    const btnResetProgress = hud.querySelector('#autobrow-btn-reset-progress') as HTMLElement | null;
    const btnExport = hud.querySelector('#autobrow-btn-export') as HTMLElement | null;
    const startRowInput = hud.querySelector('#autobrow-start-row') as HTMLInputElement | null;
    const skipProcessedCheckbox = hud.querySelector('#autobrow-skip-processed') as HTMLInputElement | null;
    const taskSelect = hud.querySelector('#autobrow-task-select') as HTMLSelectElement | null;
    const btnDeleteTask = hud.querySelector('#autobrow-btn-delete-task') as HTMLElement | null;
    const rerunInput = hud.querySelector('#autobrow-rerun-rows-input') as HTMLTextAreaElement | null;
    const rerunExcelModeCheckbox = hud.querySelector('#autobrow-rerun-excel-row-mode') as HTMLInputElement | null;
    const rerunBadge = hud.querySelector('#autobrow-rerun-badge') as HTMLElement | null;
    const rerunPreview = hud.querySelector('#autobrow-rerun-preview') as HTMLElement | null;
    const btnClearRerun = hud.querySelector('#autobrow-btn-clear-rerun') as HTMLElement | null;
    const extrasBadge = hud.querySelector('#autobrow-extras-badge') as HTMLElement | null;
    const suffixEnabledCheckbox = hud.querySelector('#autobrow-suffix-enabled') as HTMLInputElement | null;
    const suffixInput = hud.querySelector('#autobrow-suffix-input') as HTMLTextAreaElement | null;
    const btnResetSuffix = hud.querySelector('#autobrow-btn-reset-suffix') as HTMLElement | null;
    const postBatchEnabledCheckbox = hud.querySelector('#autobrow-post-batch-enabled') as HTMLInputElement | null;
    const postBatchInput = hud.querySelector('#autobrow-post-batch-input') as HTMLTextAreaElement | null;
    const btnResetPostBatch = hud.querySelector('#autobrow-btn-reset-post-batch') as HTMLElement | null;

    const initialExtras = ExcelBatchRunner.loadPromptExtras();
    if (suffixEnabledCheckbox) suffixEnabledCheckbox.checked = initialExtras.suffixEnabled;
    if (suffixInput) suffixInput.value = initialExtras.suffixText;
    if (postBatchEnabledCheckbox) postBatchEnabledCheckbox.checked = initialExtras.postBatchEnabled;
    if (postBatchInput) postBatchInput.value = initialExtras.postBatchText;

    const updatePromptPreviewText = () => {
      if (!previewText || this.rows.length === 0) return;
      const sampleComposed = this.composePromptWithSuffix(
        this.rows[0],
        suffixInput?.value ?? '',
        suffixEnabledCheckbox?.checked ?? false
      );
      previewText.innerText =
        sampleComposed.length > 120 ? `"${sampleComposed.slice(0, 120)}..."` : `"${sampleComposed}"`;
    };

    const refreshPromptExtrasUI = () => {
      const sOn = Boolean(suffixEnabledCheckbox?.checked && (suffixInput?.value || '').trim());
      const pOn = Boolean(postBatchEnabledCheckbox?.checked && (postBatchInput?.value || '').trim());
      if (extrasBadge) {
        if (sOn && pOn) {
          extrasBadge.innerText = 'Suffix + Post';
          extrasBadge.style.color = 'var(--hud-accent)';
        } else if (sOn) {
          extrasBadge.innerText = 'Suffix ON';
          extrasBadge.style.color = 'var(--hud-accent)';
        } else if (pOn) {
          extrasBadge.innerText = 'Post ON';
          extrasBadge.style.color = 'var(--hud-accent)';
        } else {
          extrasBadge.innerText = 'Off';
          extrasBadge.style.color = 'var(--hud-muted)';
        }
      }
      ExcelBatchRunner.savePromptExtras({
        suffixEnabled: Boolean(suffixEnabledCheckbox?.checked),
        suffixText: suffixInput?.value ?? ExcelBatchRunner.DEFAULT_PROMPT_SUFFIX,
        postBatchEnabled: Boolean(postBatchEnabledCheckbox?.checked),
        postBatchText: postBatchInput?.value ?? ExcelBatchRunner.DEFAULT_POST_BATCH_PROMPT,
      });
      updatePromptPreviewText();
    };

    if (suffixEnabledCheckbox) suffixEnabledCheckbox.addEventListener('change', refreshPromptExtrasUI);
    if (suffixInput) suffixInput.addEventListener('input', refreshPromptExtrasUI);
    if (postBatchEnabledCheckbox) postBatchEnabledCheckbox.addEventListener('change', refreshPromptExtrasUI);
    if (postBatchInput) postBatchInput.addEventListener('input', refreshPromptExtrasUI);
    if (btnResetSuffix) {
      btnResetSuffix.addEventListener('click', () => {
        if (suffixEnabledCheckbox) suffixEnabledCheckbox.checked = true;
        if (suffixInput) suffixInput.value = ExcelBatchRunner.DEFAULT_PROMPT_SUFFIX;
        refreshPromptExtrasUI();
      });
    }
    if (btnResetPostBatch) {
      btnResetPostBatch.addEventListener('click', () => {
        if (postBatchEnabledCheckbox) postBatchEnabledCheckbox.checked = true;
        if (postBatchInput) postBatchInput.value = ExcelBatchRunner.DEFAULT_POST_BATCH_PROMPT;
        refreshPromptExtrasUI();
      });
    }
    refreshPromptExtrasUI();

    const getParsedRerunTargets = (): { indices: number[]; outOfRange: number[] } => {
      const raw = rerunInput?.value || '';
      if (!raw.trim()) return { indices: [], outOfRange: [] };
      return this.parseRowNumberList(raw, this.rows.length, {
        excelRowMode: Boolean(rerunExcelModeCheckbox?.checked),
        skipHeader: this.skipHeader,
      });
    };

    const refreshRerunPreview = () => {
      const raw = rerunInput?.value || '';
      if (!raw.trim()) {
        if (rerunBadge) {
          rerunBadge.innerText = 'Optional';
          rerunBadge.style.color = 'var(--hud-muted)';
        }
        if (rerunPreview) {
          rerunPreview.style.display = 'none';
          rerunPreview.innerText = '';
        }
        if (!this.isRunning) {
          this.updateProgressUI();
        }
        return;
      }

      const { indices, outOfRange } = getParsedRerunTargets();
      if (rerunBadge) {
        rerunBadge.innerText = indices.length > 0 ? `${indices.length} selected` : '0 matched';
        rerunBadge.style.color = indices.length > 0 ? 'var(--hud-accent)' : 'var(--hud-danger)';
      }
      if (rerunPreview) {
        rerunPreview.style.display = 'block';
        if (indices.length > 0) {
          const sample = indices
            .slice(0, 8)
            .map((idx) => `#${idx + 1}`)
            .join(', ');
          const extra = indices.length > 8 ? ` … #${indices[indices.length - 1] + 1}` : '';
          const ignoredNote =
            outOfRange.length > 0 ? ` (${outOfRange.length} out of range/header ignored)` : '';
          rerunPreview.style.color = 'var(--hud-accent)';
          rerunPreview.innerText = `✓ Targeting ${indices.length} row${indices.length === 1 ? '' : 's'}: ${sample}${extra}${ignoredNote}`;
        } else {
          rerunPreview.style.color = 'var(--hud-danger)';
          rerunPreview.innerText =
            this.rows.length === 0
              ? 'Load an Excel file first to match row numbers.'
              : `No valid row numbers matched (loaded rows: 1–${this.rows.length}).`;
        }
      }
      if (btnStart && !this.isRunning && this.rows.length > 0) {
        if (indices.length > 0) {
          btnStart.innerText = `▶ Re-run ${indices.length} Selected Row${indices.length === 1 ? '' : 's'}`;
        } else {
          this.updateProgressUI();
        }
      }
    };

    if (rerunInput) {
      rerunInput.addEventListener('input', refreshRerunPreview);
    }
    if (rerunExcelModeCheckbox) {
      rerunExcelModeCheckbox.addEventListener('change', refreshRerunPreview);
    }
    if (btnClearRerun) {
      btnClearRerun.addEventListener('click', () => {
        if (rerunInput) rerunInput.value = '';
        refreshRerunPreview();
      });
    }

    if (btnTheme) {
      btnTheme.addEventListener('click', () => {
        const currentTheme = hud.getAttribute('data-hud-theme') || 'light';
        const newTheme = currentTheme === 'light' ? 'dark' : 'light';
        hud.setAttribute('data-hud-theme', newTheme);
        btnTheme.innerText = newTheme === 'dark' ? '☀️' : '🌙';
        try {
          localStorage.setItem('autobrow_hud_theme', newTheme);
        } catch {}
      });
    }

    if (taskSelect) {
      taskSelect.addEventListener('change', async () => {
        const val = taskSelect.value;
        if (val === 'new') {
          this.resetToNewTask();
        } else {
          const tasks = await ExcelBatchRunner.getStoredTasks();
          if (tasks[val]) {
            this.loadTask(tasks[val]);
            await ExcelBatchRunner.setStoredActiveTaskId(val);
          }
        }
      });
    }

    if (btnDeleteTask) {
      btnDeleteTask.addEventListener('click', async () => {
        if (!this.currentTaskId) return;
        const confirmMsg = `Delete task "${this.currentFileName || 'Current Task'}" and its saved spreadsheet from memory?`;
        if (typeof confirm === 'undefined' || confirm(confirmMsg)) {
          await this.deleteTask(this.currentTaskId);
          await this.updateTaskDropdown();
        }
      });
    }

    // Draggable window support
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let initialX = 0;
    let initialY = 0;

    header.addEventListener('mousedown', (e: MouseEvent) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON') return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = hud.getBoundingClientRect();
      initialX = rect.left;
      initialY = rect.top;

      const onMouseMove = (moveEvent: MouseEvent) => {
        if (!isDragging) return;
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        hud.style.left = `${Math.max(10, initialX + dx)}px`;
        hud.style.top = `${Math.max(10, initialY + dy)}px`;
        hud.style.right = 'auto';
      };

      const onMouseUp = () => {
        isDragging = false;
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove, { passive: true });
      window.addEventListener('mouseup', onMouseUp);
    });

    // Close button
    btnClose.addEventListener('click', () => {
      this.shouldStop = true;
      BackgroundKeepAliveEngine.release();
      hud.remove();
    });

    // Minimize button & mini-pill edge docking
    let isMinimized = false;
    const titleSpan = hud.querySelector('#autobrow-header-title') as HTMLElement | null;

    const setMinimizedState = (minimized: boolean) => {
      isMinimized = minimized;
      if (isMinimized) {
        // Collapse to edge mini-pill
        hud.style.width = 'auto';
        hud.style.maxWidth = '300px';
        hud.style.borderRadius = '9999px';
        hud.style.boxShadow = '0 10px 25px -5px rgba(0, 0, 0, 0.4), 0 0 0 2px rgba(99, 102, 241, 0.6)';
        header.style.borderRadius = '9999px';
        header.style.padding = '6px 14px';
        header.style.gap = '8px';
        if (titleSpan) titleSpan.style.display = 'none';
        if (btnTheme) btnTheme.style.display = 'none';
        body.style.display = 'none';
        btnMinimize.innerText = '⛶';
        btnMinimize.title = 'Expand Full HUD';
      } else {
        // Expand to full card
        hud.style.width = '380px';
        hud.style.maxWidth = '95vw';
        hud.style.borderRadius = '12px';
        hud.style.boxShadow = '0 20px 45px -12px rgba(15, 23, 42, 0.22), 0 0 0 1px rgba(15, 23, 42, 0.05)';
        header.style.borderRadius = '0';
        header.style.padding = '9px 12px';
        header.style.gap = '0';
        if (titleSpan) titleSpan.style.display = 'inline';
        if (btnTheme) btnTheme.style.display = 'inline-block';
        body.style.display = 'flex';
        btnMinimize.innerText = '−';
        btnMinimize.title = 'Minimize to Edge Pill';
      }
    };

    btnMinimize.addEventListener('click', (e) => {
      e.stopPropagation();
      setMinimizedState(!isMinimized);
    });

    // Clicking header when in mini-pill mode expands back
    header.addEventListener('click', (e) => {
      if (isMinimized && (e.target as HTMLElement).tagName !== 'BUTTON') {
        setMinimizedState(false);
      }
    });

    // Live Queue Mini-Table accordion toggle
    const liveTableHeader = hud.querySelector('#autobrow-live-table-header') as HTMLElement | null;
    const liveTableBody = hud.querySelector('#autobrow-live-table-body') as HTMLElement | null;
    const liveTableIcon = hud.querySelector('#autobrow-live-table-toggle-icon') as HTMLElement | null;
    let isLiveTableOpen = false;

    if (liveTableHeader && liveTableBody) {
      liveTableHeader.addEventListener('click', () => {
        isLiveTableOpen = !isLiveTableOpen;
        liveTableBody.style.display = isLiveTableOpen ? 'flex' : 'none';
        if (liveTableIcon) liveTableIcon.innerText = isLiveTableOpen ? '▼' : '▶';
        if (isLiveTableOpen) this.renderLiveTable(true);
      });
    }

    let lastStatusKey = '';
    let lastBadgeText = '';
    const setStatus = (content: string | Array<string | RichSegment>, cacheKey?: string) => {
      const key = cacheKey ?? (typeof content === 'string' ? content : JSON.stringify(content));
      if (key === lastStatusKey) return;
      lastStatusKey = key;
      if (typeof content === 'string') {
        setMultilineText(statusBar, content);
      } else {
        renderSegments(statusBar, content);
      }
    };
    const setBadge = (text: string) => {
      if (!rowBadge || text === lastBadgeText) return;
      lastBadgeText = text;
      rowBadge.innerText = text;
    };

    const getActiveDelimiter = (): string => {
      if (!customDelimSelect) return ' ';
      if (customDelimSelect.value === 'custom') {
        return customDelimInput?.value ?? ' ';
      }
      if (customDelimSelect.value === '\\n') {
        return '\n';
      }
      return customDelimSelect.value;
    };

    // Helper to refresh rows based on current dropdown, custom column selection, and skip header
    const updateRowsState = () => {
      this.selectedMode = colSelect.value || 'all_space';
      this.skipHeader = skipHeaderCheckbox.checked;

      let totalDetectedRows = 0;
      if (this.selectedMode === 'custom') {
        if (customColsBox) customColsBox.style.display = 'flex';
        const maxCols = this.rawTable.length > 0 ? this.getMaxCols(this.rawTable) : 26;
        const colIndices = this.parseColumnIndices(customColsInput?.value || '1, 2', maxCols);
        const delimiter = getActiveDelimiter();
        const allExtracted = this.extractRows(this.rawTable, 'custom', this.skipHeader, colIndices, delimiter, 0);
        totalDetectedRows = allExtracted.length;
        this.rows = allExtracted.slice(0, ExcelBatchRunner.MAX_BATCH_ROWS);
      } else {
        if (customColsBox) customColsBox.style.display = 'none';
        const allExtracted = this.extractRows(this.rawTable, this.selectedMode, this.skipHeader, undefined, ' ', 0);
        totalDetectedRows = allExtracted.length;
        this.rows = allExtracted.slice(0, ExcelBatchRunner.MAX_BATCH_ROWS);
      }

      setBadge(`${this.rows.length} rows`);
      btnStart.innerText = `▶ Start ${this.rows.length} Rows`;

      if (this.rows.length > 0) {
        updatePromptPreviewText();
        if (previewBox) previewBox.style.display = 'block';

        const statusSegs: Array<string | RichSegment> = [
          'Loaded ',
          { bold: true, text: String(this.rows.length) },
          ' prompts from ',
          this.currentSheetName ? 'sheet ' : 'file',
          ...(this.currentSheetName ? [{ bold: true, text: `"${this.currentSheetName}"` }] : []),
          ...(totalDetectedRows > ExcelBatchRunner.MAX_BATCH_ROWS
            ? [{ style: 'color:var(--hud-warn);', text: ` (capped at ${ExcelBatchRunner.MAX_BATCH_ROWS} of ${totalDetectedRows} rows)` }]
            : []),
          '.',
          { tag: 'br' },
          { style: 'color:var(--hud-success); font-weight:600;', text: '✓ Ready to automate!' },
        ];
        setStatus(statusSegs);
        btnStart.disabled = false;
        btnStart.style.opacity = '1';
      } else {
        if (previewBox) previewBox.style.display = 'none';
        setStatus([{ style: 'color:var(--hud-danger);', text: 'No rows detected. Try changing column or unchecking skip header.' }]);
        btnStart.disabled = true;
        btnStart.style.opacity = '0.5';
      }

      this.updateProgressUI();
      refreshRerunPreview();
    };

    colSelect.addEventListener('change', updateRowsState);
    skipHeaderCheckbox.addEventListener('change', updateRowsState);
    if (customColsInput) customColsInput.addEventListener('input', updateRowsState);
    if (customDelimSelect) {
      customDelimSelect.addEventListener('change', () => {
        if (customDelimWrap) customDelimWrap.style.display = customDelimSelect.value === 'custom' ? 'block' : 'none';
        updateRowsState();
      });
    }
    if (customDelimInput) customDelimInput.addEventListener('input', updateRowsState);

    if (btnResetProgress) {
      btnResetProgress.addEventListener('click', () => {
        if (typeof confirm === 'undefined' || confirm('Reset progress for this file and start over from Row 1?')) {
          this.processedRows.clear();
          this.postBatchChecked = false;
          this.clearSavedProgress(this.currentFileKey);
          if (this.statusColIdx !== -1) {
            const startR = this.skipHeader ? 1 : 0;
            for (let r = startR; r < this.rawTable.length; r++) {
              if (this.rawTable[r] && this.rawTable[r][this.statusColIdx] === 'Processed') {
                this.rawTable[r][this.statusColIdx] = '';
              }
            }
          }
          if (startRowInput) startRowInput.value = '1';
          this.saveCurrentTask({ syncCloud: true }).then(() => this.updateTaskDropdown()).catch(() => {});
          this.updateProgressUI();
          setStatus('Progress reset. Ready to start from Row 1.');
        }
      });
    }

    if (btnExport) {
      btnExport.addEventListener('click', () => {
        this.exportUpdatedWorkbook();
      });
    }

    if (startRowInput) {
      startRowInput.addEventListener('change', () => {
        const val = parseInt(startRowInput.value, 10);
        if (!isNaN(val) && val >= 1 && val <= this.rows.length) {
          const remaining = this.rows.length - (val - 1);
          btnStart.innerText = `▶ Start from Row ${val} (${remaining} left)`;
        }
      });
    }

    // Helper to populate columns dropdown and refresh preview for any 2D table
    const populateColumnsAndRows = (tableData: any[][]) => {
      this.rawTable = (tableData || []).filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''));

      if (this.rawTable.length === 0) {
        setStatus([{ style: 'color:var(--hud-danger);', text: 'No data rows detected in this sheet.' }]);
        btnStart.disabled = true;
        btnStart.style.opacity = '0.5';
        if (colContainer) colContainer.style.display = 'none';
        if (previewBox) previewBox.style.display = 'none';
        setBadge('0 rows');
        this.updateProgressUI();
        return;
      }

      const firstRow = this.rawTable[0] || [];

      // Detect if table already has a Status column
      this.statusColIdx = -1;
      this.processedRows.clear();

      for (let c = 0; c < firstRow.length; c++) {
        if (/^(status|autobrow_status|state|processed)$/i.test(String(firstRow[c] || '').trim())) {
          this.statusColIdx = c;
          break;
        }
      }

      // Check rows in table for existing "Processed" markings
      if (this.statusColIdx !== -1) {
        const startR = this.skipHeader ? 1 : 0;
        for (let r = startR; r < this.rawTable.length; r++) {
          const val = String(this.rawTable[r]?.[this.statusColIdx] || '').toLowerCase();
          if (val.includes('processed') || val.includes('done') || val.includes('completed')) {
            const rowIdx = this.skipHeader ? r - 1 : r;
            this.processedRows.add(rowIdx);
          }
        }
      }

      // Merge with persistent storage
      const savedSet = this.loadSavedProgress(this.currentFileKey);
      savedSet.forEach((idx) => this.processedRows.add(idx));

      // Smart column detection
      const bestModeInfo = this.detectBestColumnMode(this.rawTable);

      // Populate column dropdown via shared helper
      this.populateColumnDropdown(colSelect, this.rawTable, bestModeInfo.mode);
      skipHeaderCheckbox.checked = bestModeInfo.hasHeader;
      if (colContainer) colContainer.style.display = 'flex';

      // Refresh extracted rows & resume state
      updateRowsState();
      if (!this.currentTaskId) {
        this.currentTaskId = 'task_' + Date.now();
      }
      this.saveCurrentTask({ syncCloud: true }).then(() => this.updateTaskDropdown()).catch(() => {});
    };

    const loadSheetData = (sheetName: string, preParsedTable?: any[][]) => {
      if (!this.workbook) return;
      this.currentSheetName = sheetName;
      this.currentFileKey = this.getStorageKey(this.currentFileName, sheetName);
      const tableData = preParsedTable ?? this.getTableFromSheet(this.workbook, sheetName);
      populateColumnsAndRows(tableData);
    };

    if (sheetSelect) {
      sheetSelect.addEventListener('change', () => {
        loadSheetData(sheetSelect.value);
      });
    }

    // File Input change
    fileInput.addEventListener('change', async (e: Event) => {
      const files = (e.target as HTMLInputElement).files;
      if (!files || files.length === 0) return;
      const file = files[0];
      this.currentTaskId = 'task_' + Date.now();
      this.currentFileName = file.name;
      this.currentFileKey = this.getStorageKey(file.name, this.currentSheetName || '', file.size);

      setStatus(['Reading ', { bold: true, text: file.name }, '...']);

      try {
        const buffer = await file.arrayBuffer();
        let parsedWorkbook: XLSXTypes.WorkBook | null = null;

        try {
          parsedWorkbook = XLSX.read(buffer, {
            type: 'array',
            cellStyles: false,
            cellHTML: false,
            cellFormula: false,
            cellNF: false,
            bookVBA: false,
          });
        } catch {
          parsedWorkbook = null;
        }

        if (parsedWorkbook && parsedWorkbook.SheetNames && parsedWorkbook.SheetNames.length > 0) {
          this.workbook = parsedWorkbook;
          const sheetNames = this.getSheetNames(parsedWorkbook);
          const cachedSheetTables = new Map<string, any[][]>();

          if (sheetSelect) {
            clearElement(sheetSelect);
            sheetNames.forEach((name, idx) => {
              const table = this.getTableFromSheet(parsedWorkbook!, name);
              cachedSheetTables.set(name, table);
              const validRows = (table || []).filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''));
              const opt = document.createElement('option');
              opt.value = name;
              opt.innerText = `📑 Sheet ${idx + 1}: "${name}" (${validRows.length} rows)`;
              sheetSelect.appendChild(opt);
            });
          }

          if (sheetCountBadge) {
            sheetCountBadge.innerText = `${sheetNames.length} Sheet${sheetNames.length > 1 ? 's' : ''}`;
          }

          if (sheetContainer) {
            sheetContainer.style.display = 'flex';
          }

          // Automatically select and load the first sheet without re-parsing
          this.currentSheetName = sheetNames[0];
          this.currentFileKey = this.getStorageKey(file.name, sheetNames[0], file.size);
          if (sheetSelect) sheetSelect.value = sheetNames[0];
          loadSheetData(sheetNames[0], cachedSheetTables.get(sheetNames[0]));
        } else {
          // Plain CSV / Text fallback
          this.workbook = null;
          this.currentSheetName = '';
          this.currentFileKey = this.getStorageKey(file.name, 'csv', file.size);
          if (sheetContainer) sheetContainer.style.display = 'none';

          const text = new TextDecoder().decode(buffer);
          const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
          const tableData = lines.map((l) => l.split(',').map((cell) => cell.trim().replace(/^["']|["']$/g, '')));

          populateColumnsAndRows(tableData);
        }
      } catch (err: any) {
        renderSegments(statusBar, [{ style: 'color:var(--hud-danger);', text: `Failed to read file: ${err?.message || err}` }]);
      }
    });

    // Start button
    btnStart.addEventListener('click', async () => {
      if (this.isRunning && this.isPaused) {
        this.isPaused = false;
        const backgroundMode = (hud.querySelector('#autobrow-background-mode') as HTMLInputElement)?.checked ?? true;
        if (backgroundMode) {
          BackgroundKeepAliveEngine.engage();
        }
        btnPause.innerText = '⏸ Pause';
        renderSegments(statusBar, [`Resuming from row ${this.currentIndex + 1} of ${this.rows.length}...`]);
        if (rowBadge) rowBadge.innerText = `[${this.currentIndex + 1}/${this.rows.length}] Resumed`;
        return;
      }

      this.isRunning = true;
      this.isPaused = false;
      this.shouldStop = false;
      const myRunId = ++this.runGenerationId;
      this.currentIndex = 0;

      // Engage background keep-alive to prevent tab throttling / suspension when minimized or switched
      const backgroundMode = (hud.querySelector('#autobrow-background-mode') as HTMLInputElement)?.checked ?? true;
      if (backgroundMode) {
        BackgroundKeepAliveEngine.engage();
      }

      // Automatically collapse/minimize modal into floating edge mini-pill
      setMinimizedState(true);

      btnStart.disabled = true;
      btnStart.style.opacity = '0.5';
      btnPause.disabled = false;
      btnPause.style.opacity = '1';
      btnStop.disabled = false;
      btnStop.style.opacity = '1';

      const inputSelector = ExcelBatchRunner.DEFAULT_INPUT_SELECTOR;
      const imageSelector = ExcelBatchRunner.DEFAULT_IMAGE_SELECTOR;
      const sendDelaySeconds = Math.max(1, parseInt((hud.querySelector('#autobrow-send-delay-seconds') as HTMLInputElement)?.value, 10) || 3);
      const waitSeconds = Math.max(2, parseInt((hud.querySelector('#autobrow-wait-seconds') as HTMLInputElement)?.value, 10) || 60);
      const cooldownSeconds = Math.max(0, parseInt((hud.querySelector('#autobrow-cooldown-seconds') as HTMLInputElement)?.value, 10) || 2);
      const autoDownload = (hud.querySelector('#autobrow-download-toggle') as HTMLInputElement)?.checked || false;
      const waitForStop = (hud.querySelector('#autobrow-wait-for-stop') as HTMLInputElement)?.checked ?? true;
      const requireGeneratedImage = (hud.querySelector('#autobrow-require-image') as HTMLInputElement)?.checked ?? true;
      const busyTimeoutSeconds = Math.max(10, parseInt((hud.querySelector('#autobrow-busy-timeout-seconds') as HTMLInputElement)?.value, 10) || 120);
      const errorRetrySeconds = Math.max(5, parseInt((hud.querySelector('#autobrow-error-retry-seconds') as HTMLInputElement)?.value, 10) || 30);

      const skipProcessed = (hud.querySelector('#autobrow-skip-processed') as HTMLInputElement)?.checked ?? true;
      const startRowInputVal = parseInt((hud.querySelector('#autobrow-start-row') as HTMLInputElement)?.value, 10);
      let startIndex = (!isNaN(startRowInputVal) && startRowInputVal >= 1) ? startRowInputVal - 1 : 0;
      startIndex = Math.min(Math.max(0, startIndex), this.rows.length);

      // Optional Re-run Specific Rows / Scenes mode
      const rerunRawText = (hud.querySelector('#autobrow-rerun-rows-input') as HTMLTextAreaElement)?.value || '';
      const rerunParsed = rerunRawText.trim()
        ? this.parseRowNumberList(rerunRawText, this.rows.length, {
            excelRowMode: Boolean((hud.querySelector('#autobrow-rerun-excel-row-mode') as HTMLInputElement)?.checked),
            skipHeader: this.skipHeader,
          })
        : { indices: [], outOfRange: [] };
      const rerunIndexSet = rerunParsed.indices.length > 0 ? new Set<number>(rerunParsed.indices) : null;
      if (rerunRawText.trim() && !rerunIndexSet) {
        this.isRunning = false;
        BackgroundKeepAliveEngine.release();
        setMinimizedState(false);
        btnStart.disabled = false;
        btnStart.style.opacity = '1';
        btnPause.disabled = true;
        btnPause.style.opacity = '0.5';
        btnStop.disabled = true;
        btnStop.style.opacity = '0.5';
        setStatus([{ style: 'color:var(--hud-danger);', text: `No valid row numbers matched your Re-run list (valid range: 1–${this.rows.length}). Clear or adjust the list.` }]);
        return;
      }

      const runQueue: number[] = rerunIndexSet
        ? [...rerunParsed.indices]
        : Array.from({ length: Math.max(0, this.rows.length - startIndex) }, (_, k) => startIndex + k);
      if (runQueue.length > 0) {
        this.currentIndex = runQueue[0];
      }

      this.renderLiveTable();

      const getAssistantMessageCount = (): number => {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return 0;
        return document.querySelectorAll('[data-message-author-role="assistant"]').length;
      };

      const isRunCancelled = () => this.shouldStop || myRunId !== this.runGenerationId;

      const runErrorGuard = async (
        rowNum: number,
        allowManualFallback: boolean,
        onFallback?: () => void | Promise<void>,
        failureCount: number = 0
      ): Promise<'clear' | 'recovered' | 'pause' | 'stopped'> => {
        const errorInfo = this.detectChatError();
        if (!errorInfo.detected) {
          return 'clear';
        }

        if (errorInfo.isQuota || errorInfo.isCloudflare || errorInfo.isAuth) {
          ExcelBatchRunner.playChime('alert');
          this.isPaused = true;
          btnPause.innerText = '▶ Resume';
          const alertType = errorInfo.isQuota
            ? 'Quota Limit Reached'
            : errorInfo.isCloudflare
            ? 'Security Challenge'
            : 'Sign-In Required';
          renderSegments(statusBar, [
            { style: 'color:var(--hud-danger); font-weight:700;', text: `⚠️ ${alertType}:` },
            ' ',
            { style: 'font-size:11px;', text: `"${errorInfo.message}"` },
            { tag: 'br' },
            { style: 'color:var(--hud-warn); font-size:11px;', text: `Runner paused safely on row ${rowNum}. Resolve in browser, then click Resume to retry.` },
          ]);
          if (rowBadge) rowBadge.innerText = errorInfo.isQuota ? '⚠️ Quota' : '⚠️ Alert';
          this.renderLiveTable();
          return 'pause';
        }

        const recoveryOutcome = await this.waitForTransientErrorRecovery({
          rowNum,
          totalRows: this.rows.length,
          initialMessage: errorInfo.message,
          retryIntervalSeconds: errorRetrySeconds,
          unresolvedWaitSeconds: 900,
          escalateAfterAttempts: 5,
          initialFailureCount: failureCount,
          onStatus: (statusText, badgeText) => {
            if (!isRunCancelled()) {
              setMultilineText(statusBar, statusText);
              if (rowBadge) rowBadge.innerText = badgeText;
            }
          },
          onManualFallback: allowManualFallback ? onFallback : undefined,
          isStopped: isRunCancelled,
          isPaused: () => this.isPaused,
        });

        if (recoveryOutcome === 'stopped') {
          return 'stopped';
        }
        if (recoveryOutcome === 'resolved') {
          renderSegments(statusBar, [
            { bold: true, text: `[${rowNum}/${this.rows.length}]` },
            ' ',
            { bold: true, style: 'color:var(--hud-success);', text: 'Error resolved!' },
            ' Monitoring response & auto-continuing...',
          ]);
          if (rowBadge) rowBadge.innerText = `[${rowNum}/${this.rows.length}] Resumed`;
          this.scrollToBottom();
          return 'recovered';
        }

        const latestErr = this.detectChatError();
        const alertType = latestErr.isQuota
          ? 'Quota Limit Reached'
          : latestErr.isCloudflare
          ? 'Security Challenge'
          : latestErr.isAuth
          ? 'Sign-In Required'
          : 'ChatGPT Error';
        const finalMsg = latestErr.detected ? latestErr.message : errorInfo.message;
        ExcelBatchRunner.playChime('alert');
        this.isPaused = true;
        btnPause.innerText = '▶ Resume';
        renderSegments(statusBar, [
          { style: 'color:var(--hud-danger); font-weight:700;', text: `⚠️ ${alertType}:` },
          ' ',
          { style: 'font-size:11px;', text: `"${finalMsg}"` },
          { tag: 'br' },
          { style: 'color:var(--hud-warn); font-size:11px;', text: `Auto-retry could not resolve row ${rowNum}. Resolve in browser, then click Resume to retry.` },
        ]);
        if (rowBadge) rowBadge.innerText = latestErr.isQuota ? '⚠️ Quota' : '⚠️ Alert';
        this.renderLiveTable();
        return 'pause';
      };

      let rowsProcessedInRun = 0;

      for (let q = 0; q < runQueue.length; q++) {
        if (this.shouldStop) break;
        const i = runQueue[q];

        // If Re-run Specific Rows is active, run ALL pasted target rows (bypassing skipProcessed)
        if (!rerunIndexSet && skipProcessed && this.processedRows.has(i)) {
          renderSegments(statusBar, [
            { bold: true, text: `[${i + 1}/${this.rows.length}]` },
            ` Row ${i + 1} already processed. Skipping...`,
          ]);
          if (rowBadge) rowBadge.innerText = `[${i + 1}/${this.rows.length}] Skipped`;
          continue;
        }

        while (this.isPaused) {
          if (rowBadge && !rowBadge.innerText.startsWith('⚠️')) {
            rowBadge.innerText = `⏸ Paused (${this.currentIndex + 1}/${this.rows.length})`;
          }
          await BackgroundKeepAliveEngine.sleep(500);
          if (this.shouldStop) break;
        }
        if (this.shouldStop) break;

        this.currentIndex = i;
        const liveSuffixEnabled =
          (hud.querySelector('#autobrow-suffix-enabled') as HTMLInputElement | null)?.checked ?? false;
        const liveSuffixText =
          (hud.querySelector('#autobrow-suffix-input') as HTMLTextAreaElement | null)?.value ?? '';
        const basePrompt = this.rows[i];
        const prompt = this.composePromptWithSuffix(basePrompt, liveSuffixText, liveSuffixEnabled);
        const rowNum = i + 1;
        this.renderLiveTable();

        // Pre-paste guard: NEVER paste next prompt while a ChatGPT error or Retry button is unresolved on page
        const prePasteGuard = await runErrorGuard(rowNum, false);
        if (prePasteGuard === 'stopped') break;
        if (prePasteGuard === 'pause') {
          q--;
          continue;
        }

        // Strict pre-paste generation guard: NEVER paste/submit next row while previous image generation is still active
        if (waitForStop && this.isGenerationInProgress()) {
          let settledCount = 0;
          let waitPrev = 0;
          let prevWaitPaused = false;
          while (settledCount < 2 && waitPrev < busyTimeoutSeconds * 2 && !this.shouldStop) {
            while (this.isPaused && !this.shouldStop) {
              if (rowBadge && !rowBadge.innerText.startsWith('⚠️')) {
                rowBadge.innerText = `⏸ Paused (${rowNum}/${this.rows.length})`;
              }
              await BackgroundKeepAliveEngine.sleep(500);
            }
            if (this.shouldStop) break;

            const prevErr = await runErrorGuard(rowNum, false);
            if (prevErr === 'stopped') break;
            if (prevErr === 'pause') {
              prevWaitPaused = true;
              break;
            }

            if (this.isGenerationInProgress()) {
              settledCount = 0;
              setStatus([
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                ` Waiting for previous image generation to finish before Row ${rowNum}... (${waitPrev}s)`,
              ]);
              setBadge(`⏳ Prev (${rowNum}/${this.rows.length})`);
            } else {
              settledCount += 1;
            }
            if (settledCount >= 2) break;
            await BackgroundKeepAliveEngine.sleep(1000);
            waitPrev += 1;
          }
          if (this.shouldStop) break;
          if (prevWaitPaused) {
            q--;
            continue;
          }
        }

        renderSegments(statusBar, [
          { bold: true, text: `[${rowNum}/${this.rows.length}]` },
          ' Focusing & pasting prompt: ',
          { italic: true, text: `"${basePrompt.slice(0, 35)}..."` },
        ]);
        if (rowBadge) rowBadge.innerText = `[${rowNum}/${this.rows.length}] Pasting...`;

        // 1. Locate and activate ChatGPT composer (poll briefly if page is still hydrating)
        let inputEl = this.findComposerElement(inputSelector);
        if (!inputEl) {
          for (let attempt = 0; attempt < 10 && !this.shouldStop && !inputEl; attempt++) {
            renderSegments(statusBar, [
              { bold: true, text: `[${rowNum}/${this.rows.length}]` },
              ' Waiting for ChatGPT input field...',
            ]);
            await BackgroundKeepAliveEngine.sleep(500);
            inputEl = this.findComposerElement(inputSelector);
          }
        }
        if (this.shouldStop) break;
        if (!inputEl) {
          ExcelBatchRunner.playChime('alert');
          this.isPaused = true;
          btnPause.innerText = '▶ Resume';
          setStatus([{ style: 'color:var(--hud-danger);', text: 'Paused: ChatGPT composer not found on page. Focus the chat input and click Resume.' }]);
          setBadge(`[${rowNum}/${this.rows.length}] Paused (No Input)`);
          q--;
          continue;
        }

        this.activateAndFocus(inputEl);
        // Micro pause for React/ProseMirror state
        await BackgroundKeepAliveEngine.sleep(60);
        this.simulateInput(inputEl, prompt);

        // Verify text actually landed; retry once if ProseMirror/React ignored first insert
        const prefixCheck = prompt.trim().slice(0, 8);
        const readCurrentText = (el: HTMLElement): string => {
          const resolved = this.resolveEditableElement(el);
          return ((resolved as HTMLTextAreaElement).value ?? resolved.innerText ?? resolved.textContent ?? '').trim();
        };
        if (prefixCheck && !readCurrentText(inputEl).includes(prefixCheck)) {
          await BackgroundKeepAliveEngine.sleep(120);
          this.activateAndFocus(inputEl);
          this.simulateInput(inputEl, prompt);
        }

        // Wait send delay (default 3s) for React state and prompt to settle
        for (let s = sendDelaySeconds; s > 0; s--) {
          if (this.shouldStop) break;
          while (this.isPaused) {
            await BackgroundKeepAliveEngine.sleep(500);
            if (this.shouldStop) break;
          }
          if (this.shouldStop) break;
          renderSegments(statusBar, [
            { bold: true, text: `[${rowNum}/${this.rows.length}]` },
            ' Pasted prompt. Pressing Enter in ',
            { bold: true, text: `${s}s` },
            '...',
          ]);
          if (rowBadge) rowBadge.innerText = `[${rowNum}/${this.rows.length}] Enter in ${s}s`;
          await BackgroundKeepAliveEngine.sleep(1000);
        }
        if (this.shouldStop) break;

        // Helper to submit prompt via Enter keystroke and safe Send button fallback (never clicks a swapped Stop button)
        const dispatchSubmit = () => {
          this.submitComposerPrompt(inputSelector, inputEl);
        };

        const manualFallbackSubmit = async () => {
          const composer = this.findComposerElement(inputSelector);
          if (composer) {
            if (!this.isPromptStillUnsubmitted(composer)) {
              this.activateAndFocus(composer);
              await BackgroundKeepAliveEngine.sleep(60);
              this.simulateInput(composer, prompt);
              await BackgroundKeepAliveEngine.sleep(150);
            }
            dispatchSubmit();
          } else if (this.isPromptStillUnsubmitted(inputEl)) {
            dispatchSubmit();
          }
        };

        // Guard right before submitting in case an error popped during send delay
        const preSubmitGuard = await runErrorGuard(rowNum, false);
        if (preSubmitGuard === 'stopped') break;
        if (preSubmitGuard === 'pause') {
          q--;
          continue;
        }

        // 2. Submit prompt and auto-scroll to latest response
        const assistantCountBefore = getAssistantMessageCount();
        const imageBaseline = this.getGeneratedImageSnapshot(imageSelector);
        dispatchSubmit();
        this.scrollToBottom();

        // 3. DYNAMIC CHECK, ERROR BACKOFF (15m) & STRICT PER-TURN IMAGE VERIFICATION LOOP
        const checkCycleSec = Math.max(3, Math.min(30, waitSeconds > 30 ? 10 : waitSeconds));
        let maxSafetyTimeout = busyTimeoutSeconds;
        let totalWaited = 0;
        let rowErrored = false;
        let sawGenerationActivity = false;
        let rowRetryFailures = 0;
        let tileRetryAttempts = 0;
        let consecutiveQuietTicks = 0;

        const hasTurnImage = (currentlyGenerating: boolean): boolean =>
          this.hasTurnImageReady({
            baselineAssistantCount: assistantCountBefore,
            imageBaseline,
            imageSelector,
            isGenerating: currentlyGenerating,
          });

        // Grace pause (2s) for ChatGPT to process submit and start streaming
        await BackgroundKeepAliveEngine.sleep(2000);
        totalWaited += 2;

        while (true) {
          let completedEarly = false;

          while (totalWaited < maxSafetyTimeout) {
            if (this.shouldStop) break;
            while (this.isPaused) {
              if (rowBadge && !rowBadge.innerText.startsWith('⚠️')) {
                rowBadge.innerText = `⏸ Paused (${this.currentIndex + 1}/${this.rows.length})`;
              }
              await BackgroundKeepAliveEngine.sleep(500);
              if (this.shouldStop) break;
            }
            if (this.shouldStop) break;

            // Fail-safe: Scan DOM for errors/quotas/Retry button every 1s so transient failures are caught immediately
            const loopErrState = await runErrorGuard(rowNum, true, manualFallbackSubmit, rowRetryFailures);
            if (loopErrState === 'stopped') {
              break;
            }
            if (loopErrState === 'pause') {
              rowErrored = true;
              break;
            }
            if (loopErrState === 'recovered') {
              rowErrored = false;
              rowRetryFailures += 1;
              consecutiveQuietTicks = 0;
              sawGenerationActivity = this.isGenerationInProgress() || getAssistantMessageCount() > assistantCountBefore;
              await BackgroundKeepAliveEngine.sleep(2000);
              totalWaited = 2;
              maxSafetyTimeout = busyTimeoutSeconds;
              continue;
            }

            const isGenerating = waitForStop ? this.isGenerationInProgress() : false;
            const isUnsubmitted = this.isPromptStillUnsubmitted(inputEl);
            const hasNewImage = hasTurnImage(isGenerating);
            const hasAssistantTurn = getAssistantMessageCount() > assistantCountBefore;
            if (isGenerating || hasAssistantTurn || hasNewImage) {
              sawGenerationActivity = true;
            }

            // Extend safety timeout while ChatGPT is actively generating an image (capped at 2x busyTimeoutSeconds)
            if (isGenerating && totalWaited >= maxSafetyTimeout - 2 && maxSafetyTimeout < busyTimeoutSeconds * 2) {
              maxSafetyTimeout = Math.min(busyTimeoutSeconds * 2, maxSafetyTimeout + 30);
            }

            // Auto-scroll chat container so generation is visible
            if (isGenerating && totalWaited % 10 === 0) {
              this.scrollToBottom();
            }

            // Only proceed to next prompt when ZERO active error exists, image is completed for THIS turn, AND settled for 3 consecutive checks
            const minQuietSeconds = sawGenerationActivity ? 4 : Math.min(maxSafetyTimeout, 15);
            const finalErrCheck = !isGenerating && !isUnsubmitted && totalWaited >= minQuietSeconds
              ? this.detectChatError()
              : { detected: false };

            if (
              !isGenerating &&
              !isUnsubmitted &&
              totalWaited >= minQuietSeconds &&
              !finalErrCheck.detected &&
              (!requireGeneratedImage || hasNewImage)
            ) {
              consecutiveQuietTicks += 1;
              if (consecutiveQuietTicks < 3) {
                setStatus([
                  { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                  ` Verifying image completion (${consecutiveQuietTicks}/3)... (${totalWaited}s elapsed)`,
                ]);
                setBadge(`[${rowNum}/${this.rows.length}] Verify ${consecutiveQuietTicks}/3`);
                await BackgroundKeepAliveEngine.sleep(1000);
                totalWaited += 1;
                continue;
              }

              // If the image tile shows "Image unavailable" + Retry button, click it (up to 3x) to load display before moving on
              if (this.findUnavailableImageRetryButton() && tileRetryAttempts < 3) {
                tileRetryAttempts += 1;
                consecutiveQuietTicks = 0;
                this.retryUnavailableImageDisplay();
                setStatus([
                  { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                  ' Image unavailable preview — clicked tile ',
                  { bold: true, text: 'Retry' },
                  ` (${tileRetryAttempts}/3) to load display...`,
                ]);
                setBadge(`🔄 Img Retry ${tileRetryAttempts}/3`);
                for (let step = 0; step < 6; step++) {
                  if (isRunCancelled()) break;
                  while (this.isPaused && !isRunCancelled()) {
                    await BackgroundKeepAliveEngine.sleep(500);
                  }
                  if (isRunCancelled()) break;
                  await BackgroundKeepAliveEngine.sleep(1000);
                  totalWaited += 1;
                  if (this.detectChatError().detected || !this.findUnavailableImageRetryButton()) {
                    break;
                  }
                }
                continue;
              }
              const previewStillUnavailable = Boolean(this.findUnavailableImageRetryButton());
              setStatus([
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                previewStillUnavailable
                  ? ` Image tile created (preview unavailable after ${tileRetryAttempts} Retry clicks). Proceeding to next row...`
                  : ` ${hasNewImage ? 'Image created' : 'Generation finished'} (${totalWaited}s)! Proceeding to next row...`,
              ]);
              setBadge(`[${rowNum}/${this.rows.length}] Done`);
              completedEarly = true;
              break;
            } else {
              consecutiveQuietTicks = 0;
            }

            // If prompt was not sent (e.g. background/minimized drop or busy composer), retry submission at each cycle
            if (isUnsubmitted && !isGenerating && totalWaited > 0 && totalWaited % checkCycleSec === 0) {
              setStatus([
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                ' Prompt not sent yet. ',
                { bold: true, style: 'color:var(--hud-warn);', text: 'Retrying send now...' },
              ]);
              setBadge(`[${rowNum}/${this.rows.length}] Retrying...`);
              dispatchSubmit();
              this.scrollToBottom();
              await BackgroundKeepAliveEngine.sleep(1000);
              totalWaited += 1;
              continue;
            }

            // Countdown within current inspection cycle
            const cycleRemaining = checkCycleSec - (totalWaited % checkCycleSec);
            if (isGenerating) {
              setStatus([
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                ' Image generating (Stop button active)... Checking in ',
                { bold: true, text: `${cycleRemaining}s` },
                ` (${totalWaited}s elapsed)`,
              ]);
              setBadge(`[${rowNum}/${this.rows.length}] Gen ${cycleRemaining}s`);
            } else if (requireGeneratedImage && !hasNewImage && sawGenerationActivity) {
              setStatus([
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                ` Waiting for slow image preview to finish loading... (${totalWaited}s elapsed)`,
              ]);
              setBadge(`[${rowNum}/${this.rows.length}] Preview...`);
            } else {
              setStatus([
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                ' Waiting for response... Checking in ',
                { bold: true, text: `${cycleRemaining}s` },
                ` (${totalWaited}s elapsed)`,
              ]);
              setBadge(`[${rowNum}/${this.rows.length}] Wait ${cycleRemaining}s`);
            }

            await BackgroundKeepAliveEngine.sleep(1000);
            totalWaited += 1;
          }

          if (this.shouldStop || rowErrored || completedEarly) {
            break;
          }

          const postLoopGuard = await runErrorGuard(rowNum, true, manualFallbackSubmit, rowRetryFailures);
          if (postLoopGuard === 'pause') {
            rowErrored = true;
            break;
          }
          if (postLoopGuard === 'stopped') {
            break;
          }
          if (postLoopGuard === 'recovered') {
            rowRetryFailures += 1;
            consecutiveQuietTicks = 0;
            sawGenerationActivity = this.isGenerationInProgress() || getAssistantMessageCount() > assistantCountBefore;
            await BackgroundKeepAliveEngine.sleep(2000);
            totalWaited = 2;
            maxSafetyTimeout = busyTimeoutSeconds;
            continue;
          }

          const postLoopGenerating = waitForStop ? this.isGenerationInProgress() : false;
          const finalHasImage = hasTurnImage(postLoopGenerating);
          if (!requireGeneratedImage || (!postLoopGenerating && finalHasImage)) {
            if (finalHasImage && this.findUnavailableImageRetryButton() && tileRetryAttempts < 3) {
              totalWaited = Math.max(4, maxSafetyTimeout - 15);
              continue;
            }
            break;
          }

          // Timed out without image and without DOM error: auto-retry (5x30s, then 15m backoff) instead of pausing permanently
          const wasGeneratingAtTimeout = waitForStop ? this.isGenerationInProgress() : false;
          let generationNewlyStarted = false;
          const timeoutOutcome = await this.waitForTransientErrorRecovery({
            rowNum,
            totalRows: this.rows.length,
            initialMessage: `Timed out waiting for image on row ${rowNum} (${maxSafetyTimeout}s).`,
            retryIntervalSeconds: errorRetrySeconds,
            unresolvedWaitSeconds: 900,
            escalateAfterAttempts: 5,
            initialFailureCount: rowRetryFailures,
            statusTitle: '⏳ Image Wait Timeout',
            retryCountdownLabel: 'Waiting for slow image / auto-retrying in',
            extendedWaitLabel: 'Still no image despite retries — waiting 15m before next retry:',
            retryActionStatus: `retrying row ${rowNum} image generation...`,
            isIssueStillPresent: () => {
              const genNow = waitForStop ? this.isGenerationInProgress() : false;
              if (!genNow && hasTurnImage(false)) return false;
              const errNow = this.detectChatError();
              if (!errNow.detected && !wasGeneratingAtTimeout && genNow) {
                generationNewlyStarted = true;
                return false;
              }
              return true;
            },
            onRetryAction: () => {
              if (this.retryUnavailableImageDisplay()) return true;
              const explicitRetry = this.findRetryButton(false);
              if (explicitRetry) return this.clickElementSafely(explicitRetry);
              if (getAssistantMessageCount() > assistantCountBefore) {
                const turnRegen = this.findRetryButton(true);
                if (turnRegen) return this.clickElementSafely(turnRegen);
              }
              return false;
            },
            onStatus: (html, badgeText) => {
              if (!isRunCancelled()) {
                setStatus(html);
                setBadge(badgeText);
              }
            },
            onManualFallback: manualFallbackSubmit,
            isStopped: isRunCancelled,
            isPaused: () => this.isPaused,
          });

          if (timeoutOutcome === 'stopped') {
            break;
          }
          if (timeoutOutcome === 'resolved') {
            const genAfterResolve = waitForStop ? this.isGenerationInProgress() : false;
            if (!genAfterResolve && hasTurnImage(false)) {
              renderSegments(statusBar, [
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                ' ',
                { bold: true, style: 'color:var(--hud-success);', text: 'Image appeared!' },
                ' Continuing...',
              ]);
              if (rowBadge) rowBadge.innerText = `[${rowNum}/${this.rows.length}] Found`;
              if (this.findUnavailableImageRetryButton() && tileRetryAttempts < 3) {
                totalWaited = Math.max(4, maxSafetyTimeout - 15);
                continue;
              }
              break;
            }
            rowRetryFailures += 1;
            consecutiveQuietTicks = 0;
            sawGenerationActivity = generationNewlyStarted || genAfterResolve || getAssistantMessageCount() > assistantCountBefore;
            renderSegments(statusBar, [
              { bold: true, text: `[${rowNum}/${this.rows.length}]` },
              ' ',
              { bold: true, style: 'color:var(--hud-success);', text: 'Auto-retry triggered!' },
              ' Monitoring image generation...',
            ]);
            if (rowBadge) rowBadge.innerText = `[${rowNum}/${this.rows.length}] Retrying`;
            this.scrollToBottom();
            await BackgroundKeepAliveEngine.sleep(2000);
            totalWaited = 2;
            maxSafetyTimeout = busyTimeoutSeconds;
            continue;
          }

          // timeoutOutcome === 'failed': hard Quota / Cloudflare / Auth gate appeared during wait
          const latestErr = this.detectChatError();
          const alertType = latestErr.isQuota
            ? 'Quota Limit Reached'
            : latestErr.isCloudflare
            ? 'Security Challenge'
            : latestErr.isAuth
            ? 'Sign-In Required'
            : 'ChatGPT Error';
          const finalMsg = latestErr.detected ? latestErr.message : `Timed out waiting for image on row ${rowNum} (${maxSafetyTimeout}s).`;
          ExcelBatchRunner.playChime('alert');
          this.isPaused = true;
          btnPause.innerText = '▶ Resume';
          rowErrored = true;
          renderSegments(statusBar, [
            { style: 'color:var(--hud-danger); font-weight:700;', text: `⚠️ ${alertType}:` },
            ' ',
            { style: 'font-size:11px;', text: `"${finalMsg}"` },
            { tag: 'br' },
            { style: 'color:var(--hud-warn); font-size:11px;', text: `Runner paused safely on row ${rowNum}. Resolve in browser, then click Resume to retry.` },
          ]);
          if (rowBadge) rowBadge.innerText = latestErr.isQuota ? '⚠️ Quota' : '⚠️ Alert';
          this.renderLiveTable();
          break;
        }

        if (!requireGeneratedImage && totalWaited >= maxSafetyTimeout && !rowErrored) {
          renderSegments(statusBar, [
            { bold: true, text: `[${rowNum}/${this.rows.length}]` },
            ' ',
            { style: 'color:var(--hud-warn);', text: `Max wait timeout reached (${maxSafetyTimeout}s). Proceeding to next row...` },
          ]);
        }
        if (this.shouldStop) break;
        if (rowErrored) {
          // Hold on this row while paused; retrying exact same row i once resumed
          q--;
          continue;
        }

        // 5. Mark previous row as successfully processed in memory, Excel table, and storage
        this.processedRows.add(i);
        rowsProcessedInRun += 1;
        this.ensureStatusColumn();
        const tableRowIdx = this.skipHeader ? i + 1 : i;
        if (this.rawTable[tableRowIdx] && this.statusColIdx !== -1) {
          this.rawTable[tableRowIdx][this.statusColIdx] = 'Processed';
        }
        this.saveProgress(this.currentFileKey, this.processedRows, i);
        // Save full task checkpoint every 5 rows (or on final row) to avoid redundant large-table writes
        if (q === runQueue.length - 1 || (q + 1) % 5 === 0) {
          await this.saveCurrentTask({ syncCloud: false });
        }
        this.updateProgressUI();

        renderSegments(statusBar, [
          { bold: true, text: `[${rowNum}/${this.rows.length}]` },
          ` Row ${rowNum} logged as `,
          { bold: true, style: 'color:var(--hud-success);', text: 'Processed ✓' },
          ` (${this.processedRows.size}/${this.rows.length})`,
        ]);

        // 6. Download generated image ONLY if auto-download is explicitly enabled
        if (autoDownload) {
          const images = document.querySelectorAll(imageSelector);
          const lastImage = images.length > 0 ? (images[images.length - 1] as HTMLElement) : null;
          if (lastImage) {
            const filename = `image_${String(rowNum).padStart(3, '0')}.png`;
            if (lastImage.tagName.toLowerCase() === 'img') {
              const imgSrc = (lastImage as HTMLImageElement).src;
              if (imgSrc) {
                sendRuntimeMessage({
                  type: 'DOWNLOAD_FILE',
                  url: imgSrc,
                  filename: filename,
                }).then((dlRes) => {
                  if (!dlRes) {
                    const a = document.createElement('a');
                    a.href = imgSrc;
                    a.download = filename;
                    a.click();
                  }
                });
                renderSegments(statusBar, [
                  { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                  ' Downloaded: ',
                  { bold: true, style: 'color:var(--hud-success);', text: filename },
                ]);
              }
            } else {
              lastImage.click();
              renderSegments(statusBar, [
                { bold: true, text: `[${rowNum}/${this.rows.length}]` },
                ' Clicked download trigger',
              ]);
            }
          }
        } else {
          renderSegments(statusBar, [
            { bold: true, text: `[${rowNum}/${this.rows.length}]` },
            ' Prompt submitted! Preparing next row...',
          ]);
        }

        // Cooldown breather before proceeding to next row
        if (cooldownSeconds > 0) {
          appendSegments(statusBar, [
            ' ',
            { style: 'color:var(--hud-muted); font-size:11px;', text: `(Cooldown ${cooldownSeconds}s)` },
          ]);
          if (rowBadge) rowBadge.innerText = `[${rowNum}/${this.rows.length}] Cooldown`;
          await BackgroundKeepAliveEngine.sleep(cooldownSeconds * 1000);
        }
      }

      // Optional one-shot Post-Batch Drive Audit Prompt (blocked once checked to prevent infinite loops)
      const livePostEnabled =
        (hud.querySelector('#autobrow-post-batch-enabled') as HTMLInputElement | null)?.checked ?? false;
      const livePostText =
        (hud.querySelector('#autobrow-post-batch-input') as HTMLTextAreaElement | null)?.value ?? '';
      const postDecision = this.shouldSendPostBatchPrompt({
        enabled: livePostEnabled,
        promptText: livePostText,
        shouldStop: this.shouldStop,
        rowsProcessedInRun,
        totalRows: this.rows.length,
        processedCount: this.processedRows.size,
        isRerunMode: Boolean(rerunIndexSet),
        alreadyChecked: this.postBatchChecked,
      });
      let postBatchSent = false;
      let postBatchNoMissing = false;
      if (postDecision.allow) {
        const postRes = await this.sendPostBatchPrompt({
          promptText: livePostText.trim(),
          inputSelector,
          sendDelaySeconds,
          busyTimeoutSeconds,
          waitForStop,
          setStatus,
          setBadge,
          runErrorGuard: (rowN, allowManual) => runErrorGuard(rowN, allowManual),
        });
        if (postRes.sent) {
          postBatchSent = true;
          postBatchNoMissing = Boolean(postRes.noMissingConfirmed);
          this.postBatchChecked = true;
        }
      }

      this.isRunning = false;
      BackgroundKeepAliveEngine.release();
      btnStart.disabled = false;
      btnStart.style.opacity = '1';
      btnPause.disabled = true;
      btnPause.style.opacity = '0.5';
      btnStop.disabled = true;
      btnStop.style.opacity = '0.5';
      this.updateProgressUI();
      this.renderLiveTable();

      if (!this.shouldStop) {
        ExcelBatchRunner.playChime('success');
        if (postBatchSent && postBatchNoMissing) {
          renderSegments(statusBar, [
            {
              style: 'color:var(--hud-success); font-weight:700;',
              text: '🎉 All rows complete & Drive verified (no missing images) — checks stopped.',
            },
          ]);
          if (rowBadge) rowBadge.innerText = '✓ All Verified';
        } else if (postBatchSent) {
          renderSegments(statusBar, [
            {
              style: 'color:var(--hud-success); font-weight:700;',
              text: `🎉 Completed batch (${rowsProcessedInRun} row${rowsProcessedInRun === 1 ? '' : 's'}) + post-batch Drive audit prompt completed! (No further auto-checks)`,
            },
          ]);
          if (rowBadge) rowBadge.innerText = '✓ Audited';
        } else if (rerunIndexSet) {
          renderSegments(statusBar, [{ style: 'color:var(--hud-success); font-weight:700;', text: `🎉 Re-run complete! Processed ${rerunIndexSet.size} selected row${rerunIndexSet.size === 1 ? '' : 's'}.` }]);
          if (rowBadge) rowBadge.innerText = `✓ Re-ran ${rerunIndexSet.size}`;
        } else {
          renderSegments(statusBar, [{ style: 'color:var(--hud-success); font-weight:700;', text: `🎉 Completed batch processing ${this.rows.length} rows!` }]);
          if (rowBadge) rowBadge.innerText = `✓ Done ${this.rows.length}`;
        }
      } else {
        renderSegments(statusBar, [`Batch stopped by user. Progress saved (${this.processedRows.size}/${this.rows.length} rows done). Click Resume to continue.`]);
        if (rowBadge) rowBadge.innerText = `Stopped (${this.processedRows.size}/${this.rows.length})`;
      }
      await this.saveCurrentTask({ syncCloud: true });
      this.updateTaskDropdown().catch(() => {});
    });

    // Pause button
    btnPause.addEventListener('click', () => {
      this.isPaused = !this.isPaused;
      btnPause.innerText = this.isPaused ? '▶ Resume' : '⏸ Pause';
      renderSegments(statusBar, [this.isPaused ? 'Paused. Click Resume to continue.' : 'Resuming...']);
      if (rowBadge) rowBadge.innerText = this.isPaused ? `⏸ Paused (${this.currentIndex + 1}/${this.rows.length})` : `[${this.currentIndex + 1}/${this.rows.length}]`;
    });

    // Stop button
    btnStop.addEventListener('click', () => {
      this.shouldStop = true;
      this.runGenerationId += 1;
      this.isRunning = false;
      this.isPaused = false;
      BackgroundKeepAliveEngine.release();
      btnStart.disabled = false;
      btnStart.style.opacity = '1';
      btnPause.disabled = true;
      btnPause.style.opacity = '0.5';
      btnStop.disabled = true;
      btnStop.style.opacity = '0.5';
      this.updateProgressUI();
      renderSegments(statusBar, [`Stopped. Progress saved (${this.processedRows.size}/${this.rows.length} rows done). Click Resume to continue.`]);
      if (rowBadge) rowBadge.innerText = `Stopped (${this.processedRows.size}/${this.rows.length})`;
      this.saveCurrentTask({ syncCloud: true }).then(() => this.updateTaskDropdown()).catch(() => {});
    });

    // Initialize task sessions from persistent storage
    this.initTasksUI(hud).catch(() => {});
  }

  /**
   * Intelligently selects the best default column or full-row combining mode
   */
  public detectBestColumnMode(table: any[][]): { mode: string; hasHeader: boolean } {
    if (!table || table.length === 0) return { mode: 'all_space', hasHeader: false };

    const firstRow = table[0];
    if (!Array.isArray(firstRow) || firstRow.length <= 1) {
      return { mode: 'all_space', hasHeader: false };
    }

    // 1. Check if first row contains explicit prompt/image keywords
    const promptKeywords = /prompt|image|description|text|story|scene|content|caption|narration/i;
    let keywordColIdx = -1;
    let hasHeader = false;

    for (let c = 0; c < firstRow.length; c++) {
      const cellStr = String(firstRow[c] || '').trim();
      if (promptKeywords.test(cellStr)) {
        keywordColIdx = c;
        hasHeader = true;
        break;
      }
    }

    if (keywordColIdx !== -1) {
      return { mode: `col_${keywordColIdx}`, hasHeader: true };
    }

    // 2. Check if first row is general headers (e.g. ID, Title, No, Name)
    const commonHeaderRegex = /^(id|no|num|#|title|category|type|tag|url|link|status|code|ratio|resolution)$/i;
    const firstRowHasCommonHeader = firstRow.some((cell) => commonHeaderRegex.test(String(cell || '').trim()));
    if (firstRowHasCommonHeader) {
      hasHeader = true;
    }

    // 3. Inspect a sample data row to find the longest prompt text
    const sampleRow = hasHeader && table.length > 1 ? table[1] : table[0];
    if (Array.isArray(sampleRow) && sampleRow.length > 1) {
      let maxLen = 0;
      let bestCol = -1;

      for (let c = 0; c < sampleRow.length; c++) {
        const str = String(sampleRow[c] || '').trim();
        // If col 0 is purely numeric or a short ID, avoid picking it as prompt
        if (c === 0 && (/^\d+$/.test(str) || str.length <= 4)) {
          continue;
        }
        if (str.length > maxLen) {
          maxLen = str.length;
          bestCol = c;
        }
      }

      if (bestCol !== -1 && maxLen >= 8) {
        return { mode: `col_${bestCol}`, hasHeader };
      }
    }

    // Default to combining all columns so no data is omitted
    return { mode: 'all_space', hasHeader };
  }

  /**
   * Parses arbitrary column selectors like "1, 2, 3" or "A, B, D" or "1, 3" into zero-based column indices
   */
  public parseColumnIndices(inputStr: string, maxCols: number = 26): number[] {
    if (!inputStr || typeof inputStr !== 'string') return [];

    const parts = inputStr.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    const indices: number[] = [];

    for (const part of parts) {
      if (/^[a-zA-Z]+$/.test(part)) {
        let colIdx = 0;
        const upper = part.toUpperCase();
        for (let i = 0; i < upper.length; i++) {
          colIdx = colIdx * 26 + (upper.charCodeAt(i) - 64);
        }
        colIdx = colIdx - 1;
        if (colIdx >= 0 && colIdx < maxCols && !indices.includes(colIdx)) {
          indices.push(colIdx);
        }
      } else {
        const num = parseInt(part, 10);
        if (!isNaN(num) && num >= 1 && num <= maxCols) {
          const colIdx = num - 1;
          if (!indices.includes(colIdx)) {
            indices.push(colIdx);
          }
        }
      }
    }

    return indices;
  }

  /**
   * Parses pasted row/scene numbers (one per line, comma/space separated, ranges like 1-5,
   * or labels like "Scene 7" / "Row 32" / "#58") into sorted, deduplicated 0-based indices.
   *
   * - Default (`excelRowMode = false`): `1` = 1st prompt/scene after header (index 0).
   * - When `excelRowMode = true` and `skipHeader = true`: Row 1 is treated as the header (ignored),
   *   so Excel Row `2` maps to index 0.
   */
  public parseRowNumberList(
    input: string,
    totalRows: number,
    options: { excelRowMode?: boolean; skipHeader?: boolean } = {}
  ): { indices: number[]; outOfRange: number[] } {
    if (!input || typeof input !== 'string' || totalRows <= 0) {
      return { indices: [], outOfRange: [] };
    }

    const offset = options.excelRowMode && options.skipHeader !== false ? 2 : 1;
    const indexSet = new Set<number>();
    const outOfRange: number[] = [];

    // Split on newlines, commas, semicolons, tabs, or pipes
    const tokens = input
      .split(/[\r\n,;\t|]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const addNumber = (num: number) => {
      if (!Number.isFinite(num)) return;
      const idx = num - offset;
      if (idx >= 0 && idx < totalRows) {
        indexSet.add(idx);
      } else {
        outOfRange.push(num);
      }
    };

    for (const token of tokens) {
      // Support range expressions like "1-5", "10 - 14", "Scene 1-5"
      const rangeMatch = token.match(/(\d+)\s*[-–—]\s*(\d+)/);
      if (rangeMatch) {
        const start = parseInt(rangeMatch[1], 10);
        const end = parseInt(rangeMatch[2], 10);
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        for (let n = lo; n <= hi; n++) {
          addNumber(n);
        }
        continue;
      }

      // Extract any standalone integers in the token (handles "1", "Scene 7", "#32", "58 59")
      const matches = token.match(/\d+/g);
      if (matches) {
        for (const m of matches) {
          addNumber(parseInt(m, 10));
        }
      }
    }

    return {
      indices: Array.from(indexSet).sort((a, b) => a - b),
      outOfRange,
    };
  }

  /**
   * Extracts clean prompt strings for each row based on selected column mode, custom columns, and delimiter
   */
  public extractRows(
    table: any[][],
    mode: string,
    skipHeader: boolean,
    customCols?: number[],
    delimiter: string = ' ',
    maxRows: number = ExcelBatchRunner.MAX_BATCH_ROWS
  ): string[] {
    if (!table || table.length === 0) return [];

    const startIndex = skipHeader && table.length > 1 ? 1 : 0;
    const result: string[] = [];

    for (let r = startIndex; r < table.length; r++) {
      if (maxRows > 0 && result.length >= maxRows) break;
      const row = table[r];
      if (!row) continue;

      let promptText = '';

      if (Array.isArray(row)) {
        if (mode === 'custom' && customCols && customCols.length > 0) {
          promptText = customCols
            .map((cIdx) => row[cIdx])
            .filter((c) => c !== null && c !== undefined && String(c).trim().length > 0)
            .map((c) => String(c).trim())
            .join(delimiter);
        } else if (mode === 'all_space') {
          promptText = row
            .filter((c) => c !== null && c !== undefined && String(c).trim().length > 0)
            .map((c) => String(c).trim())
            .join(' ');
        } else if (mode === 'all_newline') {
          promptText = row
            .filter((c) => c !== null && c !== undefined && String(c).trim().length > 0)
            .map((c) => String(c).trim())
            .join('\n');
        } else if (mode.startsWith('col_')) {
          const colIndex = parseInt(mode.replace('col_', ''), 10);
          const cellVal = row[colIndex];
          promptText = cellVal !== null && cellVal !== undefined ? String(cellVal).trim() : '';
        }
      } else if (typeof row === 'object') {
        const values = Object.values(row);
        if (mode === 'custom' && customCols && customCols.length > 0) {
          promptText = customCols
            .map((cIdx) => values[cIdx])
            .filter((c) => c !== null && c !== undefined && String(c).trim().length > 0)
            .map((c) => String(c).trim())
            .join(delimiter);
        } else if (mode === 'all_space') {
          promptText = values
            .filter((c) => c !== null && c !== undefined && String(c).trim().length > 0)
            .map((c) => String(c).trim())
            .join(' ');
        } else {
          promptText = values[0] ? String(values[0]).trim() : '';
        }
      }

      if (promptText.length > 0) {
        result.push(promptText);
      }
    }

    return result;
  }

  /**
   * Finds the maximum column count across rows without spread-operator stack risk on huge tables
   */
  private getMaxCols(table: any[][]): number {
    let maxCols = 0;
    for (let r = 0; r < table.length; r++) {
      const row = table[r];
      if (Array.isArray(row) && row.length > maxCols) {
        maxCols = row.length;
      }
    }
    return maxCols;
  }

  /**
   * Intelligently locates ChatGPT's primary Send button (without touching model thinking pills)
   */
  public findSendButton(): HTMLElement | null {
    try {
      return document.querySelector<HTMLElement>(ExcelBatchRunner.SEND_BUTTON_SELECTOR);
    } catch {
      return null;
    }
  }

  /**
   * Checks whether the prompt is still sitting unsubmitted in the composer input
   */
  public isPromptStillUnsubmitted(inputEl?: HTMLElement | null): boolean {
    try {
      const el = inputEl || this.findComposerElement();
      if (!el) return false;
      const resolved = this.resolveEditableElement(el);
      const text = ((resolved as HTMLTextAreaElement).value ?? resolved.innerText ?? resolved.textContent ?? '').trim();
      return text.length > 2;
    } catch {}
    return false;
  }

  /**
   * Checks whether ChatGPT is actively generating (Stop button visible or active image-generation indicators)
   */
  public isGenerationInProgress(): boolean {
    try {
      const active = document.querySelector<HTMLElement>(ExcelBatchRunner.STOP_BUTTON_SELECTOR);
      if (
        active &&
        (typeof active.offsetParent === 'undefined' || active.offsetParent !== null) &&
        !active.hasAttribute?.('disabled') &&
        active.getAttribute?.('aria-disabled') !== 'true'
      ) {
        return true;
      }

      if (typeof document.querySelectorAll === 'function') {
        const assistantMsgs = document.querySelectorAll('[data-message-author-role="assistant"]');
        const latest = assistantMsgs.length > 0 ? (assistantMsgs[assistantMsgs.length - 1] as HTMLElement) : null;
        if (latest) {
          const progressEl = latest.querySelector?.<HTMLElement>(
            '[role="progressbar"], [data-testid*="creating-image" i], [data-testid*="image-gen-loading" i]'
          );
          if (progressEl && this.isVisibleNonHud(progressEl)) {
            return true;
          }

          const txt = (latest.textContent || '').trim();
          if (
            txt.length > 0 &&
            txt.length < 160 &&
            /^(creating image|generating image|getting started|thinking\b)/i.test(txt) &&
            !/image unavailable/i.test(txt)
          ) {
            const imgs = latest.querySelectorAll?.<HTMLImageElement>('img:not([alt*="avatar" i]):not([alt*="profile" i])') || [];
            const hasLoadedImg = Array.from(imgs).some((img) => {
              const src = (img.getAttribute?.('src') || img.src || '').trim();
              const nw = typeof img.naturalWidth === 'number' ? img.naturalWidth : 0;
              return Boolean(src && src !== 'about:blank' && (nw >= 64 || (img.complete && nw === 0)));
            });
            if (!hasLoadedImg) {
              return true;
            }
          }
        }
      }
    } catch {}

    return false;
  }

  /**
   * Checks whether ChatGPT's Send button is currently replaced or still busy
   */
  public isChatBusy(): boolean {
    return this.isGenerationInProgress();
  }

  /**
   * Smoothly auto-scrolls ChatGPT conversation container to bottom so outputs remain in view
   */
  public scrollToBottom(): void {
    if (typeof document === 'undefined') return;
    try {
      const scrollSelectors = [
        'main div[class*="overflow-y-auto"]',
        'div[class*="react-scroll-to-bottom"]',
        'div[data-testid="conversation-turn-list"]',
        'main',
      ];
      let scrolled = false;
      for (const sel of scrollSelectors) {
        const el = document.querySelector<HTMLElement>(sel);
        if (el && el.scrollHeight > el.clientHeight) {
          el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
          scrolled = true;
          break;
        }
      }
      if (!scrolled && typeof window !== 'undefined') {
        window.scrollTo({ top: document.body?.scrollHeight || document.documentElement?.scrollHeight || 100000, behavior: 'smooth' });
      }
    } catch {}
  }

  /**
   * Intelligently scans DOM for ChatGPT error banners, Cloudflare challenge gates, auth prompts, and quota limit notifications
   */
  public detectChatError(): { detected: boolean; message: string; isQuota: boolean; isCloudflare: boolean; isAuth?: boolean } {
    if (typeof document === 'undefined') return { detected: false, message: '', isQuota: false, isCloudflare: false, isAuth: false };

    // 1. Cloudflare / Bot challenge detection (zero layout reflow: avoids document.body.innerText)
    const cfFrame = document.querySelector(ExcelBatchRunner.CF_FRAME_SELECTOR);
    const cfTitle = typeof document.title === 'string' ? document.title : '';
    const cfText = !document.querySelector('main') ? (document.body?.textContent || '').slice(0, 1500) : '';
    if (
      cfFrame ||
      ExcelBatchRunner.CF_TITLE_REGEX.test(cfTitle) ||
      ExcelBatchRunner.CF_TEXT_REGEX.test(cfText)
    ) {
      return {
        detected: true,
        message: 'Cloudflare / Security challenge verification required',
        isQuota: false,
        isCloudflare: true,
        isAuth: false,
      };
    }

    // 2. Single-pass Error elements scan in ChatGPT (newest first, skipping stale alerts superseded by newer assistant turns)
    const assistantMsgs =
      typeof document.querySelectorAll === 'function'
        ? document.querySelectorAll('[data-message-author-role="assistant"]')
        : ([] as any);
    const lastAssistant = assistantMsgs.length > 0 ? assistantMsgs[assistantMsgs.length - 1] : null;

    try {
      const els = Array.from(document.querySelectorAll(ExcelBatchRunner.COMBINED_ERROR_SELECTOR));
      for (let idx = els.length - 1; idx >= 0; idx--) {
        const el = els[idx];
        if (!this.isVisibleNonHud(el as HTMLElement)) continue;
        // Skip historical inline error banners that already have a newer assistant response after them in DOM
        if (
          lastAssistant &&
          typeof el.compareDocumentPosition === 'function' &&
          typeof (el as HTMLElement).contains === 'function' &&
          !el.contains(lastAssistant) &&
          !(lastAssistant as any).contains?.(el) &&
          (el.compareDocumentPosition(lastAssistant) & 4) !== 0
        ) {
          continue;
        }
        const txt = (el.textContent || '').trim();
        if (txt.length <= 5 || txt.includes('Autobrow')) continue;

        const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className : '';
        const hasErrorVisualClass = ExcelBatchRunner.ERROR_VISUAL_CLASS_REGEX.test(cls);
        if (!hasErrorVisualClass && !ExcelBatchRunner.EXPLICIT_ERROR_TEXT_REGEX.test(txt)) continue;

        const isQuota = !ExcelBatchRunner.UNUSUAL_ACTIVITY_REGEX.test(txt) && ExcelBatchRunner.QUOTA_LIMIT_REGEX.test(txt);
        const isAuth = !isQuota && ExcelBatchRunner.AUTH_REGEX.test(txt);
        return {
          detected: true,
          message: txt.slice(0, 160),
          isQuota,
          isCloudflare: false,
          isAuth,
        };
      }
    } catch {}

    // 3. Reuse already-queried lastAssistant and scan status/toast notices for explicit quota or transient error text
    try {
      if (lastAssistant) {
        const text = (lastAssistant?.textContent || '').trim();
        if (!ExcelBatchRunner.UNUSUAL_ACTIVITY_REGEX.test(text) && ExcelBatchRunner.QUOTA_LIMIT_REGEX.test(text)) {
          return {
            detected: true,
            message: text.slice(0, 160),
            isQuota: true,
            isCloudflare: false,
          };
        }
        if (text.length > 5 && text.length < 300 && !text.includes('Autobrow') && ExcelBatchRunner.TRANSIENT_ERROR_REGEX.test(text)) {
          return {
            detected: true,
            message: text.slice(0, 160),
            isQuota: false,
            isCloudflare: false,
          };
        }
      }

      const noticeEls = document.querySelectorAll('[role="status"], [data-testid*="toast"], [data-testid*="limit"]');
      for (const el of Array.from(noticeEls)) {
        const txt = (el.textContent || '').trim();
        if (txt.length > 5 && !txt.includes('Autobrow') && ExcelBatchRunner.QUOTA_LIMIT_REGEX.test(txt)) {
          return {
            detected: true,
            message: txt.slice(0, 160),
            isQuota: true,
            isCloudflare: false,
          };
        }
      }
    } catch {}

    return { detected: false, message: '', isQuota: false, isCloudflare: false };
  }

  /**
   * Finds ChatGPT's active Retry / Regenerate button for recovering from transient errors
   */
  public findRetryButton(includeRegenerateFallback: boolean = true): HTMLElement | null {
    if (typeof document === 'undefined') return null;

    const isEnabledVisibleButton = (el: HTMLElement | null): el is HTMLElement => {
      if (!this.isVisibleNonHud(el)) return false;
      if (el.hasAttribute?.('disabled') || el.getAttribute?.('aria-disabled') === 'true') return false;
      return true;
    };

    const retryTextRegex = includeRegenerateFallback
      ? /^(retry|try again|regenerate|regenerate response)$/i
      : /^(retry|try again)$/i;
    const dismissTextRegex = /^(close|dismiss|cancel)$/i;

    // 1. Buttons inside ChatGPT error banners first (single combined query)
    try {
      const errBtns = typeof document.querySelectorAll === 'function'
        ? Array.from(document.querySelectorAll<HTMLElement>(ExcelBatchRunner.ERROR_CONTAINER_BTN_SELECTOR))
        : [];
      for (let i = errBtns.length - 1; i >= 0; i--) {
        const btn = errBtns[i];
        if (!isEnabledVisibleButton(btn)) continue;
        const lbl = (btn.innerText || btn.textContent || btn.getAttribute?.('aria-label') || '').trim();
        if (dismissTextRegex.test(lbl)) continue;
        return btn;
      }
    } catch {}

    // 2. Explicit Retry / Regenerate selectors
    const explicitSelectors = [
      ...(includeRegenerateFallback ? ['button[data-testid="regenerate-response-button"]'] : []),
      'button[data-testid*="retry" i]',
      'button[aria-label="Retry"]',
      'button[aria-label*="Retry" i]',
      ...(includeRegenerateFallback ? ['button[aria-label*="Regenerate" i]'] : []),
    ];
    for (const sel of explicitSelectors) {
      try {
        const btns = typeof document.querySelectorAll === 'function' ? Array.from(document.querySelectorAll<HTMLElement>(sel)) : [];
        for (let i = btns.length - 1; i >= 0; i--) {
          if (isEnabledVisibleButton(btns[i])) return btns[i];
        }
        const single = document.querySelector<HTMLElement>(sel);
        if (isEnabledVisibleButton(single)) return single;
      } catch {}
    }

    // 3. Fallback: scan main buttons from newest (bottom) upward matching exact Retry/Regenerate text
    try {
      const mainBtns = typeof document.querySelectorAll === 'function'
        ? Array.from(document.querySelectorAll<HTMLElement>('main button, main [role="button"]'))
        : [];
      for (let i = mainBtns.length - 1; i >= 0; i--) {
        const btn = mainBtns[i];
        if (!isEnabledVisibleButton(btn)) continue;
        const label = (btn.innerText || btn.textContent || btn.getAttribute?.('aria-label') || '').trim();
        if (retryTextRegex.test(label)) {
          return btn;
        }
      }
    } catch {}

    return null;
  }

  private clickElementSafely(btn: HTMLElement | null): boolean {
    if (!btn) return false;
    try {
      btn.scrollIntoView?.({ behavior: 'auto', block: 'center' });
    } catch {}
    try {
      if (typeof btn.click === 'function') {
        btn.click();
      } else {
        btn.dispatchEvent?.(new Event('click', { bubbles: true, cancelable: true }));
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Clicks ChatGPT's Retry / Regenerate button if present on page
   */
  public triggerErrorRetry(): boolean {
    return this.clickElementSafely(this.findRetryButton());
  }

  /**
   * Finds the per-image "Retry" button inside a slow/failed ChatGPT image preview tile ("Image unavailable")
   */
  public findUnavailableImageRetryButton(): HTMLElement | null {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;

    const retryLabelRegex = /^(retry|try again)$/i;
    const isUsableBtn = (btn: HTMLElement | null): btn is HTMLElement => {
      if (!btn || !this.isVisibleNonHud(btn)) return false;
      if (btn.hasAttribute?.('disabled') || btn.getAttribute?.('aria-disabled') === 'true') return false;
      const lbl = (btn.innerText || btn.textContent || btn.getAttribute?.('aria-label') || '').trim();
      return retryLabelRegex.test(lbl);
    };

    const assistantMsgs = document.querySelectorAll('[data-message-author-role="assistant"]');
    const lastAssistant = assistantMsgs.length > 0 ? assistantMsgs[assistantMsgs.length - 1] : null;
    const isSupersededByNewerTurn = (el: HTMLElement): boolean => {
      try {
        return Boolean(
          lastAssistant &&
            typeof el.compareDocumentPosition === 'function' &&
            typeof el.contains === 'function' &&
            !el.contains(lastAssistant) &&
            !(lastAssistant as any).contains?.(el) &&
            (el.compareDocumentPosition(lastAssistant) & 4) !== 0
        );
      } catch {
        return false;
      }
    };

    // 1. Check generated image tile containers first (single combined query)
    try {
      const tiles = Array.from(document.querySelectorAll<HTMLElement>(ExcelBatchRunner.TILE_SELECTOR));
      for (let i = tiles.length - 1; i >= 0; i--) {
        const tile = tiles[i];
        if (!this.isVisibleNonHud(tile) || isSupersededByNewerTurn(tile)) continue;
        const tileText = tile.textContent || '';
        const btns = typeof tile.querySelectorAll === 'function'
          ? Array.from(tile.querySelectorAll<HTMLElement>('button, [role="button"]'))
          : [];
        for (const btn of btns) {
          if (isUsableBtn(btn) && (/image unavailable/i.test(tileText) || tileText.length < 120)) {
            return btn;
          }
        }
      }
    } catch {}

    // 2. Fallback: <span role="status">Image unavailable</span> with sibling <button>Retry</button>
    try {
      const statusEls = Array.from(document.querySelectorAll<HTMLElement>('[role="status"]'));
      for (let i = statusEls.length - 1; i >= 0; i--) {
        const st = statusEls[i];
        if (!this.isVisibleNonHud(st) || isSupersededByNewerTurn(st)) continue;
        if (!/image unavailable/i.test((st.textContent || '').trim())) continue;
        const container = st.parentElement;
        if (!container || typeof container.querySelectorAll !== 'function') continue;
        const btns = Array.from(container.querySelectorAll<HTMLElement>('button, [role="button"]'));
        for (const btn of btns) {
          if (isUsableBtn(btn)) return btn;
        }
      }
    } catch {}

    return null;
  }

  /**
   * Clicks the per-image "Retry" button on an "Image unavailable" placeholder tile to load the display
   */
  public retryUnavailableImageDisplay(): boolean {
    return this.clickElementSafely(this.findUnavailableImageRetryButton());
  }

  /**
   * Captures a baseline snapshot of non-avatar generated images and ChatGPT image-tile placeholders
   */
  public getGeneratedImageSnapshot(
    imageSelector: string = ExcelBatchRunner.DEFAULT_IMAGE_SELECTOR
  ): { count: number; srcs: Set<string>; tileCount: number } {
    const srcs = new Set<string>();
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
      return { count: 0, srcs, tileCount: 0 };
    }

    const imgQuery = imageSelector.includes('[data-message-author-role="assistant"] img')
      ? imageSelector
      : `[data-message-author-role="assistant"] img, ${imageSelector}`;
    const seen = new Set<HTMLElement>();

    try {
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(imgQuery));
      for (const img of imgs) {
        if (seen.has(img)) continue;
        seen.add(img);
        // Exclude Autobrow HUD and explicitly hidden nodes, but allow 0x0 images whose preview is still loading over slow net
        if (typeof img.closest === 'function' && img.closest('#autobrow-excel-hud')) continue;
        if (img.hasAttribute?.('hidden') || img.style?.display === 'none' || img.style?.visibility === 'hidden') continue;

        const src = (img.getAttribute?.('src') || img.src || img.getAttribute?.('srcset') || img.getAttribute?.('data-src') || '').trim();
        const alt = (img.getAttribute?.('alt') || img.alt || '').trim();
        if (/avatar|favicon|profile|emoji/i.test(`${alt} ${src}`)) continue;
        if (typeof img.naturalWidth === 'number' && img.naturalWidth > 0 && img.naturalWidth < 64) continue;
        if (typeof img.width === 'number' && img.width > 0 && img.width < 64) continue;

        if (src && src !== 'about:blank') {
          srcs.add(src);
        } else if (/generated|knowsights|image/i.test(alt)) {
          srcs.add(`alt:${alt}`);
        }
      }
    } catch {}

    // Count ChatGPT generated-image placeholder tiles (even if slow network shows "Image unavailable")
    const seenTiles = new Set<HTMLElement>();
    try {
      const tiles = Array.from(document.querySelectorAll<HTMLElement>(ExcelBatchRunner.TILE_SELECTOR));
      for (const tile of tiles) {
        if (seenTiles.has(tile)) continue;
        if (typeof tile.closest === 'function' && tile.closest('#autobrow-excel-hud')) continue;
        if (tile.hasAttribute?.('hidden') || tile.style?.display === 'none' || tile.style?.visibility === 'hidden') continue;
        seenTiles.add(tile);
      }
    } catch {}

    return { count: srcs.size, srcs, tileCount: seenTiles.size };
  }

  /**
   * Checks whether at least one new generated image or generated-image tile appeared since baseline
   */
  public hasNewGeneratedImage(
    baseline: { count: number; srcs: Set<string>; tileCount?: number },
    imageSelector: string = ExcelBatchRunner.DEFAULT_IMAGE_SELECTOR
  ): boolean {
    const current = this.getGeneratedImageSnapshot(imageSelector);
    if (current.count > baseline.count || current.tileCount > (baseline.tileCount ?? 0)) return true;
    for (const src of current.srcs) {
      if (!baseline.srcs.has(src)) return true;
    }
    return false;
  }

  /**
   * Strictly checks whether the CURRENT submitted prompt turn has a completed generated image artifact.
   * Prevents late-finishing images from a previous turn or active loading shimmers from advancing the queue early.
   */
  public hasTurnImageReady(options: {
    baselineAssistantCount: number;
    imageBaseline: { count: number; srcs: Set<string>; tileCount?: number };
    imageSelector?: string;
    isGenerating?: boolean;
  }): boolean {
    if (options.isGenerating) return false;
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return false;

    const assistantMsgs = document.querySelectorAll('[data-message-author-role="assistant"]');
    if (options.baselineAssistantCount > 0 || assistantMsgs.length > 0) {
      if (assistantMsgs.length <= options.baselineAssistantCount) {
        return false;
      }

      const artifactSelector =
        'img:not([alt*="avatar" i]):not([alt*="profile" i]), [data-web-image-tile="true"], [data-image-transparency-backdrop-scope], [class*="generated-image-preview"], button[aria-label*="Download" i], a[download], canvas';

      for (let idx = options.baselineAssistantCount; idx < assistantMsgs.length; idx++) {
        const turnEl = assistantMsgs[idx] as HTMLElement | undefined;
        if (!turnEl || typeof turnEl.querySelectorAll !== 'function') continue;

        const candidates = Array.from(turnEl.querySelectorAll<HTMLElement>(artifactSelector));
        for (const el of candidates) {
          if (typeof el.closest === 'function' && el.closest('#autobrow-excel-hud')) continue;
          if (el.hasAttribute?.('hidden') || el.style?.display === 'none' || el.style?.visibility === 'hidden') {
            continue;
          }

          if (el.tagName?.toLowerCase() === 'img') {
            const img = el as HTMLImageElement;
            const src = (
              img.getAttribute?.('src') ||
              img.src ||
              img.getAttribute?.('srcset') ||
              img.getAttribute?.('data-src') ||
              ''
            ).trim();
            const alt = (img.getAttribute?.('alt') || img.alt || '').trim();
            if (/avatar|favicon|profile|emoji/i.test(`${alt} ${src}`)) continue;
            if (typeof img.naturalWidth === 'number' && img.naturalWidth > 0 && img.naturalWidth < 64) continue;
            if (typeof img.width === 'number' && img.width > 0 && img.width < 64) continue;
            if (src && src !== 'about:blank') return true;
            if (/generated|knowsights|image/i.test(alt)) return true;
            continue;
          }

          const hasActiveLoader = Boolean(el.querySelector?.('[role="progressbar"]'));
          if (!hasActiveLoader) {
            return true;
          }
        }
      }

      return false;
    }

    return this.hasNewGeneratedImage(options.imageBaseline, options.imageSelector);
  }

  /**
   * Automatically waits and clicks ChatGPT's Retry button; first 5 retries run at 30s intervals,
   * and if errors remain unresolved despite retries, backs off to waiting 15 minutes (900s) forever
   */
  public async waitForTransientErrorRecovery(options: {
    rowNum: number;
    totalRows: number;
    initialMessage: string;
    retryIntervalSeconds?: number;
    unresolvedWaitSeconds?: number;
    escalateAfterAttempts?: number;
    initialFailureCount?: number;
    extendedIntervalSeconds?: number;
    phase1Attempts?: number;
    maxAttempts?: number;
    statusTitle?: string;
    retryCountdownLabel?: string;
    extendedWaitLabel?: string;
    retryActionStatus?: string;
    isIssueStillPresent?: () => boolean;
    onRetryAction?: () => boolean | Promise<boolean>;
    onStatus?: (html: string, badgeText: string) => void;
    onManualFallback?: () => void | Promise<void>;
    isStopped?: () => boolean;
    isPaused?: () => boolean;
    sleepFn?: (ms: number) => Promise<void>;
  }): Promise<'resolved' | 'stopped' | 'failed'> {
    const hasLegacySchedule = options.phase1Attempts !== undefined || options.extendedIntervalSeconds !== undefined;
    const phase1IntervalSec = Math.max(1, options.retryIntervalSeconds ?? 30);
    const phase1Attempts = Math.max(1, options.phase1Attempts ?? options.escalateAfterAttempts ?? 5);
    const extendedIntervalSec = Math.max(1, options.extendedIntervalSeconds ?? options.unresolvedWaitSeconds ?? 900);
    const initialFailures = Math.max(0, options.initialFailureCount ?? 0);
    const maxAttempts = options.maxAttempts !== undefined ? Math.max(1, options.maxAttempts) : Number.POSITIVE_INFINITY;
    const sleepFn = options.sleepFn ?? ((ms: number) => BackgroundKeepAliveEngine.sleep(ms));
    const isStopped = options.isStopped ?? (() => this.shouldStop);
    const isPaused = options.isPaused ?? (() => this.isPaused);
    const defaultIssueCheck = () => this.detectChatError().detected;
    const isIssueStillPresent = options.isIssueStillPresent ?? defaultIssueCheck;
    const fmtTime = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

    let latestMessage = options.initialMessage;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const effectiveAttempt = initialFailures + attempt;
      const inExtendedPhase = effectiveAttempt > phase1Attempts;
      const intervalSec = inExtendedPhase ? extendedIntervalSec : phase1IntervalSec;
      const phaseTag = hasLegacySchedule
        ? inExtendedPhase
          ? `#${attempt} • ∞ 5m`
          : `#${attempt}/${phase1Attempts}`
        : inExtendedPhase
        ? `#${effectiveAttempt} • 15m wait`
        : `#${effectiveAttempt}`;

      // Countdown before clicking Retry (re-checks every 1s & immediately on unpause so resolved errors clear right away)
      for (let remaining = intervalSec; remaining > 0; remaining--) {
        if (isStopped()) return 'stopped';
        let wasPaused = false;
        while (isPaused()) {
          wasPaused = true;
          await sleepFn(500);
          if (isStopped()) return 'stopped';
        }
        if (wasPaused || remaining < intervalSec) {
          const check = this.detectChatError();
          if (check.isQuota || check.isCloudflare || check.isAuth) return 'failed';
          if (!isIssueStillPresent()) return 'resolved';
          if (check.detected) latestMessage = check.message;
        }
        const statusTitle = options.statusTitle ?? '⚠️ ChatGPT Error';
        const waitReason = inExtendedPhase && !hasLegacySchedule
          ? options.extendedWaitLabel ?? 'Errors unresolved despite retries — waiting 15m before next retry:'
          : options.retryCountdownLabel ?? 'Clicking Retry automatically in';
        options.onStatus?.(
          `${statusTitle} (Auto-Retry ${phaseTag}): "${latestMessage}"\n${waitReason} ${fmtTime(remaining)}...`,
          inExtendedPhase && !hasLegacySchedule ? `⏳ ${fmtTime(remaining)}` : `🔄 Retry ${fmtTime(remaining)}`
        );
        await sleepFn(1000);
      }

      if (isStopped()) return 'stopped';
      const preClickErr = this.detectChatError();
      if (preClickErr.isQuota || preClickErr.isCloudflare || preClickErr.isAuth) return 'failed';
      if (!isIssueStillPresent()) return 'resolved';
      if (preClickErr.detected) latestMessage = preClickErr.message;

      const actionStatus = options.retryActionStatus ?? 'clicking ChatGPT Retry button...';
      options.onStatus?.(
        `[${options.rowNum}/${options.totalRows}] Auto-retry ${phaseTag}: ${actionStatus}`,
        `🔄 Retrying #${effectiveAttempt}`
      );

      const clicked = options.onRetryAction ? await options.onRetryAction() : this.triggerErrorRetry();
      if (clicked) {
        this.scrollToBottom();
      } else {
        await options.onManualFallback?.();
        this.scrollToBottom();
      }

      // Give ChatGPT UI up to 3s to clear the error banner and/or start regenerating
      for (let step = 0; step < 6; step++) {
        if (isStopped()) return 'stopped';
        await sleepFn(500);
        const postErr = this.detectChatError();
        if (postErr.isQuota || postErr.isCloudflare || postErr.isAuth) {
          return 'failed';
        }
        if (!isIssueStillPresent() || (!postErr.detected && this.isGenerationInProgress())) {
          return 'resolved';
        }
        if (postErr.detected) latestMessage = postErr.message;
      }
    }

    return 'failed';
  }

  /**
   * Renders the live interactive queue drawer with recent rows and click-to-jump capability
   */
  public renderLiveTable(forceRender: boolean = false): void {
    if (typeof document === 'undefined') return;
    const listBody = document.getElementById('autobrow-live-table-body');
    const badge = document.getElementById('autobrow-live-table-badge');
    if (!listBody) return;

    if (badge) {
      badge.innerText = `${this.processedRows.size}/${this.rows.length}`;
    }

    // Skip DOM rebuild while the drawer is collapsed
    if (!forceRender && (listBody as HTMLElement).style?.display === 'none') {
      return;
    }

    if (this.rows.length === 0) {
      clearElement(listBody);
      if (typeof listBody.appendChild === 'function' && typeof document.createElement === 'function') {
        const emptyEl = document.createElement('div');
        emptyEl.setAttribute('style', 'font-size:11px; color:var(--hud-muted); padding:6px; text-align:center;');
        emptyEl.textContent = 'No rows loaded.';
        listBody.appendChild(emptyEl);
      } else {
        listBody.textContent = 'No rows loaded.';
      }
      return;
    }

    const cur = this.currentIndex;
    const start = Math.max(0, cur - 3);
    const end = Math.min(this.rows.length, Math.max(start + 8, cur + 5));

    clearElement(listBody);
    const container: any =
      typeof document.createDocumentFragment === 'function' && typeof listBody.appendChild === 'function'
        ? document.createDocumentFragment()
        : listBody;

    for (let i = start; i < end; i++) {
      const isDone = this.processedRows.has(i);
      const isCurrent = this.isRunning && i === cur;
      const promptSnippet = this.rows[i]?.slice(0, 32) || `Row ${i + 1}`;

      const rowEl = document.createElement('div');
      rowEl.className = 'autobrow-live-row';
      rowEl.setAttribute('data-row-idx', String(i));
      rowEl.setAttribute(
        'style',
        `display: flex; align-items: center; justify-content: space-between; padding: 5px 8px; border-radius: 6px; background: ${isCurrent ? 'rgba(99, 102, 241, 0.14)' : 'var(--hud-input-bg)'}; border: 1px solid ${isCurrent ? '#818cf8' : 'var(--hud-subcard-border)'}; font-size: 11px; cursor: pointer;`
      );
      rowEl.title = `Click to jump to Row ${i + 1}`;

      const leftWrap = document.createElement('div');
      leftWrap.setAttribute(
        'style',
        'display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 68%;'
      );

      const numBold = document.createElement('b');
      numBold.setAttribute('style', 'color: var(--hud-accent); min-width: 24px; font-family: ui-monospace, monospace;');
      numBold.textContent = `#${i + 1}`;

      const promptSpan = document.createElement('span');
      promptSpan.setAttribute('style', 'color: var(--hud-text); text-overflow: ellipsis; overflow: hidden;');
      promptSpan.textContent = `"${promptSnippet}..."`;

      leftWrap.appendChild(numBold);
      leftWrap.appendChild(promptSpan);

      const rightWrap = document.createElement('div');
      rightWrap.setAttribute('style', 'display: flex; align-items: center; gap: 4px;');

      const badgeSpan = document.createElement('span');
      if (isCurrent) {
        badgeSpan.setAttribute(
          'style',
          'background:var(--hud-badge-active-bg); color:var(--hud-badge-active-text); padding:1px 6px; border-radius:4px; font-size:11px; font-weight:600;'
        );
        badgeSpan.textContent = '⚙️ In Progress';
      } else if (isDone) {
        badgeSpan.setAttribute(
          'style',
          'background:var(--hud-success-bg); color:var(--hud-success); border:1px solid var(--hud-success-border); padding:1px 6px; border-radius:4px; font-size:11px; font-weight:600;'
        );
        badgeSpan.textContent = '✅ Done';
      } else {
        badgeSpan.setAttribute(
          'style',
          'background:var(--hud-subcard-bg); color:var(--hud-muted); border:1px solid var(--hud-subcard-border); padding:1px 6px; border-radius:4px; font-size:11px; font-weight:500;'
        );
        badgeSpan.textContent = '⏳ Pending';
      }
      rightWrap.appendChild(badgeSpan);

      rowEl.appendChild(leftWrap);
      rowEl.appendChild(rightWrap);

      if (typeof container.appendChild === 'function') {
        container.appendChild(rowEl);
      }
    }

    if (container !== listBody && typeof listBody.appendChild === 'function') {
      listBody.appendChild(container);
    }

    if (!(listBody as any).__autobrowDelegatedClick && typeof listBody.addEventListener === 'function') {
      (listBody as any).__autobrowDelegatedClick = true;
      listBody.addEventListener('click', (e: Event) => {
        const target = (e.target as HTMLElement | null)?.closest?.('.autobrow-live-row') as HTMLElement | null;
        if (!target) return;
        const rowIdx = parseInt(target.getAttribute('data-row-idx') || '0', 10);
        const startRowInput = document.getElementById('autobrow-start-row') as HTMLInputElement | null;
        const btnStart = document.getElementById('autobrow-btn-start') as HTMLButtonElement | null;
        if (startRowInput) {
          startRowInput.value = String(rowIdx + 1);
          startRowInput.dispatchEvent(new Event('change'));
        }
        if (btnStart && !this.isRunning) {
          btnStart.innerText = `▶ Start from Row ${rowIdx + 1}`;
        }
        const statusBar = document.getElementById('autobrow-status-bar');
        if (statusBar) {
          renderSegments(statusBar, [
            'Target set to ',
            { bold: true, style: 'color:var(--hud-accent);', text: `Row ${rowIdx + 1}` },
            `: "${this.rows[rowIdx]?.slice(0, 40)}..."`,
          ]);
        }
        this.renderLiveTable(true);
      });
    }
  }

  /**
   * Generates a storage key for tracking progress of a specific file + sheet
   */
  public getStorageKey(fileName: string, sheetName: string, fileSize?: number): string {
    const safeName = (fileName || 'excel_batch').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeSheet = (sheetName || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `autobrow_progress_${safeName}_${safeSheet}${fileSize ? '_' + fileSize : ''}`;
  }

  /**
   * Loads saved processed row indices from persistent storage
   */
  public loadSavedProgress(key: string): Set<number> {
    const set = new Set<number>();
    if (!key) return set;
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.processed)) {
            parsed.processed.forEach((idx: number) => {
              if (typeof idx === 'number' && !isNaN(idx)) set.add(idx);
            });
          }
        }
      }
    } catch {}
    return set;
  }

  /**
   * Persists processed row indices to persistent storage
   */
  public saveProgress(key: string, processed: Set<number>, lastIndex: number): void {
    if (!key) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          key,
          JSON.stringify({
            processed: Array.from(processed),
            lastIndex,
            updated: Date.now(),
          })
        );
      }
    } catch {}
  }

  /**
   * Clears saved progress for the current file
   */
  public clearSavedProgress(key: string): void {
    if (!key) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {}
  }

  public getProcessedRows(): Set<number> {
    return this.processedRows;
  }

  /**
   * Updates the HUD resume banner and start button text based on current progress
   */
  public updateProgressUI(): void {
    if (typeof document === 'undefined') return;
    const total = this.rows.length;
    const completed = this.processedRows.size;
    const resumeBanner = document.getElementById('autobrow-resume-banner');
    const resumeText = document.getElementById('autobrow-resume-text');
    const startRowInput = document.getElementById('autobrow-start-row') as HTMLInputElement | null;
    const btnStart = document.getElementById('autobrow-btn-start') as HTMLButtonElement | null;
    const btnExport = document.getElementById('autobrow-btn-export') as HTMLElement | null;

    if (!resumeBanner) return;

    if (total > 0 && completed > 0) {
      resumeBanner.style.display = 'flex';
      if (resumeText) {
        renderSegments(resumeText, ['💾 ', { bold: true, text: `${completed} of ${total}` }, ' rows processed.']);
      }
      if (btnExport) btnExport.style.display = 'inline-flex';

      // Find first unprocessed index
      let nextUnprocessed = 0;
      for (let idx = 0; idx < total; idx++) {
        if (!this.processedRows.has(idx)) {
          nextUnprocessed = idx;
          break;
        }
      }

      if (startRowInput && !this.isRunning) {
        startRowInput.value = String(nextUnprocessed + 1);
        startRowInput.max = String(total);
      }

      const remaining = total - completed;
      if (btnStart && !this.isRunning) {
        if (remaining > 0) {
          btnStart.innerText = `▶ Resume from Row ${nextUnprocessed + 1} (${remaining} left)`;
        } else {
          btnStart.innerText = `✓ All ${total} Rows Completed`;
        }
      }
    } else if (total > 0) {
      resumeBanner.style.display = 'flex';
      if (resumeText) {
        renderSegments(resumeText, ['Ready: ', { bold: true, text: String(total) }, ' total rows.']);
      }
      if (btnExport) btnExport.style.display = 'none';
      if (startRowInput && !this.isRunning) {
        startRowInput.max = String(total);
      }
      if (btnStart && !this.isRunning) {
        btnStart.innerText = `▶ Start ${total} Rows`;
      }
    } else {
      resumeBanner.style.display = 'none';
      if (btnExport) btnExport.style.display = 'none';
    }
    this.renderLiveTable();
  }

  /**
   * Automatically ensures that a 'Status' column exists in this.rawTable and syncs all processed rows
   */
  public ensureStatusColumn(): void {
    if (!this.rawTable || this.rawTable.length === 0) return;
    const firstRow = this.rawTable[0];
    if (!firstRow) return;

    if (this.statusColIdx === -1) {
      let foundIdx = -1;
      for (let c = 0; c < firstRow.length; c++) {
        if (/^(status|autobrow_status|state|processed)$/i.test(String(firstRow[c] || '').trim())) {
          foundIdx = c;
          break;
        }
      }
      if (foundIdx !== -1) {
        this.statusColIdx = foundIdx;
      } else {
        firstRow.push('Status');
        this.statusColIdx = firstRow.length - 1;
      }
    }

    // Synchronize all processed row indices into rawTable
    this.processedRows.forEach((rowIdx) => {
      const tableRow = this.skipHeader ? rowIdx + 1 : rowIdx;
      if (this.rawTable[tableRow]) {
        this.rawTable[tableRow][this.statusColIdx] = 'Processed';
      }
    });
  }

  /**
   * Exports the updated workbook containing the "Status" column marking "Processed"
   */
  public exportUpdatedWorkbook(): void {
    try {
      this.ensureStatusColumn();
      const wb = this.workbook || XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(this.rawTable);
      const sheetName = this.currentSheetName || 'Prompts_Batch';
      wb.Sheets[sheetName] = ws;
      if (!wb.SheetNames.includes(sheetName)) {
        wb.SheetNames.push(sheetName);
      }
      const baseName = (this.currentFileName || 'prompts').replace(/\.[^/.]+$/, '');
      const outName = `${baseName}_processed.xlsx`;

      if (typeof XLSX.writeFile === 'function') {
        XLSX.writeFile(wb, outName);
      } else {
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([wbout], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = outName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch (err) {
      console.error('[Autobrow] Failed to export updated workbook', err);
    }
  }

  public static get inMemoryTasks(): Record<string, ExcelBatchTask> {
    return getInMemoryExcelTasksCache();
  }

  public static set inMemoryTasks(tasks: Record<string, ExcelBatchTask>) {
    setInMemoryExcelTasksCache(tasks);
  }

  public static get inMemoryActiveTaskId(): string {
    return getInMemoryActiveExcelTaskIdCache();
  }

  public static set inMemoryActiveTaskId(taskId: string) {
    setInMemoryActiveExcelTaskIdCache(taskId);
  }

  /**
   * Safe check for active, valid Chrome extension runtime context
   */
  public static isExtensionContextValid(): boolean {
    return isExcelExtensionContextValid();
  }

  public static getLocalStorageTasks(): Record<string, ExcelBatchTask> {
    return getLocalStorageExcelTasks();
  }

  public static getLocalStorageActiveTaskId(): string {
    return getLocalStorageActiveExcelTaskId();
  }

  /**
   * Retrieves all saved batch tasks from persistent storage (with zero-crash fallback)
   */
  public static async getStoredTasks(): Promise<Record<string, ExcelBatchTask>> {
    return getStoredExcelTasks();
  }

  /**
   * Writes all saved batch tasks to persistent storage
   */
  public static async setStoredTasks(tasks: Record<string, ExcelBatchTask>): Promise<void> {
    return setStoredExcelTasks(tasks);
  }

  /**
   * Loads global per-prompt suffix & post-batch completion prompt preferences
   */
  public static loadPromptExtras(): ExcelPromptExtrasConfig {
    const defaults: ExcelPromptExtrasConfig = {
      suffixEnabled: true,
      suffixText: ExcelBatchRunner.DEFAULT_PROMPT_SUFFIX,
      postBatchEnabled: true,
      postBatchText: ExcelBatchRunner.DEFAULT_POST_BATCH_PROMPT,
    };
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(ExcelBatchRunner.STORAGE_PROMPT_EXTRAS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            suffixEnabled:
              typeof parsed?.suffixEnabled === 'boolean' ? parsed.suffixEnabled : defaults.suffixEnabled,
            suffixText:
              typeof parsed?.suffixText === 'string' ? parsed.suffixText : defaults.suffixText,
            postBatchEnabled:
              typeof parsed?.postBatchEnabled === 'boolean'
                ? parsed.postBatchEnabled
                : defaults.postBatchEnabled,
            postBatchText:
              typeof parsed?.postBatchText === 'string'
                ? parsed.postBatchText
                : defaults.postBatchText,
          };
        }
      }
    } catch {}
    return defaults;
  }

  /**
   * Saves global per-prompt suffix & post-batch completion prompt preferences
   */
  public static savePromptExtras(prefs: ExcelPromptExtrasConfig): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ExcelBatchRunner.STORAGE_PROMPT_EXTRAS_KEY, JSON.stringify(prefs));
      }
    } catch {}
  }

  /**
   * Concatenates optional instructional line onto a base row prompt
   */
  public composePromptWithSuffix(
    basePrompt: string,
    suffix?: string,
    enabled: boolean = true
  ): string {
    const cleanBase = String(basePrompt || '').trim();
    const cleanSuffix = String(suffix || '').trim();
    if (!enabled || !cleanSuffix) return cleanBase;
    if (!cleanBase) return cleanSuffix;
    return `${cleanBase}\n\n${cleanSuffix}`;
  }

  /**
   * Evaluates whether the one-shot post-batch audit prompt should be dispatched,
   * preventing infinite check loops once already verified or when 0 rows executed.
   */
  public shouldSendPostBatchPrompt(params: {
    enabled: boolean;
    promptText: string;
    shouldStop: boolean;
    rowsProcessedInRun: number;
    totalRows: number;
    processedCount: number;
    isRerunMode: boolean;
    alreadyChecked: boolean;
  }): { allow: boolean; reason?: string } {
    if (!params.enabled || !String(params.promptText || '').trim()) {
      return { allow: false, reason: 'disabled_or_empty' };
    }
    if (params.shouldStop) {
      return { allow: false, reason: 'stopped' };
    }
    if (params.alreadyChecked && !params.isRerunMode) {
      return { allow: false, reason: 'already_checked' };
    }
    if (params.rowsProcessedInRun <= 0) {
      return { allow: false, reason: 'no_rows_processed' };
    }
    if (!params.isRerunMode && (params.totalRows <= 0 || params.processedCount < params.totalRows)) {
      return { allow: false, reason: 'batch_incomplete' };
    }
    return { allow: true };
  }

  /**
   * Detects when the post-batch audit response confirms zero missing images remain
   */
  public isPostBatchResponseNoMissing(responseText: string): boolean {
    const trimmed = String(responseText || '').trim();
    if (!trimmed) return false;
    if (/^\s*(?:```[a-z]*\s*)?none(?:\s*```)?\s*$/i.test(trimmed)) {
      return true;
    }
    return /\b(no missing images?|all images (?:are )?uploaded|0 missing|none missing|nothing missing)\b/i.test(
      trimmed
    );
  }

  /**
   * Submits composer text via Enter keystroke and safe Send button fallback (never clicks Stop)
   */
  public submitComposerPrompt(inputSelector: string, fallbackEl?: HTMLElement | null): void {
    const liveInput = this.findComposerElement(inputSelector) || fallbackEl || null;
    if (liveInput) {
      liveInput.focus();
      const enterOpts: KeyboardEventInit = {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        charCode: 13,
        bubbles: true,
        cancelable: true,
        composed: true,
      };
      liveInput.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
      liveInput.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
      liveInput.dispatchEvent(new KeyboardEvent('keyup', enterOpts));
    }

    const stillHasText = liveInput ? this.isPromptStillUnsubmitted(liveInput) : true;
    const sendBtn = this.findSendButton();
    const btnTestId = (sendBtn?.getAttribute?.('data-testid') || '').toLowerCase();
    const btnAriaLabel = (sendBtn?.getAttribute?.('aria-label') || '').toLowerCase();
    const isStopBtn = btnTestId.includes('stop') || btnAriaLabel.includes('stop');
    if (
      stillHasText &&
      sendBtn &&
      !isStopBtn &&
      !sendBtn.hasAttribute('disabled') &&
      sendBtn.getAttribute('aria-disabled') !== 'true'
    ) {
      try {
        sendBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
        sendBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        sendBtn.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, cancelable: true }));
        sendBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        sendBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        if (typeof sendBtn.click === 'function') sendBtn.click();
      } catch {}
    }
  }

  /**
   * Dispatches the post-batch completion audit prompt after all target rows complete,
   * waiting for completion without requiring a newly generated image.
   */
  public async sendPostBatchPrompt(options: {
    promptText: string;
    inputSelector: string;
    sendDelaySeconds: number;
    busyTimeoutSeconds: number;
    waitForStop: boolean;
    setStatus: (content: string | Array<string | RichSegment>, cacheKey?: string) => void;
    setBadge: (text: string) => void;
    runErrorGuard?: (
      rowNum: number,
      allowManualFallback: boolean
    ) => Promise<'clear' | 'recovered' | 'pause' | 'stopped'>;
  }): Promise<{ sent: boolean; noMissingConfirmed?: boolean; reason?: string }> {
    const cleanPrompt = String(options.promptText || '').trim();
    if (!cleanPrompt || this.shouldStop) {
      return { sent: false, reason: 'empty_or_stopped' };
    }

    const { inputSelector, sendDelaySeconds, busyTimeoutSeconds, waitForStop, setStatus, setBadge } =
      options;

    // 1. Wait if the final image generation is still active before pasting
    if (waitForStop && this.isGenerationInProgress()) {
      let settledCount = 0;
      let waitedPrev = 0;
      while (settledCount < 2 && waitedPrev < busyTimeoutSeconds && !this.shouldStop) {
        while (this.isPaused && !this.shouldStop) {
          setBadge('⏸ Paused (Post-Batch)');
          await BackgroundKeepAliveEngine.sleep(500);
        }
        if (this.shouldStop) break;
        if (this.isGenerationInProgress()) {
          settledCount = 0;
          setStatus(`📋 Waiting for final image before post-batch audit... (${waitedPrev}s)`);
          setBadge('⏳ Post-Batch');
        } else {
          settledCount += 1;
        }
        if (settledCount >= 2) break;
        await BackgroundKeepAliveEngine.sleep(1000);
        waitedPrev += 1;
      }
      if (this.shouldStop) return { sent: false, reason: 'stopped' };
    }

    // 2. Check page errors before inserting audit prompt
    if (options.runErrorGuard) {
      const guard = await options.runErrorGuard(this.rows.length || 1, false);
      if (guard === 'stopped' || guard === 'pause') {
        return { sent: false, reason: 'error_guard' };
      }
    }

    // 3. Locate composer
    let inputEl = this.findComposerElement(inputSelector);
    if (!inputEl) {
      for (let attempt = 0; attempt < 10 && !this.shouldStop && !inputEl; attempt++) {
        setStatus('📋 Waiting for chat composer before sending post-batch audit...');
        await BackgroundKeepAliveEngine.sleep(500);
        inputEl = this.findComposerElement(inputSelector);
      }
    }
    if (this.shouldStop) return { sent: false, reason: 'stopped' };
    if (!inputEl) return { sent: false, reason: 'composer_not_found' };

    // 4. Focus & paste full audit prompt
    this.activateAndFocus(inputEl);
    await BackgroundKeepAliveEngine.sleep(60);
    this.simulateInput(inputEl, cleanPrompt);

    const prefixCheck = cleanPrompt.slice(0, 8);
    const readCurrentText = (el: HTMLElement): string => {
      const resolved = this.resolveEditableElement(el);
      return (
        (resolved as HTMLTextAreaElement).value ??
        resolved.innerText ??
        resolved.textContent ??
        ''
      ).trim();
    };
    if (prefixCheck && !readCurrentText(inputEl).includes(prefixCheck)) {
      await BackgroundKeepAliveEngine.sleep(120);
      this.activateAndFocus(inputEl);
      this.simulateInput(inputEl, cleanPrompt);
    }

    // 5. Send delay countdown
    for (let s = sendDelaySeconds; s > 0; s--) {
      if (this.shouldStop) return { sent: false, reason: 'stopped' };
      while (this.isPaused && !this.shouldStop) {
        await BackgroundKeepAliveEngine.sleep(500);
      }
      if (this.shouldStop) return { sent: false, reason: 'stopped' };
      setStatus(`📋 Post-batch Drive audit prompt pasted. Sending in ${s}s...`);
      setBadge('📋 Post-Batch');
      await BackgroundKeepAliveEngine.sleep(1000);
    }

    const assistantBefore =
      typeof document !== 'undefined' && typeof document.querySelectorAll === 'function'
        ? document.querySelectorAll('[data-message-author-role="assistant"]').length
        : 0;

    // 6. Submit once & scroll
    this.submitComposerPrompt(inputSelector, inputEl);
    this.scrollToBottom();

    // Retry submit once after 2s only if prompt text is still sitting unsubmitted in composer
    await BackgroundKeepAliveEngine.sleep(2000);
    if (!this.shouldStop) {
      const liveComposer = this.findComposerElement(inputSelector) || inputEl;
      if (liveComposer && this.isPromptStillUnsubmitted(liveComposer) && !this.isGenerationInProgress()) {
        this.submitComposerPrompt(inputSelector, liveComposer);
        this.scrollToBottom();
      }
    }

    // 7. Wait for audit response to finish generating (NO image required!)
    if (waitForStop && !this.shouldStop) {
      for (let startWait = 0; startWait < 6 && !this.shouldStop; startWait++) {
        const assistantNow =
          typeof document !== 'undefined' && typeof document.querySelectorAll === 'function'
            ? document.querySelectorAll('[data-message-author-role="assistant"]').length
            : 0;
        if (this.isGenerationInProgress() || assistantNow > assistantBefore) {
          break;
        }
        await BackgroundKeepAliveEngine.sleep(1000);
      }

      const maxPostWait = Math.max(busyTimeoutSeconds, 180);
      let postSettled = 0;
      let postWaited = 0;
      while (postSettled < 2 && postWaited < maxPostWait && !this.shouldStop) {
        while (this.isPaused && !this.shouldStop) {
          setBadge('⏸ Paused (Post-Batch)');
          await BackgroundKeepAliveEngine.sleep(500);
        }
        if (this.shouldStop) break;
        if (this.isGenerationInProgress()) {
          postSettled = 0;
          setStatus(`📋 Running post-batch Drive audit... (${postWaited}s)`);
          setBadge(`📋 Auditing (${postWaited}s)`);
        } else {
          postSettled += 1;
        }
        if (postSettled >= 2) break;
        await BackgroundKeepAliveEngine.sleep(1000);
        postWaited += 1;
      }
    }

    let noMissingConfirmed = false;
    try {
      if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
        const turns = document.querySelectorAll('[data-message-author-role="assistant"]');
        if (turns.length > 0) {
          const latestText = String(turns[turns.length - 1]?.textContent || '');
          noMissingConfirmed = this.isPostBatchResponseNoMissing(latestText);
        }
      }
    } catch {}

    return { sent: !this.shouldStop, noMissingConfirmed };
  }

  /**
   * Retrieves active task ID
   */
  public static async getStoredActiveTaskId(): Promise<string> {
    return getStoredActiveExcelTaskId();
  }

  /**
   * Sets active task ID
   */
  public static async setStoredActiveTaskId(taskId: string): Promise<void> {
    return setStoredActiveExcelTaskId(taskId);
  }

  /**
   * Saves the current task session including the full 2D rawTable with updated Status column
   */
  public async saveCurrentTask(options: { syncCloud?: boolean } = {}): Promise<void> {
    if (!this.currentTaskId || !this.rawTable || this.rawTable.length === 0) return;
    this.ensureStatusColumn();

    const tasks = await ExcelBatchRunner.getStoredTasks();
    const customColsInput = (document.getElementById('autobrow-custom-cols-input') as HTMLInputElement)?.value || '1, 2';
    const customDelim = (document.getElementById('autobrow-custom-delim-select') as HTMLSelectElement)?.value || ' ';
    const storedExtras = ExcelBatchRunner.loadPromptExtras();
    const suffixEnabledEl = document.getElementById('autobrow-suffix-enabled') as HTMLInputElement | null;
    const suffixInputEl = document.getElementById('autobrow-suffix-input') as HTMLTextAreaElement | null;
    const postEnabledEl = document.getElementById('autobrow-post-batch-enabled') as HTMLInputElement | null;
    const postInputEl = document.getElementById('autobrow-post-batch-input') as HTMLTextAreaElement | null;

    const task: ExcelBatchTask = {
      id: this.currentTaskId,
      name: `${this.currentFileName || 'Batch Task'}${this.currentSheetName ? ` (${this.currentSheetName})` : ''}`,
      fileName: this.currentFileName,
      sheetName: this.currentSheetName,
      rawTable: this.rawTable,
      statusColIdx: this.statusColIdx,
      selectedMode: this.selectedMode,
      skipHeader: this.skipHeader,
      customColsInput,
      customDelim,
      processedRows: Array.from(this.processedRows),
      lastRowIndex: this.currentIndex,
      totalRows: this.rows.length,
      completed: this.rows.length > 0 && this.processedRows.size >= this.rows.length,
      promptSuffixEnabled: suffixEnabledEl ? suffixEnabledEl.checked : storedExtras.suffixEnabled,
      promptSuffixText: suffixInputEl ? suffixInputEl.value : storedExtras.suffixText,
      postBatchPromptEnabled: postEnabledEl ? postEnabledEl.checked : storedExtras.postBatchEnabled,
      postBatchPromptText: postInputEl ? postInputEl.value : storedExtras.postBatchText,
      postBatchChecked: this.postBatchChecked,
      createdAt: tasks[this.currentTaskId]?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };

    tasks[this.currentTaskId] = task;
    await ExcelBatchRunner.setStoredTasks(tasks);
    await ExcelBatchRunner.setStoredActiveTaskId(this.currentTaskId);

    if (options.syncCloud !== false) {
      sendRuntimeMessage({ type: 'CLOUD_TRIGGER_AUTO_SYNC' });
    }
  }

  /**
   * Populates the column selection dropdown options for a 2D table and selects the active mode
   */
  public populateColumnDropdown(colSelect: HTMLSelectElement | null, tableData: any[][], preferredMode?: string): void {
    if (!colSelect || !Array.isArray(tableData) || tableData.length === 0) return;

    const maxCols = this.getMaxCols(tableData);
    const firstRow = tableData[0] || [];

    clearElement(colSelect);

    const optCustom = document.createElement('option');
    optCustom.value = 'custom';
    optCustom.innerText = '🧩 Combine Any Columns (e.g. 1, 2, 3 or A, B with Delimiter)...';
    colSelect.appendChild(optCustom);

    const optSpace = document.createElement('option');
    optSpace.value = 'all_space';
    optSpace.innerText = '✨ Combine All Columns (Space Separated)';
    colSelect.appendChild(optSpace);

    const optNewline = document.createElement('option');
    optNewline.value = 'all_newline';
    optNewline.innerText = '✨ Combine All Columns (Newline Separated)';
    colSelect.appendChild(optNewline);

    for (let c = 0; c < maxCols; c++) {
      const colLetter = String.fromCharCode(65 + (c % 26));
      const colHeader = firstRow[c] !== undefined && firstRow[c] !== null ? String(firstRow[c]).trim() : '';
      const sampleVal =
        tableData[1]?.[c] !== undefined
          ? String(tableData[1][c]).trim()
          : tableData[0]?.[c]
            ? String(tableData[0][c]).trim()
            : '';

      const opt = document.createElement('option');
      opt.value = `col_${c}`;
      const headerDisplay = colHeader ? `"${colHeader.slice(0, 20)}"` : `Col ${c + 1}`;
      const sampleDisplay = sampleVal ? ` (e.g. "${sampleVal.slice(0, 20)}...")` : '';
      opt.innerText = `Column ${c + 1} (${colLetter}): ${headerDisplay}${sampleDisplay}`;
      colSelect.appendChild(opt);
    }

    if (preferredMode) {
      colSelect.value = preferredMode;
    }
  }

  /**
   * Loads a saved task and restores its entire state, table with Status column, and progress
   */
  public loadTask(task: ExcelBatchTask): void {
    if (!task) return;
    this.currentTaskId = task.id;
    this.currentFileName = task.fileName;
    this.currentSheetName = task.sheetName;
    this.currentFileKey = this.getStorageKey(task.fileName, task.sheetName);
    this.rawTable = task.rawTable;
    this.statusColIdx = task.statusColIdx;
    this.skipHeader = task.skipHeader;
    this.selectedMode = task.selectedMode || 'all_space';
    this.processedRows = new Set(task.processedRows || []);
    this.postBatchChecked = Boolean(task.postBatchChecked);

    if (typeof document !== 'undefined') {
      const taskSelect = document.getElementById('autobrow-task-select') as HTMLSelectElement | null;
      if (taskSelect) taskSelect.value = task.id;

      const btnDelete = document.getElementById('autobrow-btn-delete-task');
      if (btnDelete) btnDelete.style.display = 'inline-block';

      const skipHeaderCheckbox = document.getElementById('autobrow-skip-header') as HTMLInputElement | null;
      if (skipHeaderCheckbox) skipHeaderCheckbox.checked = this.skipHeader;

      const suffixEnabledEl = document.getElementById('autobrow-suffix-enabled') as HTMLInputElement | null;
      const suffixInputEl = document.getElementById('autobrow-suffix-input') as HTMLTextAreaElement | null;
      const postEnabledEl = document.getElementById('autobrow-post-batch-enabled') as HTMLInputElement | null;
      const postInputEl = document.getElementById('autobrow-post-batch-input') as HTMLTextAreaElement | null;
      if (suffixEnabledEl && typeof task.promptSuffixEnabled === 'boolean') {
        suffixEnabledEl.checked = task.promptSuffixEnabled;
      }
      if (suffixInputEl && typeof task.promptSuffixText === 'string') {
        suffixInputEl.value = task.promptSuffixText;
      }
      if (postEnabledEl && typeof task.postBatchPromptEnabled === 'boolean') {
        postEnabledEl.checked = task.postBatchPromptEnabled;
      }
      if (postInputEl && typeof task.postBatchPromptText === 'string') {
        postInputEl.value = task.postBatchPromptText;
      }
      const extrasBadge = document.getElementById('autobrow-extras-badge');
      if (extrasBadge) {
        const sOn = Boolean(suffixEnabledEl?.checked && (suffixInputEl?.value || '').trim());
        const pOn = Boolean(postEnabledEl?.checked && (postInputEl?.value || '').trim());
        extrasBadge.innerText =
          sOn && pOn ? 'Suffix + Post' : sOn ? 'Suffix ON' : pOn ? 'Post ON' : 'Off';
        extrasBadge.style.color = sOn || pOn ? 'var(--hud-accent)' : 'var(--hud-muted)';
      }

      const colSelect = document.getElementById('autobrow-col-select') as HTMLSelectElement | null;
      if (colSelect && Array.isArray(this.rawTable) && this.rawTable.length > 0) {
        this.populateColumnDropdown(colSelect, this.rawTable, this.selectedMode);
      }

      const customColsBox = document.getElementById('autobrow-custom-cols-box');
      if (customColsBox) {
        customColsBox.style.display = this.selectedMode === 'custom' ? 'flex' : 'none';
      }

      const customInput = document.getElementById('autobrow-custom-cols-input') as HTMLInputElement | null;
      if (customInput && task.customColsInput) customInput.value = task.customColsInput;

      const delimSelect = document.getElementById('autobrow-custom-delim-select') as HTMLSelectElement | null;
      if (delimSelect && task.customDelim) delimSelect.value = task.customDelim;

      // Extract rows according to saved mode
      this.rows = this.extractRows(
        this.rawTable,
        this.selectedMode,
        this.skipHeader,
        this.parseColumnIndices(task.customColsInput || '1, 2', this.rawTable[0]?.length || 1),
        task.customDelim || ' '
      );

      const rowBadge = document.getElementById('autobrow-row-badge');
      if (rowBadge) {
        rowBadge.innerText = `[${this.processedRows.size}/${this.rows.length}]`;
      }

      const previewBox = document.getElementById('autobrow-preview-box');
      const previewText = document.getElementById('autobrow-preview-text');
      if (previewText && this.rows.length > 0) {
        const previewSuffixEnabled =
          (document.getElementById('autobrow-suffix-enabled') as HTMLInputElement | null)?.checked ?? false;
        const previewSuffixText =
          (document.getElementById('autobrow-suffix-input') as HTMLTextAreaElement | null)?.value ?? '';
        const previewSample = this.composePromptWithSuffix(
          String(this.rows[0]),
          previewSuffixText,
          previewSuffixEnabled
        );
        previewText.innerText =
          previewSample.length > 75 ? `"${previewSample.slice(0, 75)}..."` : `"${previewSample}"`;
        if (previewBox) previewBox.style.display = 'block';
      }

      const statusBar = document.getElementById('autobrow-status-bar');
      if (statusBar) {
        renderSegments(statusBar, [
          'Loaded Task ',
          { bold: true, text: task.name },
          ` (${this.processedRows.size} of ${this.rows.length} rows processed). Ready to resume!`,
        ]);
      }

      const colContainer = document.getElementById('autobrow-col-container');
      if (colContainer) colContainer.style.display = 'flex';

      const btnStart = document.getElementById('autobrow-btn-start') as HTMLButtonElement | null;
      if (btnStart) {
        btnStart.disabled = false;
        btnStart.style.opacity = '1';
      }

      this.updateProgressUI();
      this.renderLiveTable();
    }
  }

  /**
   * Deletes a task from persistent storage
   */
  public async deleteTask(taskId: string): Promise<void> {
    if (!taskId) return;
    const tasks = await ExcelBatchRunner.getStoredTasks();
    delete tasks[taskId];
    await ExcelBatchRunner.setStoredTasks(tasks);
    const activeId = await ExcelBatchRunner.getStoredActiveTaskId();
    if (activeId === taskId) {
      const remainingIds = Object.keys(tasks);
      const nextActive = remainingIds.length > 0 ? remainingIds[0] : '';
      await ExcelBatchRunner.setStoredActiveTaskId(nextActive);
      if (nextActive && tasks[nextActive]) {
        this.loadTask(tasks[nextActive]);
      } else {
        this.resetToNewTask();
      }
    }
  }

  /**
   * Resets active HUD view to "+ Upload New File / Start New Task"
   */
  public resetToNewTask(): void {
    this.currentTaskId = '';
    this.currentFileName = '';
    this.currentSheetName = '';
    this.currentFileKey = '';
    this.rawTable = [];
    this.rows = [];
    this.statusColIdx = -1;
    this.processedRows.clear();
    this.postBatchChecked = false;
    this.workbook = null;

    if (typeof document !== 'undefined') {
      const taskSelect = document.getElementById('autobrow-task-select') as HTMLSelectElement | null;
      if (taskSelect) taskSelect.value = 'new';
      const btnDelete = document.getElementById('autobrow-btn-delete-task');
      if (btnDelete) btnDelete.style.display = 'none';

      const fileInput = document.getElementById('autobrow-file-input') as HTMLInputElement | null;
      if (fileInput) fileInput.value = '';

      const colContainer = document.getElementById('autobrow-col-container');
      if (colContainer) colContainer.style.display = 'none';

      const sheetContainer = document.getElementById('autobrow-sheet-container');
      if (sheetContainer) sheetContainer.style.display = 'none';

      const resumeBanner = document.getElementById('autobrow-resume-banner');
      if (resumeBanner) resumeBanner.style.display = 'none';

      const statusBar = document.getElementById('autobrow-status-bar');
      if (statusBar) renderSegments(statusBar, ['Upload your Excel file to begin (up to 500 rows supported).']);

      const rowBadge = document.getElementById('autobrow-row-badge');
      if (rowBadge) rowBadge.innerText = '0 rows';

      const btnStart = document.getElementById('autobrow-btn-start') as HTMLButtonElement | null;
      if (btnStart) {
        btnStart.disabled = true;
        btnStart.style.opacity = '0.5';
        btnStart.innerText = '▶ Start Loop';
      }
    }
  }

  /**
   * Updates task dropdown options (reusing preloaded tasks when available to avoid redundant storage reads)
   */
  public async updateTaskDropdown(preloadedTasks?: Record<string, ExcelBatchTask>): Promise<void> {
    if (typeof document === 'undefined') return;
    const taskSelect = document.getElementById('autobrow-task-select') as HTMLSelectElement | null;
    if (!taskSelect) return;

    const tasks = preloadedTasks || (await ExcelBatchRunner.getStoredTasks());
    const taskList = Object.values(tasks).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    clearElement(taskSelect);
    const defaultOpt = document.createElement('option');
    defaultOpt.value = 'new';
    defaultOpt.textContent = '+ Upload New File / Start New Task';
    if (typeof taskSelect.appendChild === 'function') {
      taskSelect.appendChild(defaultOpt);
    }
    const container: any = typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : taskSelect;
    taskList.forEach((task) => {
      const opt = document.createElement('option');
      opt.value = task.id;
      const statusIcon = task.completed ? '✓' : '📌';
      const pct = task.totalRows > 0 ? Math.round((task.processedRows.length / task.totalRows) * 100) : 0;
      opt.innerText = `${statusIcon} ${task.name} (${task.processedRows.length}/${task.totalRows} - ${pct}%)`;
      if (task.id === this.currentTaskId) {
        opt.selected = true;
      }
      container.appendChild(opt);
    });
    if (container !== taskSelect) {
      taskSelect.appendChild(container);
    }

    const btnDelete = document.getElementById('autobrow-btn-delete-task');
    if (btnDelete) {
      btnDelete.style.display = this.currentTaskId ? 'inline-block' : 'none';
    }
  }

  /**
   * Initializes task sessions from storage on mount with a single storage read
   */
  public async initTasksUI(hud: HTMLElement): Promise<void> {
    const [activeId, tasks] = await Promise.all([
      ExcelBatchRunner.getStoredActiveTaskId(),
      ExcelBatchRunner.getStoredTasks(),
    ]);

    if (activeId && tasks[activeId]) {
      this.loadTask(tasks[activeId]);
    } else {
      const taskList = Object.values(tasks).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (taskList.length > 0) {
        this.loadTask(taskList[0]);
      }
    }

    await this.updateTaskDropdown(tasks);
  }

  public getCurrentTaskId(): string {
    return this.currentTaskId;
  }

  /**
   * Retrieves array of sheet names present in an Excel workbook
   */
  public getSheetNames(workbook: XLSXTypes.WorkBook): string[] {
    if (!workbook || !Array.isArray(workbook.SheetNames)) return [];
    return workbook.SheetNames;
  }

  /**
   * Extracts 2D cell grid from a specific sheet in a workbook
   */
  public getTableFromSheet(workbook: XLSXTypes.WorkBook, sheetName: string): any[][] {
    if (!workbook || !sheetName) return [];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return [];
    try {
      return XLSX.utils.sheet_to_json(sheet, { header: 1 });
    } catch {
      return [];
    }
  }

  public getWorkbook(): XLSXTypes.WorkBook | null {
    return this.workbook;
  }

  public getCurrentSheetName(): string {
    return this.currentSheetName;
  }

  /**
   * Resolves the actual editable DOM element inside ChatGPT's composer hierarchy
   */
  public resolveEditableElement(rootEl: HTMLElement): HTMLElement {
    if (!rootEl) return rootEl;
    if (rootEl.getAttribute?.('contenteditable') === 'true' || rootEl.isContentEditable || rootEl.tagName === 'TEXTAREA' || rootEl.tagName === 'INPUT') {
      return rootEl;
    }
    const innerEditable = rootEl.querySelector?.<HTMLElement>('[contenteditable="true"], .ProseMirror, textarea, input');
    return innerEditable || rootEl;
  }

  /**
   * Checks whether an element is visible and outside Autobrow's own HUD
   */
  private isVisibleNonHud(el: HTMLElement | null): el is HTMLElement {
    if (!el) return false;
    try {
      if (typeof el.closest === 'function' && el.closest('#autobrow-excel-hud')) {
        return false;
      }
      if (el.hasAttribute?.('hidden') || el.style?.display === 'none' || el.style?.visibility === 'hidden') {
        return false;
      }
      if (typeof el.getBoundingClientRect === 'function') {
        const rect = el.getBoundingClientRect();
        if (rect && rect.width === 0 && rect.height === 0) {
          return false;
        }
      }
    } catch {}
    return true;
  }

  /**
   * Intelligently discovers ChatGPT's active composer across various versions and custom selectors
   */
  public findComposerElement(customSelector?: string): HTMLElement | null {
    const trimmedCustom = customSelector?.trim();
    const candidates = [
      trimmedCustom && trimmedCustom !== ExcelBatchRunner.DEFAULT_INPUT_SELECTOR ? trimmedCustom : null,
      '#prompt-textarea[contenteditable="true"]',
      '.ProseMirror[contenteditable="true"]',
      '#prompt-textarea',
      '#pending-conversation-input [contenteditable="true"]',
      '#pending-conversation-input textarea',
      'div[role="textbox"][contenteditable="true"]',
      'main form [contenteditable="true"]',
      'main form textarea',
      'form [contenteditable="true"]',
      'form textarea',
      'textarea[placeholder*="Ask"]',
      'textarea[placeholder*="Message"]',
      'textarea#prompt-textarea',
      '.ProseMirror',
      '[contenteditable="true"]',
    ].filter(Boolean) as string[];

    for (const sel of candidates) {
      try {
        const matches = typeof document.querySelectorAll === 'function'
          ? Array.from(document.querySelectorAll<HTMLElement>(sel))
          : [];
        if (matches.length > 0) {
          for (const el of matches) {
            const resolved = this.resolveEditableElement(el);
            if (this.isVisibleNonHud(resolved)) {
              return resolved;
            }
          }
        } else {
          const el = document.querySelector<HTMLElement>(sel);
          if (el) {
            const resolved = this.resolveEditableElement(el);
            if (this.isVisibleNonHud(resolved)) {
              return resolved;
            }
          }
        }
      } catch {}
    }
    return null;
  }

  /**
   * Scrolls into view, dispatches mouse/pointer events, and sets browser focus
   */
  public activateAndFocus(element: HTMLElement): void {
    if (!element) return;
    const target = this.resolveEditableElement(element);

    // 1. Scroll composer into view
    try {
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'auto', block: 'center' });
      }
    } catch {}

    // 2. Dispatch pointer & mouse events to wake up ProseMirror / React focus handlers (no click)
    const pointerEvents = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'];
    for (const evName of pointerEvents) {
      try {
        let ev: any;
        if (typeof MouseEvent !== 'undefined') {
          ev = new MouseEvent(evName, { bubbles: true, cancelable: true, view: typeof window !== 'undefined' ? window : undefined });
        } else if (typeof Event !== 'undefined') {
          ev = new Event(evName, { bubbles: true, cancelable: true });
        }
        if (ev) target.dispatchEvent(ev);
      } catch {}
    }

    // 3. Dispatch focus events and set browser focus
    try {
      if (typeof FocusEvent !== 'undefined') {
        target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      } else if (typeof Event !== 'undefined') {
        target.dispatchEvent(new Event('focusin', { bubbles: true }));
      }
      if (typeof target.focus === 'function') {
        target.focus({ preventScroll: false });
      }
      if (typeof FocusEvent !== 'undefined') {
        target.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
      } else if (typeof Event !== 'undefined') {
        target.dispatchEvent(new Event('focus', { bubbles: false }));
      }
    } catch {}

    // 4. For contenteditable, position caret inside
    const isContentEditable =
      target.isContentEditable ||
      target.getAttribute?.('contenteditable') === 'true' ||
      target.classList?.contains?.('ProseMirror');

    if (isContentEditable && typeof window !== 'undefined' && typeof document !== 'undefined') {
      try {
        const selection = window.getSelection();
        if (selection && typeof document.createRange === 'function') {
          const range = document.createRange();
          range.selectNodeContents(target);
          range.collapse(false);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      } catch {}
    }
  }

  /**
   * Sets text into modern web inputs (supporting ProseMirror, React, Vue, Slate, and native textareas)
   */
  public simulateInput(element: HTMLElement, text: string): void {
    const target = this.resolveEditableElement(element);
    this.activateAndFocus(target);

    const isContentEditable =
      target.isContentEditable ||
      target.classList?.contains?.('ProseMirror') ||
      target.getAttribute?.('contenteditable') === 'true';

    if (isContentEditable) {
      // 1. Focus and select all existing text
      try {
        const selection = window.getSelection();
        if (selection && typeof document.createRange === 'function') {
          const range = document.createRange();
          range.selectNodeContents(target);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      } catch {}

      const prefixCheck = text.trim().slice(0, 5);
      const hasInsertedText = () => {
        const current = (target.innerText || target.textContent || '').trim();
        return prefixCheck.length === 0 ? current.length === 0 : current.includes(prefixCheck);
      };

      // 2. Use document.execCommand('insertText') which updates ProseMirror / React internal state
      let success = false;
      try {
        success = document.execCommand('insertText', false, text);
      } catch {}

      // 3. Fallback: synthetic paste event with DataTransfer (ProseMirror handles paste natively)
      if (!success || !hasInsertedText()) {
        try {
          if (typeof DataTransfer !== 'undefined' && typeof ClipboardEvent !== 'undefined') {
            const dt = new DataTransfer();
            dt.setData('text/plain', text);
            target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
          }
        } catch {}
      }

      // 4. Final fallback: direct paragraph structure + rich input events (zero innerHTML)
      if (!success || !hasInsertedText()) {
        clearElement(target);
        if (typeof target.appendChild === 'function' && typeof document.createElement === 'function') {
          const p = document.createElement('p');
          p.textContent = text;
          target.appendChild(p);
        } else {
          target.textContent = text;
        }
      }

      // Dispatch rich input events for ProseMirror & React state update
      try {
        if (typeof InputEvent !== 'undefined') {
          target.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
          target.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        } else {
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }
      } catch {
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
      target.dispatchEvent(new Event('change', { bubbles: true }));
    } else if ((typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement) || target.tagName?.toLowerCase() === 'textarea') {
      const proto = typeof window !== 'undefined' ? window.HTMLTextAreaElement?.prototype : Object.getPrototypeOf(target);
      const nativeSet = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
      if (nativeSet) {
        nativeSet.call(target, text);
      } else {
        (target as HTMLTextAreaElement).value = text;
      }
      target.setAttribute?.('data-has-text', 'true');
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const inputEl = target as HTMLInputElement;
      const proto = Object.getPrototypeOf(inputEl);
      const nativeSet = Object.getOwnPropertyDescriptor(proto, 'value')?.set || Object.getOwnPropertyDescriptor(inputEl, 'value')?.set;
      if (nativeSet) {
        nativeSet.call(inputEl, text);
      } else {
        inputEl.value = text;
      }
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}
