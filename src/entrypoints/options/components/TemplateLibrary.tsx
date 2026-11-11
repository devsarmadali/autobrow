import React from 'react';
import { Sparkles, MousePointer, Download, Database, Globe, Play } from 'lucide-react';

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
    id: 'table-scraper',
    title: 'Web Table & Data Scraper',
    category: 'Data Extraction',
    icon: Database,
    description: 'Scrapes HTML tables or repetitive product/job cards and formats them into structured JSON or downloadable CSV.',
    code: `// ==UserScript==
// @name         Web Table & Data Scraper
// @namespace    autobrow
// @version      1.0.0
// @description  Scrapes list/table items into CSV.
// @match        <all_urls>
// @run-at       document-idle
// @grant        GM_setClipboard
// @grant        GM_log
// @tag          scraper
// ==/UserScript==

(async function() {
  'use strict';

  const rows = Array.from(document.querySelectorAll('table tr, .list-item'));
  const scrapedData = rows.map(row => {
    return Array.from(row.querySelectorAll('td, th, span'))
      .map(cell => (cell as HTMLElement).innerText.trim())
      .filter(Boolean)
      .join(',');
  }).join('\\n');

  if (scrapedData) {
    await GM_setClipboard(scrapedData);
    autobrow.toast('Scraped data copied to clipboard as CSV! 📋');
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
          Automation Templates
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Kickstart your automation with tested workflows. Click "Use Template" to load it into the editor.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-4 overflow-y-auto">
        {TEMPLATES.map((tmpl) => {
          const IconComponent = tmpl.icon;
          return (
            <div
              key={tmpl.id}
              className="p-4 bg-slate-800/60 border border-slate-700/60 hover:border-indigo-500/50 rounded-xl flex flex-col justify-between transition-all"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="w-8 h-8 rounded-lg bg-indigo-950/80 border border-indigo-700/40 flex items-center justify-center text-indigo-400">
                    <IconComponent className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-medium">
                    {tmpl.category}
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-white mb-1.5">{tmpl.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{tmpl.description}</p>
              </div>

              <div className="pt-4 mt-2 border-t border-slate-700/40 flex justify-end">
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
