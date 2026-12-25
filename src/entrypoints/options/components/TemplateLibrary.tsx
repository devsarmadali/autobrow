import React from 'react';
import {
  Sparkles,
  MousePointer,
  Download,
  Database,
  ListFilter,
  Play,
  Repeat,
  CheckCircle,
  FileSpreadsheet,
  RefreshCw,
  ZoomIn,
  ArrowUpDown,
  Eye,
} from 'lucide-react';

interface TemplateLibraryProps {
  onSelectTemplate: (templateCode: string) => void;
}

export const TEMPLATES = [
  {
    id: 'excel-batch-image-downloader',
    title: 'Excel / CSV Batch Generator & Image Downloader',
    category: 'Excel & Batch Automation',
    icon: FileSpreadsheet,
    description: 'Loads up to 500 rows from an Excel (.xlsx / .csv) file, loops through rows, pastes text into inputs, triggers generation, waits for completion, auto-downloads generated images, and repeats.',
    code: `// ==UserScript==
// @name         Excel Batch Input & Image Auto-Downloader
// @namespace    autobrow
// @version      1.3.0
// @description  Loads an Excel (.xlsx / .csv) file, loops through up to 500 rows, pastes into input, triggers generation, waits, downloads image, and proceeds to next row.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_download
// @grant        GM_notification
// @grant        GM_log
// @tag          excel
// @tag          batch
// @tag          downloader
// ==/UserScript==

(function() {
  'use strict';

  // Automation state
  let rows = [];
  let currentIndex = 0;
  let isRunning = false;
  let isPaused = false;
  let shouldStop = false;

  // 1. Create floating on-screen controller HUD
  const hud = document.createElement('div');
  hud.id = 'autobrow-excel-hud';
  hud.innerHTML = \`
    <div style="
      position: fixed;
      bottom: 24px;
      right: 24px;
      width: 360px;
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 14px;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 13px;
      z-index: 9999999;
      overflow: hidden;
    ">
      <div id="autobrow-excel-hud-header" style="background: linear-gradient(135deg, #4f46e5 0%, #3730a3 100%); padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; color: #ffffff; cursor: grab; user-select: none;" title="Drag to move">
        <strong style="color: #ffffff; display: flex; align-items: center; gap: 6px; font-size: 13px;">
          ⋮⋮ 📊 Excel Batch Automator
        </strong>
      </div>
      <div style="padding: 14px; display: flex; flex-direction: column; gap: 10px;">
        <div>
          <label style="font-size: 11.5px; font-weight: 600; color: #e2e8f0; display: block; margin-bottom: 4px;">1. Select Excel or CSV File</label>
          <input type="file" id="autobrow-file-input" accept=".xlsx, .xls, .csv" style="width: 100%; font-size: 12px; color: #f1f5f9; background: #1e293b; padding: 6px; border-radius: 6px; border: 1px solid #475569;" />
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
          <div>
            <label style="font-size: 11px; font-weight: 600; color: #cbd5e1;">Wait per image (s)</label>
            <input type="number" id="autobrow-wait-seconds" value="60" min="1" max="300" style="width: 100%; background: #1e293b; color: #ffffff; border: 1px solid #475569; padding: 5px; border-radius: 6px; font-size: 12px;" />
          </div>
          <div>
            <label style="font-size: 11px; font-weight: 600; color: #cbd5e1;">Send Delay (s)</label>
            <input type="number" id="autobrow-send-delay" value="3" min="1" max="30" style="width: 100%; background: #1e293b; color: #ffffff; border: 1px solid #475569; padding: 5px; border-radius: 6px; font-size: 12px;" />
          </div>
        </div>

        <div style="display: flex; align-items: center; justify-content: space-between;">
          <label style="font-size: 11.5px; color: #cbd5e1; display: flex; align-items: center; gap: 6px; cursor: pointer; user-select: none;">
            <input type="checkbox" id="autobrow-wait-for-stop" checked style="cursor: pointer;" />
            Wait for Stop button to finish
          </label>
          <label style="font-size: 11.5px; color: #cbd5e1; display: flex; align-items: center; gap: 6px; cursor: pointer; user-select: none;">
            <input type="checkbox" id="autobrow-download-toggle" style="cursor: pointer;" />
            Auto-download
          </label>
        </div>

        <div id="autobrow-status-bar" style="background: #1e293b; border: 1px solid #334155; padding: 8px 10px; border-radius: 6px; font-size: 12px; color: #f8fafc;">
          Ready. Please load your Excel file.
        </div>

        <div style="display: flex; gap: 8px;">
          <button id="autobrow-btn-start" disabled style="flex: 2; padding: 9px; background: #4f46e5; color: #ffffff !important; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; opacity: 0.5;">▶ Start Loop</button>
          <button id="autobrow-btn-pause" disabled style="flex: 1; padding: 9px; background: #d97706; color: #ffffff !important; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; opacity: 0.5;">⏸ Pause</button>
          <button id="autobrow-btn-stop" disabled style="flex: 1; padding: 9px; background: #dc2626; color: #ffffff !important; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; opacity: 0.5;">⏹ Stop</button>
        </div>
      </div>
    </div>
  \`;

  document.body.appendChild(hud);
  // Make the HUD draggable
  const hudCard = hud.firstElementChild;
  const hudHeader = hud.querySelector('#autobrow-excel-hud-header');
  if (hudCard && hudHeader) {
    hudHeader.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = hudCard.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY, il = r.left, it = r.top;
      hudHeader.style.cursor = 'grabbing';
      const onMove = (me) => {
        hudCard.style.left = Math.max(8, Math.min(window.innerWidth - r.width - 8, il + me.clientX - sx)) + 'px';
        hudCard.style.top = Math.max(8, Math.min(window.innerHeight - r.height - 8, it + me.clientY - sy)) + 'px';
        hudCard.style.right = 'auto';
        hudCard.style.bottom = 'auto';
      };
      const onUp = () => {
        hudHeader.style.cursor = 'grab';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  // Helper for setting inputs in modern web apps (React, ProseMirror, Slate, Angular, Vue compatible)
  function simulateInput(element, text) {
    element.focus();
    if (element.isContentEditable || element.classList?.contains('ProseMirror') || element.getAttribute('contenteditable') === 'true') {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(element);
      selection?.removeAllRanges();
      selection?.addRange(range);
      const ok = document.execCommand('insertText', false, text);
      if (!ok || !element.innerText.includes(text.slice(0, 5))) {
        element.innerHTML = '<p>' + text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>';
        element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      }
    } else {
      const proto = Object.getPrototypeOf(element);
      const nativeSet = Object.getOwnPropertyDescriptor(proto, 'value')?.set || Object.getOwnPropertyDescriptor(element, 'value')?.set;
      if (nativeSet) {
        nativeSet.call(element, text);
      } else {
        element.value = text;
      }
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  // File Upload Parser
  const fileInput = document.getElementById('autobrow-file-input');
  const statusBar = document.getElementById('autobrow-status-bar');
  const btnStart = document.getElementById('autobrow-btn-start');
  const btnPause = document.getElementById('autobrow-btn-pause');
  const btnStop = document.getElementById('autobrow-btn-stop');

  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    statusBar.innerText = \`Reading "\${file.name}"...\`;
    try {
      const buffer = await file.arrayBuffer();
      let data = [];
      if (typeof XLSX !== 'undefined') {
        const workbook = XLSX.read(buffer, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        data = XLSX.utils.sheet_to_json(sheet, { header: 1 });
      } else {
        const text = new TextDecoder().decode(buffer);
        data = text.split(/\\r?\\n/).filter(line => line.trim()).map(line => line.split(','));
      }

      // Extract rows (combines all non-empty cell columns into a single complete prompt)
      rows = data.map((r) => {
        if (Array.isArray(r)) {
          return r
            .filter((c) => c !== null && c !== undefined && String(c).trim().length > 0)
            .map((c) => String(c).trim())
            .join(' ');
        }
        return String(Object.values(r)[0] || '').trim();
      }).filter((v) => v.length > 0);

      statusBar.innerHTML = \`Loaded <b>\${rows.length}</b> rows from Excel.<br/>Ready to automate!\`;
      btnStart.disabled = false;
      btnStart.style.opacity = '1';
    } catch (err) {
      statusBar.innerHTML = \`<span style="color:#ef4444;">Error reading file: \${err.message}</span>\`;
    }
  });

  // Start Automation Loop
  btnStart.addEventListener('click', async () => {
    if (isRunning && isPaused) {
      isPaused = false;
      btnPause.innerText = '⏸ Pause';
      statusBar.innerText = \`Resuming from row \${currentIndex + 1} of \${rows.length}...\`;
      return;
    }

    isRunning = true;
    isPaused = false;
    shouldStop = false;
    currentIndex = 0;

    btnStart.disabled = true;
    btnStart.style.opacity = '0.5';
    btnPause.disabled = false;
    btnPause.style.opacity = '1';
    btnStop.disabled = false;
    btnStop.style.opacity = '1';

    const inputSelector = document.getElementById('autobrow-input-selector')?.value || '#pending-conversation-input, #prompt-textarea, [contenteditable="true"], .ProseMirror';
    const submitSelector = document.getElementById('autobrow-submit-selector')?.value || 'button[data-testid="send-button"], button[aria-label="Send prompt"], button[aria-label="Send"]';
    const waitSeconds = Math.max(1, parseInt(document.getElementById('autobrow-wait-seconds')?.value, 10) || 10);
    const sendDelay = Math.max(1, parseInt(document.getElementById('autobrow-send-delay')?.value, 10) || 3);
    const autoDownload = document.getElementById('autobrow-download-toggle')?.checked || false;
    const waitForStop = document.getElementById('autobrow-wait-for-stop')?.checked ?? true;

    for (let i = 0; i < rows.length; i++) {
      if (shouldStop) break;

      while (isPaused) {
        await new Promise((r) => setTimeout(r, 500));
        if (shouldStop) break;
      }
      if (shouldStop) break;

      currentIndex = i;
      const content = String(rows[i]).trim();
      const rowNum = i + 1;
      statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Pasting: <i>"\${content.slice(0, 30)}..."</i>\`;

      // 1. Locate and fill input field
      const inputEl = document.querySelector(inputSelector);
      if (inputEl) {
        simulateInput(inputEl, content);
      } else {
        statusBar.innerHTML = \`<span style="color:#f59e0b;">Warning: Input not found at [\${inputSelector}]</span>\`;
      }

      // Wait 3 seconds after pasting for React state and input to settle
      for (let s = sendDelay; s > 0; s--) {
        if (shouldStop) break;
        statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Pasted. Pressing Enter in \${s}s...\`;
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (shouldStop) break;

      // 2. Dispatch Enter keystroke (Pure keyboard, zero mouse clicking)
      if (inputEl) {
        inputEl.focus();
        inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        inputEl.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      }
      const sendBtn = document.querySelector('button[data-testid="send-button"], button[aria-label="Send prompt"], button[aria-label="Send"]') as HTMLElement;
      if (sendBtn && !sendBtn.hasAttribute('disabled')) {
        try { sendBtn.click(); } catch {}
      }

      // 3. Dynamic 10-second inspection & retry loop (checks every 10s, never waits rigid 60s)
      let totalWaited = 0;
      await new Promise((r) => setTimeout(r, 2000));
      totalWaited += 2;

      while (totalWaited < 120) {
        if (shouldStop) break;
        const isStopActive = () => !!document.querySelector('button[data-testid="stop-button"], button[aria-label="Stop generating"], button[data-testid="fruitjuice-stop-button"], .result-streaming');
        const generating = isStopActive();
        const unsubmitted = inputEl && (inputEl.innerText || (inputEl as HTMLTextAreaElement).value || '').trim().length > 3;

        if (!generating && !unsubmitted && totalWaited >= 4) {
          statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Generation complete (\${totalWaited}s)! Proceeding...\`;
          break;
        }

        if (unsubmitted && totalWaited > 0 && totalWaited % 10 === 0) {
          statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Retrying send...\`;
          if (sendBtn) { try { sendBtn.click(); } catch {} }
        }

        const remaining = 10 - (totalWaited % 10);
        statusBar.innerHTML = generating
          ? \`[\${rowNum}/\${rows.length}] Generating (Stop button active)... Checking in \${remaining}s (\${totalWaited}s elapsed)\`
          : \`[\${rowNum}/\${rows.length}] Waiting for response... Checking in \${remaining}s (\${totalWaited}s elapsed)\`;

        await new Promise((r) => setTimeout(r, 1000));
        totalWaited++;
      }
      if (shouldStop) break;

      // 4. Download generated image ONLY if auto-download is checked
      if (autoDownload) {
        const imageSelector = "img[alt*='Generated'], img[alt*='KnowSights'], div[data-message-author-role='assistant'] img, main img";
        const targetEl = document.querySelector(imageSelector);
        if (targetEl && targetEl.tagName && targetEl.tagName.toLowerCase() === 'img' && targetEl.src) {
          const filename = \`image_\${String(rowNum).padStart(3, '0')}.png\`;
          if (typeof GM_download !== 'undefined') {
            GM_download(targetEl.src, filename);
          } else {
            const a = document.createElement('a');
            a.href = targetEl.src;
            a.download = filename;
            a.click();
          }
          statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Downloaded <b>\${filename}</b>\`;
        }
      } else {
        statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Prompt submitted! Moving to next row...\`;
      }

      // Brief breather before next row
      await new Promise((r) => setTimeout(r, 1000));
    }

    isRunning = false;
    btnStart.disabled = false;
    btnStart.style.opacity = '1';
    btnPause.disabled = true;
    btnPause.style.opacity = '0.5';
    btnStop.disabled = true;
    btnStop.style.opacity = '0.5';

    if (shouldStop) {
      statusBar.innerHTML = \`Stopped at row \${currentIndex + 1}.\`;
    } else {
      statusBar.innerHTML = \`🎉 <b>Complete!</b> Processed all \${rows.length} rows!\`;
      if (typeof GM_notification !== 'undefined') {
        GM_notification(\`Processed all \${rows.length} rows and downloaded images!\`, 'Autobrow Finished');
      }
    }
  });

  // Pause
  btnPause.addEventListener('click', () => {
    isPaused = !isPaused;
    btnPause.innerText = isPaused ? '▶ Resume' : '⏸ Pause';
    statusBar.innerText = isPaused ? 'Paused. Click Resume when ready.' : 'Resuming...';
  });

  // Stop
  btnStop.addEventListener('click', () => {
    shouldStop = true;
    isPaused = false;
    statusBar.innerText = 'Stopping...';
  });
})();`,
  },
  {
    id: 'cv-smart-filler',
    title: 'Smart CV Form Auto-Filler',
    category: 'Forms & CV',
    icon: Sparkles,
    description: 'Automatically detects first name, last name, email, phone, LinkedIn, and custom questions on web forms and auto-populates them from your Autobrow CV profile.',
    code: `// ==UserScript==
// @name         Smart CV Form Auto-Filler
// @namespace    autobrow
// @version      1.0.0
// @description  Autofills job application and web forms with your Autobrow CV profile.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_notification
// @grant        GM_log
// @tag          cv
// @tag          autofill
// ==/UserScript==

(async function() {
  'use strict';
  GM_log('[Autobrow] Running smart CV autofill...');

  // Automatically detects input fields and fills from your Autobrow CV profile
  const result = await autobrow.smartFillCV();

  if (result.filledCount > 0) {
    GM_log(\`Autofilled \${result.filledCount} fields successfully!\`);
    autobrow.toast(\`Filled \${result.filledCount} input fields from your CV profile! ✨\`);
  } else {
    GM_log('[Autobrow] No matching empty fields detected on this page.');
  }
})();`,
  },
  {
    id: 'batch-queue-runner',
    title: 'Heavy Batch Task Queue & Runner',
    category: 'Batch Automation',
    icon: Repeat,
    description: 'Processes a large list of URLs or tasks with concurrency limits, automatic retry backoffs, and pace delays to prevent bot blocks.',
    code: `// ==UserScript==
// @name         Heavy Batch Task Queue Runner
// @namespace    autobrow
// @version      1.0.0
// @description  Executes batch items with concurrency control, pacing, and retries.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_log
// @tag          batch
// @tag          queue
// ==/UserScript==

(async function() {
  'use strict';
  GM_log('[Autobrow] Initializing Batch Task Queue...');

  // 1. Define items to process (e.g. extracted IDs, elements, or URLs)
  const items = [
    { id: 1, action: 'Process Lead A' },
    { id: 2, action: 'Process Lead B' },
    { id: 3, action: 'Process Lead C' },
  ];

  // 2. Run queue with 1 task at a time, 1s polite delay, and 2 retries
  const results = await autobrow.queue(items, async (item, index) => {
    GM_log(\`Processing item \${index + 1}/\${items.length}: \${item.action}\`);
    await autobrow.sleep(800);
    return { status: 'completed', itemId: item.id };
  }, {
    concurrency: 1,
    delayMs: 1000,
    retries: 2,
    onProgress: (p) => {
      autobrow.toast(\`Progress: \${p.percent}% (\${p.completed}/\${p.total})\`, 1500);
    }
  });

  GM_log('Batch queue finished successfully!', results);
  autobrow.toast('All batch tasks completed! 🎉');
})();`,
  },
  {
    id: 'multi-page-paginator',
    title: 'Multi-Page Auto-Paginator',
    category: 'DOM Navigation',
    icon: ListFilter,
    description: 'Executes actions on a listing page, clicks the "Next Page" button automatically, and repeats across up to N pages.',
    code: `// ==UserScript==
// @name         Multi-Page Auto-Paginator
// @namespace    autobrow
// @version      1.0.0
// @description  Automatically clicks next page and repeats workflow across multiple pages.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_log
// @tag          pagination
// ==/UserScript==

(async function() {
  'use strict';

  await autobrow.paginate({
    nextSelector: 'a.next, button.pagination-next, [aria-label="Next"]',
    maxPages: 5,
    delayBetweenPagesMs: 2500,
    pageAction: async (pageNumber) => {
      GM_log(\`Processing page #\${pageNumber}...\`);
      
      // Perform your custom page actions here
      const items = document.querySelectorAll('.result-card, tr.data-row');
      GM_log(\`Found \${items.length} items on page \${pageNumber}\`);
      
      await autobrow.sleep(1000);
    }
  });

  autobrow.toast('Pagination automation finished! 📄');
})();`,
  },
  {
    id: 'table-scraper-export',
    title: 'Web Table Scraper & CSV Exporter',
    category: 'Data Extraction',
    icon: Database,
    description: 'Scrapes HTML tables or repetitive product/job cards and downloads them directly as a formatted CSV file.',
    code: `// ==UserScript==
// @name         Web Table Scraper & CSV Exporter
// @namespace    autobrow
// @version      1.0.0
// @description  Scrapes list/table items into CSV and downloads.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_download
// @grant        GM_log
// @tag          scraper
// @tag          export
// ==/UserScript==

(async function() {
  'use strict';

  // 1. Collect table rows or cards
  const rows = Array.from(document.querySelectorAll('table tbody tr, .item-card'));
  const extracted = rows.map((row, index) => {
    const title = row.querySelector('.title, td:nth-child(1), h3')?.textContent?.trim() || '';
    const price = row.querySelector('.price, td:nth-child(2), .badge')?.textContent?.trim() || '';
    const link = (row.querySelector('a') as HTMLAnchorElement)?.href || '';
    return { id: index + 1, title, price, link };
  }).filter(item => item.title);

  GM_log(\`Extracted \${extracted.length} records.\`);

  // 2. Export cleanly to CSV and download
  if (extracted.length > 0) {
    autobrow.exportCSV(extracted, \`scraped-data-\${Date.now()}.csv\`);
    autobrow.toast(\`Exported \${extracted.length} records to CSV! 📊\`);
  }
})();`,
  },
  {
    id: 'element-clicker',
    title: 'Dynamic Element Clicker & Waiting',
    category: 'DOM Automation',
    icon: MousePointer,
    description: 'Waits for dynamic SPA buttons (e.g. "Apply Now", "Next", "Submit") and simulates human-like mouse clicks with proper event dispatching.',
    code: `// ==UserScript==
// @name         Dynamic Element Clicker
// @namespace    autobrow
// @version      1.0.0
// @description  Waits for buttons and clicks them automatically.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_log
// @tag          clicks
// @tag          automation
// ==/UserScript==

(async function() {
  'use strict';

  // 1. Wait up to 8 seconds for button to appear in the DOM
  const submitBtn = await autobrow.waitFor('button[type="submit"], .apply-btn', 8000);
  
  if (submitBtn) {
    GM_log('[Autobrow] Target button found. Waiting 500ms before click...');
    await autobrow.sleep(500);

    // 2. Perform smooth scroll and realistic mouse click
    await autobrow.click(submitBtn);
    autobrow.toast('Button clicked successfully! 🖱️');
  } else {
    GM_log('[Autobrow] Button not found within timeout.');
  }
})();`,
  },
  {
    id: 'file-downloader',
    title: 'Background File & Asset Downloader',
    category: 'Downloads',
    icon: Download,
    description: 'Triggers background downloads for PDFs, resumes, and images directly without popups or CORS limits.',
    code: `// ==UserScript==
// @name         Background File Downloader
// @namespace    autobrow
// @version      1.0.0
// @description  Downloads target files or scraped media.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_download
// @grant        GM_log
// @tag          download
// ==/UserScript==

(async function() {
  'use strict';

  // Example: Find all PDF links on the page and download them
  const pdfLinks = Array.from(document.querySelectorAll('a[href$=".pdf"]'));
  GM_log(\`Found \${pdfLinks.length} PDF files on this page.\`);

  for (const link of pdfLinks) {
    const url = (link as HTMLAnchorElement).href;
    const filename = url.substring(url.lastIndexOf('/') + 1);

    GM_log(\`Downloading \${filename}...\`);
    await autobrow.download(url, filename);
    await autobrow.sleep(1000); // Polite 1s pause between downloads
  }
})();`,
  },
  {
    id: 'infinite-scroll-scraper',
    title: 'Infinite Feed Scraper & Dataset Storage',
    category: 'Heavy Scraping',
    icon: Database,
    description: 'Continuously scrolls infinite feeds (LinkedIn, job boards, e-commerce), scrapes repeating cards, and saves structured records into Autobrow Datasets.',
    code: `// ==UserScript==
// @name         Infinite Feed Scraper & Dataset Storage
// @namespace    autobrow
// @version      1.0.0
// @description  Emulates smooth human-like scrolling and saves scraped data to Datasets.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_log
// @tag          scraping
// @tag          infinite-scroll
// ==/UserScript==

(async function() {
  'use strict';
  GM_log('[Autobrow] Starting infinite feed scraper...');
  autobrow.toast('Starting infinite feed collection...');

  // 1. Scroll page 5 times with natural human jitter
  await autobrow.infiniteScroll({
    maxScrolls: 5,
    scrollDelayMs: 1200,
    jitterMs: 300,
    smooth: true,
    onProgress: (p) => {
      GM_log(\`Scroll cycle \${p.scrollCount} completed\`);
    },
  });

  // 2. Scrape cards (adjust selectors to match target website)
  const items = autobrow.scrapeCards({
    cardSelector: '.item-card, article, [data-testid="job-card"]',
    fields: [
      { key: 'title', selector: 'h2, h3, .title' },
      { key: 'link', selector: 'a', attribute: 'href' },
      { key: 'subtitle', selector: '.company, .author, .subtitle' },
      { key: 'details', selector: '.description, p' }
    ]
  });

  GM_log(\`Extracted \${items.length} records\`);

  // 3. Persist into Autobrow Scraped Datasets
  if (items.length > 0) {
    await autobrow.saveDataset('Feed Scraped Records', items);
    autobrow.toast(\`Saved \${items.length} items to Scraped Datasets! 📊\`);
  }
})();`,
  },
  {
    id: 'hard-refresh-floating-icon',
    title: 'Hard Refresh Mini-Icon (All URLs)',
    category: 'Page Utilities',
    icon: RefreshCw,
    description: 'Tiny 26px floating button on every webpage for 1-click cache-bypassing Hard Refresh (Shift+Click clears site CacheStorage too).',
    code: `// ==UserScript==
// @name         Hard Refresh Mini-Icon (All URLs)
// @namespace    autobrow
// @version      1.5.0
// @description  Adds a tiny floating Hard Refresh icon across all websites (Shift+Click clears CacheStorage + reloads).
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_log
// @tag          refresh
// @tag          utility
// ==/UserScript==

(function() {
  'use strict';
  if (document.getElementById('autobrow-mini-refresh-host')) return;

  const host = document.createElement('div');
  host.id = 'autobrow-mini-refresh-host';
  host.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:2147483645;';
  const shadow = host.attachShadow({ mode: 'open' });

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.title = 'Hard Refresh (Shift+Click clears caches)';
  btn.textContent = '⟳';
  btn.style.cssText = [
    'width:28px;height:28px;border-radius:9999px;border:1px solid rgba(148,163,184,0.35);',
    'background:rgba(15,23,42,0.85);color:#f8fafc;cursor:pointer;font-size:14px;font-weight:700;',
    'display:flex;align-items:center;justify-content:center;opacity:0.65;transition:opacity 0.15s;'
  ].join('');

  btn.addEventListener('mouseenter', () => { btn.style.opacity = '1'; });
  btn.addEventListener('mouseleave', () => { btn.style.opacity = '0.65'; });
  btn.addEventListener('click', async (e) => {
    if (e.shiftKey && window.caches && caches.keys) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    const url = new URL(window.location.href);
    url.searchParams.set('_hb', String(Date.now()));
    window.location.replace(url.toString());
  });

  shadow.appendChild(btn);
  document.body.appendChild(host);
  GM_log('Mounted Hard Refresh Mini-Icon');
})();`,
  },
  {
    id: 'per-url-zoom-profiles',
    title: 'Per-URL Zoom Profiles Manager',
    category: 'Page Utilities',
    icon: ZoomIn,
    description: 'Compact floating zoom badge across all URLs with reusable named profiles (Compact/Read/Focus) and individual Exact URL, Prefix, or Domain rules.',
    code: `// ==UserScript==
// @name         Per-URL Zoom Profiles Manager
// @namespace    autobrow
// @version      1.5.0
// @description  Sets & persists individual zoom preferences per URL, Prefix, or Domain using reusable zoom profiles.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_log
// @tag          zoom
// @tag          profiles
// ==/UserScript==

(async function() {
  'use strict';
  if (document.getElementById('autobrow-custom-zoom-pill')) return;

  const PROFILES = [
    { id: 'compact', name: 'Compact', zoom: 85 },
    { id: 'default', name: 'Default', zoom: 100 },
    { id: 'reading', name: 'Reading', zoom: 115 },
    { id: 'focus', name: 'Focus', zoom: 130 }
  ];

  const rules = (await GM_getValue('zoom_url_rules', {})) || {};
  const hostKey = window.location.hostname.toLowerCase();
  const exactKey = window.location.origin + window.location.pathname;
  let currentZoom = rules[exactKey] || rules[hostKey] || 100;

  const applyZoom = (pct) => {
    currentZoom = Math.min(250, Math.max(50, Math.round(pct)));
    document.documentElement.style.zoom = currentZoom + '%';
    pill.textContent = '🔍 ' + currentZoom + '%';
  };

  const pill = document.createElement('button');
  pill.id = 'autobrow-custom-zoom-pill';
  pill.type = 'button';
  pill.title = 'Click to cycle Zoom Profile · Shift+Click to save for this Domain';
  pill.style.cssText = [
    'position:fixed;bottom:16px;right:16px;z-index:2147483645;padding:4px 9px;border-radius:9999px;',
    'border:1px solid rgba(99,102,241,0.45);background:rgba(15,23,42,0.88);color:#e2e8f0;',
    'font:600 11px/1 system-ui,sans-serif;cursor:pointer;opacity:0.7;'
  ].join('');

  pill.addEventListener('click', async (e) => {
    if (e.shiftKey) {
      rules[hostKey] = currentZoom;
      await GM_setValue('zoom_url_rules', rules);
      GM_log('Saved ' + currentZoom + '% for ' + hostKey);
      return;
    }
    const idx = PROFILES.findIndex((p) => p.zoom === currentZoom);
    const next = PROFILES[(idx + 1) % PROFILES.length];
    applyZoom(next.zoom);
  });

  document.body.appendChild(pill);
  applyZoom(currentZoom);
})();`,
  },
  {
    id: 'quick-scroll-mini-icon',
    title: 'Quick Scroll Top / Bottom Mini-Icons',
    category: 'Page Utilities',
    icon: ArrowUpDown,
    description: 'Ultra-tiny floating ▲/▼ pill in the corner for instant smooth scrolling on long AI chats, docs, and dashboards.',
    code: `// ==UserScript==
// @name         Quick Scroll Top / Bottom Mini-Icons
// @namespace    autobrow
// @version      1.5.0
// @description  Adds tiny ▲/▼ scroll buttons to jump cleanly to top or bottom of any long page.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_log
// ==/UserScript==

(function() {
  'use strict';
  if (document.getElementById('autobrow-scroll-mini-dock')) return;

  const dock = document.createElement('div');
  dock.id = 'autobrow-scroll-mini-dock';
  dock.style.cssText = 'position:fixed;bottom:52px;right:16px;z-index:2147483644;display:flex;flex-direction:column;gap:3px;';

  const mkBtn = (label, title, getTop) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.style.cssText = 'width:24px;height:22px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.82);color:#e2e8f0;cursor:pointer;font-size:10px;';
    b.addEventListener('click', () => window.scrollTo({ top: getTop(), behavior: 'smooth' }));
    return b;
  };

  dock.appendChild(mkBtn('▲', 'Scroll to Top', () => 0));
  dock.appendChild(mkBtn('▼', 'Scroll to Bottom', () => document.documentElement.scrollHeight));
  document.body.appendChild(dock);
})();`,
  },
  {
    id: 'reading-focus-dimmer',
    title: 'Reading Focus & Contrast Mini-Icon',
    category: 'Page Utilities',
    icon: Eye,
    description: 'Tiny corner eye icon that toggles distraction-free warm/dim reading comfort filters per website.',
    code: `// ==UserScript==
// @name         Reading Focus & Contrast Mini-Icon
// @namespace    autobrow
// @version      1.5.0
// @description  Toggles a comfortable warm-dim reading filter for long reading sessions via a tiny corner icon.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_setValue
// @grant        GM_getValue
// ==/UserScript==

(async function() {
  'use strict';
  if (document.getElementById('autobrow-focus-eye-btn')) return;

  const key = 'focus_dim_' + window.location.hostname;
  let active = Boolean(await GM_getValue(key, false));

  const applyFilter = () => {
    document.documentElement.style.filter = active ? 'brightness(0.88) sepia(0.14)' : '';
    btn.style.background = active ? '#4f46e5' : 'rgba(15,23,42,0.84)';
  };

  const btn = document.createElement('button');
  btn.id = 'autobrow-focus-eye-btn';
  btn.type = 'button';
  btn.textContent = '👁';
  btn.title = 'Toggle Reading Focus Filter (saved per domain)';
  btn.style.cssText = 'position:fixed;bottom:16px;left:52px;z-index:2147483644;width:26px;height:26px;border-radius:9999px;border:1px solid rgba(148,163,184,0.35);color:#f8fafc;cursor:pointer;font-size:12px;';

  btn.addEventListener('click', async () => {
    active = !active;
    applyFilter();
    await GM_setValue(key, active);
  });

  document.body.appendChild(btn);
  applyFilter();
})();`,
  },
];

