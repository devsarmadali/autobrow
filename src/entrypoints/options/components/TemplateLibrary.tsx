import React from 'react';
import { Sparkles, MousePointer, Download, Database, ListFilter, Play, Repeat, CheckCircle, FileSpreadsheet } from 'lucide-react';

interface TemplateLibraryProps {
  onSelectTemplate: (templateCode: string) => void;
}

export const TEMPLATES = [
  {
    id: 'excel-batch-image-downloader',
    title: 'Excel / CSV Batch Generator & Image Downloader',
    category: 'Excel & Batch Automation',
    icon: FileSpreadsheet,
    description: 'Loads a 200+ row Excel (.xlsx / .csv) file, loops through rows, pastes text into inputs, triggers generation, waits for completion, auto-downloads generated images, and repeats.',
    code: `// ==UserScript==
// @name         Excel Batch Input & Image Auto-Downloader
// @namespace    autobrow
// @version      1.0.0
// @description  Loads an Excel (.xlsx / .csv) file, loops through ~200 rows, pastes into input, triggers generation, waits, downloads image, and proceeds to next row.
// @match        *://*/*
// @run-at       document-idle
// @require      https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js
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
      width: 340px;
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid #334155;
      border-radius: 12px;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 13px;
      z-index: 9999999;
      overflow: hidden;
    ">
      <div style="background: #1e293b; padding: 10px 14px; border-bottom: 1px solid #334155; display: flex; justify-content: space-between; align-items: center;">
        <strong style="color: #818cf8; display: flex; align-items: center; gap: 6px;">
          📊 Excel Batch Automator
        </strong>
      </div>
      <div style="padding: 14px; display: flex; flex-direction: column; gap: 10px;">
        <div>
          <label style="font-size: 11px; color: #94a3b8; display: block; margin-bottom: 4px;">1. Select Excel or CSV File</label>
          <input type="file" id="autobrow-file-input" accept=".xlsx, .xls, .csv" style="width: 100%; font-size: 12px; color: #94a3b8; background: #1e293b; padding: 6px; border-radius: 6px; border: 1px solid #334155;" />
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
          <div>
            <label style="font-size: 10px; color: #94a3b8;">Input / Prompt Box</label>
            <input type="text" id="autobrow-input-selector" value="textarea, input[type='text']" style="width: 100%; background: #1e293b; color: white; border: 1px solid #334155; padding: 5px; border-radius: 4px; font-size: 11px;" />
          </div>
          <div>
            <label style="font-size: 10px; color: #94a3b8;">Submit / Gen Button</label>
            <input type="text" id="autobrow-submit-selector" value="button[type='submit'], button.generate" style="width: 100%; background: #1e293b; color: white; border: 1px solid #334155; padding: 5px; border-radius: 4px; font-size: 11px;" />
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
          <div>
            <label style="font-size: 10px; color: #94a3b8;">Wait Time (Seconds)</label>
            <input type="number" id="autobrow-wait-seconds" value="8" min="1" max="120" style="width: 100%; background: #1e293b; color: white; border: 1px solid #334155; padding: 5px; border-radius: 4px; font-size: 11px;" />
          </div>
          <div>
            <label style="font-size: 10px; color: #94a3b8;">Image / Download Btn</label>
            <input type="text" id="autobrow-image-selector" value="img.generated, button.download" style="width: 100%; background: #1e293b; color: white; border: 1px solid #334155; padding: 5px; border-radius: 4px; font-size: 11px;" />
          </div>
        </div>

        <div id="autobrow-status-bar" style="background: #1e293b; padding: 8px 10px; border-radius: 6px; font-size: 11px; color: #94a3b8;">
          Ready. Please load your Excel file.
        </div>

        <div style="display: flex; gap: 6px;">
          <button id="autobrow-btn-start" disabled style="flex: 1; padding: 8px; background: #6366f1; color: white; border: none; border-radius: 6px; font-weight: bold; cursor: pointer; opacity: 0.5;">▶ Start Loop</button>
          <button id="autobrow-btn-pause" disabled style="padding: 8px 12px; background: #eab308; color: black; border: none; border-radius: 6px; font-weight: bold; cursor: pointer; opacity: 0.5;">⏸ Pause</button>
          <button id="autobrow-btn-stop" disabled style="padding: 8px 12px; background: #ef4444; color: white; border: none; border-radius: 6px; font-weight: bold; cursor: pointer; opacity: 0.5;">⏹ Stop</button>
        </div>
      </div>
    </div>
  \`;

  document.body.appendChild(hud);

  // Helper for setting inputs in modern web apps (React, Vue, Angular compatible)
  function simulateInput(element, text) {
    element.focus();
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

      // Extract rows (take first column or non-empty string)
      rows = data.map((r) => (Array.isArray(r) ? r[0] : Object.values(r)[0])).filter((v) => v !== undefined && String(v).trim().length > 0);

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

    const inputSelector = document.getElementById('autobrow-input-selector').value;
    const submitSelector = document.getElementById('autobrow-submit-selector').value;
    const imageSelector = document.getElementById('autobrow-image-selector').value;
    const waitSeconds = Math.max(1, parseInt(document.getElementById('autobrow-wait-seconds').value, 10) || 8);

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

      await new Promise((r) => setTimeout(r, 600));

      // 2. Click Submit / Generate button
      const submitEl = document.querySelector(submitSelector);
      if (submitEl) {
        submitEl.click();
      }

      // 3. Countdown wait for image generation
      for (let s = waitSeconds; s > 0; s--) {
        if (shouldStop) break;
        statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Generating... Waiting \${s}s\`;
        await new Promise((r) => setTimeout(r, 1000));
      }

      // 4. Download generated image
      const targetEl = document.querySelector(imageSelector);
      if (targetEl) {
        if (targetEl.tagName && targetEl.tagName.toLowerCase() === 'img' && targetEl.src) {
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
        } else {
          targetEl.click();
          statusBar.innerHTML = \`[\${rowNum}/\${rows.length}] Clicked download button!\`;
        }
      }

      // Brief breather before next row
      await new Promise((r) => setTimeout(r, 1200));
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
];

export const TemplateLibrary: React.FC<TemplateLibraryProps> = ({ onSelectTemplate }) => {
  return (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      <div className="pb-4 border-b border-slate-800">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-indigo-400" />
          Automation Templates Library
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Production-tested templates for heavy, repetitive browser tasks, CV auto-filling, queue processing, and data scraping.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 py-4 overflow-y-auto">
        {TEMPLATES.map((tmpl) => {
          const IconComponent = tmpl.icon;
          return (
            <div
              key={tmpl.id}
              className="p-4 bg-slate-850/70 border border-slate-700/60 hover:border-indigo-500/50 rounded-xl flex flex-col justify-between transition-all"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="w-8 h-8 rounded-lg bg-indigo-950/80 border border-indigo-700/40 flex items-center justify-center text-indigo-400">
                    <IconComponent className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                    {tmpl.category}
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-white mb-1.5">{tmpl.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{tmpl.description}</p>
              </div>

              <div className="pt-4 mt-3 border-t border-slate-800/80 flex justify-end">
                <button
                  onClick={() => onSelectTemplate(tmpl.code)}
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors shadow-indigo-600/20"
                >
                  <Play className="w-3.5 h-3.5" /> Use Template
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
