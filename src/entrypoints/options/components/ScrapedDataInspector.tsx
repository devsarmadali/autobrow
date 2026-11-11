import React, { useState, useEffect } from 'react';
import { ScrapedDataset } from '../../../types/script';
import { storage } from '../../../utils/storage';
import { DataExportEngine } from '../../../utils/automation-modules/data-exporter';
import {
  Database,
  Download,
  Trash2,
  Search,
  ExternalLink,
  Table,
  RefreshCw,
  FileSpreadsheet,
  FileCode,
  Filter,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

export function ScrapedDataInspector() {
  const [datasets, setDatasets] = useState<ScrapedDataset[]>([]);
  const [selectedDataset, setSelectedDataset] = useState<ScrapedDataset | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [previewRow, setPreviewRow] = useState<Record<string, any> | null>(null);
  const pageSize = 15;

  useEffect(() => {
    loadDatasets();
  }, []);

  async function loadDatasets() {
    const list = await storage.getDatasets();
    setDatasets(list);
    if (list.length > 0 && !selectedDataset) {
      setSelectedDataset(list[0]);
    } else if (selectedDataset) {
      const refreshed = list.find((d) => d.id === selectedDataset.id);
      setSelectedDataset(refreshed || list[0] || null);
    }
  }

  async function handleDeleteDataset(id: string) {
    if (confirm('Are you sure you want to delete this dataset?')) {
      await storage.deleteDataset(id);
      const updated = datasets.filter((d) => d.id !== id);
      setDatasets(updated);
      if (selectedDataset?.id === id) {
        setSelectedDataset(updated[0] || null);
      }
    }
  }

  async function handleClearAll() {
    if (confirm('Clear ALL scraped datasets permanently?')) {
      await storage.clearDatasets();
      setDatasets([]);
      setSelectedDataset(null);
    }
  }

  function handleExport(format: 'csv' | 'json' | 'tsv') {
    if (!selectedDataset || !selectedDataset.records.length) return;
    const baseName = selectedDataset.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_');

    if (format === 'csv') {
      const csv = DataExportEngine.toCSV(selectedDataset.records, selectedDataset.columns);
      DataExportEngine.downloadFile(csv, `${baseName}.csv`, 'text/csv;charset=utf-8;');
    } else if (format === 'tsv') {
      const tsv = DataExportEngine.toTSV(selectedDataset.records, selectedDataset.columns);
      DataExportEngine.downloadFile(tsv, `${baseName}.tsv`, 'text/tab-separated-values;charset=utf-8;');
    } else {
      const json = JSON.stringify(selectedDataset.records, null, 2);
      DataExportEngine.downloadFile(json, `${baseName}.json`, 'application/json');
    }
  }

  // Filter records in currently selected dataset
  const filteredRecords = (selectedDataset?.records || []).filter((row) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return Object.values(row).some((val) => String(val).toLowerCase().includes(q));
  });

  const totalPages = Math.ceil(filteredRecords.length / pageSize) || 1;
  const paginatedRecords = filteredRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="flex h-full gap-4 overflow-hidden">
      {/* Left Sidebar: Dataset List */}
      <div className="w-80 flex flex-col bg-slate-950 border border-slate-800 rounded-xl overflow-hidden shrink-0">
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-400" />
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">
              Scraped Datasets ({datasets.length})
            </h3>
          </div>
          <button
            onClick={loadDatasets}
            className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors"
            title="Refresh datasets"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60 p-1.5 space-y-1">
          {datasets.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              <Table className="w-8 h-8 text-slate-600 mx-auto mb-2" />
              <p className="font-semibold text-slate-300">No Datasets Found</p>
              <p className="mt-1 text-[11px] text-slate-400">
                Use <code className="text-indigo-300">autobrow.saveDataset(name, records)</code> in your scripts to persist scraped data here.
              </p>
            </div>
          ) : (
            datasets.map((dataset) => (
              <div
                key={dataset.id}
                onClick={() => {
                  setSelectedDataset(dataset);
                  setCurrentPage(1);
                  setSearchQuery('');
                }}
                className={`p-3 rounded-lg cursor-pointer transition-colors ${
                  selectedDataset?.id === dataset.id
                    ? 'bg-indigo-600/20 border border-indigo-500/40 text-white'
                    : 'text-slate-300 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-xs truncate">{dataset.name}</div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteDataset(dataset.id);
                    }}
                    className="text-slate-500 hover:text-rose-400 p-1 rounded"
                    title="Delete dataset"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex items-center gap-2 mt-1.5 text-[10px] text-slate-400">
                  <span className="bg-slate-800 px-1.5 py-0.5 rounded text-indigo-300 font-mono">
                    {dataset.recordCount.toLocaleString()} rows
                  </span>
                  <span>{new Date(dataset.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {datasets.length > 0 && (
          <div className="p-2 border-t border-slate-800">
            <button
              onClick={handleClearAll}
              className="w-full py-1.5 px-2 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-800/40 rounded text-[11px] font-medium transition-colors"
            >
              Clear All Datasets
            </button>
          </div>
        )}
      </div>

      {/* Right Area: Selected Dataset Table Explorer */}
      <div className="flex-1 flex flex-col bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
        {selectedDataset ? (
          <>
            {/* Header with Title and Export Options */}
            <div className="p-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-900/50">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <span>{selectedDataset.name}</span>
                  <span className="text-[11px] font-normal text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
                    {selectedDataset.recordCount.toLocaleString()} total items
                  </span>
                </h2>
                {selectedDataset.sourceUrl && (
                  <a
                    href={selectedDataset.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] text-indigo-400 hover:underline flex items-center gap-1 mt-0.5 truncate max-w-md"
                  >
                    <ExternalLink className="w-2.5 h-2.5" />
                    <span>{selectedDataset.sourceUrl}</span>
                  </a>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleExport('csv')}
                  className="px-2.5 py-1.5 bg-emerald-700/30 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-600/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>CSV</span>
                </button>
                <button
                  onClick={() => handleExport('tsv')}
                  className="px-2.5 py-1.5 bg-indigo-700/30 hover:bg-indigo-600/40 text-indigo-300 border border-indigo-600/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-400" />
                  <span>TSV</span>
                </button>
                <button
                  onClick={() => handleExport('json')}
                  className="px-2.5 py-1.5 bg-amber-700/30 hover:bg-amber-600/40 text-amber-300 border border-amber-600/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <FileCode className="w-3.5 h-3.5 text-amber-400" />
                  <span>JSON</span>
                </button>
              </div>
            </div>

            {/* Filter / Search Bar */}
            <div className="px-3.5 py-2.5 border-b border-slate-800/80 bg-slate-950 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  placeholder="Filter across all columns and values..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <span className="text-[11px] text-slate-400 whitespace-nowrap">
                Showing {filteredRecords.length} records
              </span>
            </div>

            {/* Data Grid Table */}
            <div className="flex-1 overflow-auto bg-slate-950">
              <table className="w-full border-collapse text-left text-xs text-slate-300">
                <thead className="bg-slate-900/90 sticky top-0 border-b border-slate-800 z-10">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold text-slate-400 w-12 text-center">#</th>
                    {selectedDataset.columns.map((col) => (
                      <th key={col} className="py-2.5 px-3 font-semibold text-slate-300 uppercase tracking-wider text-[11px]">
                        {col}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 font-semibold text-slate-400 w-16 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-850">
                  {paginatedRecords.length === 0 ? (
                    <tr>
                      <td
                        colSpan={selectedDataset.columns.length + 2}
                        className="py-12 text-center text-slate-400 text-xs"
                      >
                        No matching records found.
                      </td>
                    </tr>
                  ) : (
                    paginatedRecords.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-900/50 transition-colors">
                        <td className="py-2 px-3 text-center text-[10px] text-slate-400 font-mono">
                          {(currentPage - 1) * pageSize + idx + 1}
                        </td>
                        {selectedDataset.columns.map((col) => {
                          const val = row[col];
                          const strVal = typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '');
                          return (
                            <td key={col} className="py-2 px-3 max-w-xs truncate font-mono text-[11px]" title={strVal}>
                              {strVal}
                            </td>
                          );
                        })}
                        <td className="py-2 px-3 text-center">
                          <button
                            onClick={() => setPreviewRow(row)}
                            className="p-1 text-slate-400 hover:text-indigo-400 rounded hover:bg-slate-800 transition-colors"
                            title="Inspect row JSON"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination footer */}
            <div className="p-2.5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 bg-slate-900/40">
              <div>
                Page {currentPage} of {totalPages}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-slate-800 text-slate-300"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-slate-800 text-slate-300"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
            <Database className="w-12 h-12 text-slate-700 mb-3" />
            <h4 className="text-sm font-semibold text-slate-300">No Dataset Selected</h4>
            <p className="text-xs text-slate-400 max-w-sm mt-1">
              Select a scraped dataset from the sidebar to inspect records or export them to CSV/JSON.
            </p>
          </div>
        )}
      </div>

      {/* Row Inspection Modal */}
      {previewRow && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[80vh]">
            <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
              <span className="text-xs font-bold text-white flex items-center gap-2">
                <FileCode className="w-4 h-4 text-indigo-400" />
                Record Detail JSON
              </span>
              <button
                onClick={() => setPreviewRow(null)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 font-mono text-xs text-slate-200 bg-slate-950/80">
              <pre>{JSON.stringify(previewRow, null, 2)}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