export const TemplateLibrary: React.FC<TemplateLibraryProps> = ({ onSelectTemplate }) => {
  return (
    <div className="flex flex-col h-full bg-transparent text-slate-900 dark:text-slate-100 min-w-0 max-w-6xl mx-auto">
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Automation Templates</span>
          </h1>
          <p className="ui-view-subtitle">
            Passive blueprints — all templates remain inactive unless remixed for your custom use and explicitly enabled.
          </p>
        </div>
        <span className="ui-badge-neutral font-mono">Disabled until remixed</span>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 py-4 min-w-0 pr-1">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {TEMPLATES.map((tmpl) => {
            const IconComponent = tmpl.icon;
            return (
              <div
                key={tmpl.id}
                className="ui-card p-4 hover:border-indigo-400 dark:hover:border-indigo-500/50 flex flex-col justify-between transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 dark:bg-indigo-500/15 dark:border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                      <IconComponent className="w-4 h-4" />
                    </div>
                    <span className="ui-badge-neutral font-mono">
                      {tmpl.category}
                    </span>
                  </div>

                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    {tmpl.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {tmpl.description}
                  </p>
                </div>

                <div className="pt-3 mt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">Opens disabled</span>
                  <button
                    type="button"
                    onClick={() => onSelectTemplate(tmpl.code)}
                    className="ui-btn-primary"
                  >
                    <Repeat className="w-3 h-3" />
                    <span>Remix Template</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
