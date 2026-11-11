import React from 'react';
import { Sparkles, MousePointer, Download, Database, ListFilter, Play, Repeat, CheckCircle } from 'lucide-react';

interface TemplateLibraryProps {
  onSelectTemplate: (templateCode: string) => void;
}

export const TEMPLATES = [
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
