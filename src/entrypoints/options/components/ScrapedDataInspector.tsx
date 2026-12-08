import React, { useState, useEffect, useMemo } from 'react';
import { ScrapedDataset } from '../../../types/script';
import { storage } from '../../../utils/storage';
import { DataExportEngine } from '../../../utils/automation-modules/data-exporter';
import { DataPipelineEngine, FilterOperator, TransformAction } from '../../../utils/automation-modules/data-pipeline';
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
  BarChart3,
  Hash,
  Link,
  Calendar,
  Type,
  CheckCircle2,
  Cpu,
  SlidersHorizontal,
  Scissors,
  Sparkles,
} from 'lucide-react';

export function ScrapedDataInspector() {
  const [datasets, setDatasets] = useState<ScrapedDataset[]>([]);
  const [selectedDataset, setSelectedDataset] = useState<ScrapedDataset | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [previewRow, setPreviewRow] = useState<Record<string, any> | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'analytics' | 'pipeline'>('table');
  const [pipelineToast, setPipelineToast] = useState<string | null>(null);

  // Pipeline form states
  const [dedupCol, setDedupCol] = useState<string>('');
  const [filterCol, setFilterCol] = useState<string>('');
  const [filterOp, setFilterOp] = useState<FilterOperator>('not_empty');
  const [filterVal, setFilterVal] = useState<string>('');
  const [transCol, setTransCol] = useState<string>('');
  const [transAction, setTransAction] = useState<TransformAction>('parse_number');
  const [transPattern, setTransPattern] = useState<string>('');
  const [transReplace, setTransReplace] = useState<string>('');
  const [dropCol, setDropCol] = useState<string>('');

  const pageSize = 15;

  useEffect(() => {
    loadDatasets();
  }, []);

  useEffect(() => {
    if (selectedDataset && selectedDataset.columns.length > 0) {
      if (!dedupCol) setDedupCol(selectedDataset.columns[0]);
      if (!filterCol) setFilterCol(selectedDataset.columns[0]);
      if (!transCol) setTransCol(selectedDataset.columns[0]);
      if (!dropCol) setDropCol(selectedDataset.columns[0]);
    }
  }, [selectedDataset]);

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

  function showPipelineToast(msg: string) {
    setPipelineToast(msg);
    setTimeout(() => setPipelineToast(null), 3000);
  }

  async function updateCurrentDataset(updatedRecords: Record<string, any>[], updatedCols?: string[]) {
    if (!selectedDataset) return;
    const cols = updatedCols || selectedDataset.columns;
    const modified: ScrapedDataset = {
      ...selectedDataset,
      records: updatedRecords,
      columns: cols,
      recordCount: updatedRecords.length,
      updatedAt: Date.now(),
    };
    await storage.saveDataset({
      id: modified.id,
      name: modified.name,
      records: modified.records,
      columns: cols,
      sourceUrl: modified.sourceUrl,
    });
    await loadDatasets();
    setSelectedDataset(modified);
  }

  async function handleApplyDedup() {
    if (!selectedDataset || !dedupCol) return;
    const { deduped, removedCount } = DataPipelineEngine.deduplicate(selectedDataset.records, dedupCol);
    await updateCurrentDataset(deduped);
    showPipelineToast(`Deduplicated: removed ${removedCount} duplicate rows on "${dedupCol}" ✨`);
  }

  async function handleApplyFilter() {
    if (!selectedDataset || !filterCol) return;
    const beforeCount = selectedDataset.records.length;
    const filtered = DataPipelineEngine.filter(selectedDataset.records, filterCol, filterOp, filterVal);
    await updateCurrentDataset(filtered);
    showPipelineToast(`Filtered: kept ${filtered.length} of ${beforeCount} rows`);
  }

  async function handleApplyTransform() {
    if (!selectedDataset || !transCol) return;
    const transformed = DataPipelineEngine.transformColumn(selectedDataset.records, transCol, transAction, {
      regexPattern: transPattern,
      replacement: transReplace,
    });
    await updateCurrentDataset(transformed);
    showPipelineToast(`Transformed: applied ${transAction} to "${transCol}"`);
  }

  async function handleApplyDrop() {
    if (!selectedDataset || !dropCol) return;
    if (confirm(`Drop column "${dropCol}" from all records?`)) {
      const dropped = DataPipelineEngine.dropColumns(selectedDataset.records, [dropCol]);
      const newCols = selectedDataset.columns.filter((c) => c !== dropCol);
      await updateCurrentDataset(dropped, newCols);
      showPipelineToast(`Dropped column "${dropCol}"`);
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

  // Compute profiling analytics
  const analytics = useMemo(() => {
    if (!selectedDataset || selectedDataset.records.length === 0) return null;
    const records = selectedDataset.records;
    const totalRows = records.length;
    const columns = selectedDataset.columns;

    let totalCells = totalRows * columns.length;
    let filledCells = 0;

    const columnStats = columns.map((col) => {
      let nullCount = 0;
      const valueMap = new Map<string, number>();
      const numbers: number[] = [];
      let isAllNumeric = true;
      let isAllUrl = true;
      let isAllDate = true;
      let minLen = Infinity;
      let maxLen = 0;
      let totalLen = 0;

      for (const row of records) {
        const raw = row[col];
        if (raw === null || raw === undefined || raw === '') {
          nullCount++;
          continue;
        }
        filledCells++;
        const str = String(raw).trim();
        const len = str.length;
        totalLen += len;
        if (len < minLen) minLen = len;
        if (len > maxLen) maxLen = len;

        valueMap.set(str, (valueMap.get(str) || 0) + 1);

        // Check if numeric
        const num = Number(raw);
        if (typeof raw === 'number' || (!isNaN(num) && str !== '')) {
          numbers.push(num);
        } else {
          isAllNumeric = false;
        }

        // Check URL
        if (!str.startsWith('http://') && !str.startsWith('https://')) {
          isAllUrl = false;
        }

        // Check Date
        const parsedDate = Date.parse(str);
        if (isNaN(parsedDate) || str.length < 4 || /^\d+$/.test(str)) {
          isAllDate = false;
        }
      }

      const presentCount = totalRows - nullCount;
      let inferredType: 'number' | 'url' | 'date' | 'string' = 'string';
      if (presentCount > 0) {
        if (isAllNumeric) inferredType = 'number';
        else if (isAllUrl) inferredType = 'url';
        else if (isAllDate) inferredType = 'date';
      }

      const topValues = Array.from(valueMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([val, count]) => ({
          val,
          count,
          pct: Math.round((count / (presentCount || 1)) * 100),
        }));

      let numMin: number | null = null;
      let numMax: number | null = null;
      let numAvg: number | null = null;

      if (inferredType === 'number' && numbers.length > 0) {
        numMin = Math.min(...numbers);
        numMax = Math.max(...numbers);
        numAvg = Number((numbers.reduce((acc, v) => acc + v, 0) / numbers.length).toFixed(2));
      }

      return {
        column: col,
        inferredType,
        presentCount,
        nullCount,
        nullPct: Math.round((nullCount / totalRows) * 100),
        distinctCount: valueMap.size,
        distinctPct: Math.round((valueMap.size / (presentCount || 1)) * 100),
        minLen: minLen === Infinity ? 0 : minLen,
        maxLen,
        avgLen: presentCount > 0 ? Math.round(totalLen / presentCount) : 0,
        numMin,
        numMax,
        numAvg,
        topValues,
      };
    });

    const completeness = totalCells > 0 ? Math.round((filledCells / totalCells) * 100) : 0;
    const approxBytes = JSON.stringify(records).length;

    return {
      totalRows,
      totalColumns: columns.length,
      completeness,
      approxBytes,
      columnStats,
    };
  }, [selectedDataset]);

  return (
    <div className="flex h-full gap-4 overflow-hidden bg-transparent text-slate-900 dark:text-slate-100 min-w-0">
      {/* Left Sidebar: Dataset List */}
      <div className="w-72 flex flex-col ui-card overflow-hidden shrink-0">
        <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/50">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="ui-section-label">
              Datasets ({datasets.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={loadDatasets}
            className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
            title="Refresh datasets"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {datasets.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              <Table className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
              <p className="font-semibold text-slate-800 dark:text-slate-200">No Datasets Found</p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Use <code className="text-indigo-600 dark:text-indigo-300">autobrow.saveDataset(name, records)</code> in scripts to save scraped data.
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
                className={`p-3 rounded-lg cursor-pointer transition-colors border ${
                  selectedDataset?.id === dataset.id
                    ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-200 dark:border-indigo-500/30 text-indigo-900 dark:text-white font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-850 border-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium text-xs truncate">{dataset.name}</div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteDataset(dataset.id);
                    }}
                    className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-1 rounded cursor-pointer"
                    title="Delete dataset"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex items-center gap-2 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  <span className="ui-badge-indigo !py-0 font-mono">
                    {dataset.recordCount.toLocaleString()} rows
                  </span>
                  <span>{new Date(dataset.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {datasets.length > 0 && (
          <div className="p-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleClearAll}
              className="w-full py-1.5 px-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 rounded-lg text-xs font-medium transition-colors cursor-pointer"
            >
              Clear All Datasets
            </button>
          </div>
        )}
      </div>

      {/* Right Area: Selected Dataset Table Explorer */}
      <div className="flex-1 flex flex-col ui-card overflow-hidden min-w-0">
        {selectedDataset ? (
          <>
            {/* Header with Title and Export Options */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/50">
              <div>
                <h1 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>{selectedDataset.name}</span>
                  <span className="ui-badge-neutral font-mono tabular-nums">
                    {selectedDataset.recordCount.toLocaleString()} items
                  </span>
                </h1>
                {selectedDataset.sourceUrl && (
                  <a
                    href={selectedDataset.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium hover:underline flex items-center gap-1 mt-0.5 truncate max-w-md"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{selectedDataset.sourceUrl}</span>
                  </a>
                )}
              </div>

              {/* Action Buttons & View Mode Toggle */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5 mr-1">
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewMode === 'table'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Table className="w-3.5 h-3.5" />
                    <span>Table</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('analytics')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewMode === 'analytics'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Profiler</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('pipeline')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewMode === 'pipeline'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Pipeline</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  className="ui-btn-secondary"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('tsv')}
                  className="ui-btn-secondary"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>TSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('json')}
                  className="ui-btn-secondary"
                >
                  <FileCode className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>JSON</span>
                </button>
              </div>
            </div>

            {viewMode === 'table' && (
              <>
                {/* Filter / Search Bar */}
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Filter across all columns and values…"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setCurrentPage(1);
                      }}
                      className="ui-input !pl-9"
                    />
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium tabular-nums whitespace-nowrap">
                    Showing {filteredRecords.length} records
                  </span>
                </div>

                {/* Data Grid Table */}
                <div className="flex-1 overflow-auto bg-white dark:bg-slate-900">
                  <table className="w-full border-collapse text-left text-xs text-slate-800 dark:text-slate-200">
                    <thead className="bg-slate-50 dark:bg-slate-950 sticky top-0 border-b border-slate-200 dark:border-slate-800 z-10">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold text-slate-500 dark:text-slate-400 w-12 text-center text-[11px]">#</th>
                        {selectedDataset.columns.map((col) => (
                          <th key={col} className="py-2.5 px-3 font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[11px]">
                            {col}
                          </th>
                        ))}
                        <th className="py-2.5 px-3 font-semibold text-slate-500 dark:text-slate-400 w-16 text-center text-[11px]">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paginatedRecords.length === 0 ? (
                        <tr>
                          <td
                            colSpan={selectedDataset.columns.length + 2}
                            className="py-12 text-center text-slate-500 dark:text-slate-400 text-xs font-medium"
                          >
                            No matching records found.
                          </td>
                        </tr>
                      ) : (
                        paginatedRecords.map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors">
                            <td className="py-2 px-3 text-center text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              {(currentPage - 1) * pageSize + idx + 1}
                            </td>
                            {selectedDataset.columns.map((col) => {
                              const val = row[col];
                              const strVal = typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '');
                              return (
                                <td key={col} className="py-2 px-3 max-w-xs truncate font-mono text-xs text-slate-800 dark:text-slate-200" title={strVal}>
                                  {strVal}
                                </td>
                              );
                            })}
                            <td className="py-2 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => setPreviewRow(row)}
                                className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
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
                <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-medium bg-slate-50 dark:bg-slate-950/50">
                  <div className="tabular-nums">
                    Page {currentPage} of {totalPages}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="ui-btn-secondary !p-1.5"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="ui-btn-secondary !p-1.5"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {viewMode === 'analytics' && (
              /* Data Profiler / Analytics View */
              <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/60 dark:bg-slate-950/40">
                {analytics && (
                  <>
                    {/* Top Metric Cards */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div className="p-3.5 ui-card">
                        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                          <span>Total Rows</span>
                          <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        </div>
                        <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                          {analytics.totalRows.toLocaleString()}
                        </div>
                      </div>

                      <div className="p-3.5 ui-card">
                        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                          <span>Total Fields</span>
                          <Hash className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                        </div>
                        <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                          {analytics.totalColumns}
                        </div>
                      </div>

                      <div className="p-3.5 ui-card">
                        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                          <span>Completeness</span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <div className="text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                          {analytics.completeness}%
                        </div>
                      </div>

                      <div className="p-3.5 ui-card">
                        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                          <span>Approx. Payload</span>
                          <Cpu className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        </div>
                        <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                          {(analytics.approxBytes / 1024).toFixed(1)}{' '}
                          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">kB</span>
                        </div>
                      </div>
                    </div>

                    {/* Column Profiling Breakdown */}
                    <div className="space-y-3">
                      <h3 className="ui-section-label">
                        Field Diagnostics &amp; Distributions ({analytics.columnStats.length})
                      </h3>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {analytics.columnStats.map((col) => {
                          const typeIcon =
                            col.inferredType === 'number' ? (
                              <Hash className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                            ) : col.inferredType === 'url' ? (
                              <Link className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                            ) : col.inferredType === 'date' ? (
                              <Calendar className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            ) : (
                              <Type className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            );

                          return (
                            <div
                              key={col.column}
                              className="ui-card p-3.5 flex flex-col justify-between"
                            >
                              <div>
                                <div className="flex items-center justify-between gap-2 mb-2">
                                  <div className="font-semibold text-xs text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                                    {typeIcon}
                                    <span className="truncate">{col.column}</span>
                                  </div>
                                  <span className="ui-badge-neutral uppercase font-mono">
                                    {col.inferredType}
                                  </span>
                                </div>

                                {/* Completeness / Null bar */}
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between mb-1">
                                  <span>Fill Rate</span>
                                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                    {col.presentCount} / {analytics.totalRows} ({100 - col.nullPct}%)
                                  </span>
                                </div>
                                <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mb-3 flex">
                                  <div
                                    className="h-full bg-emerald-500 rounded-full transition-all"
                                    style={{ width: `${100 - col.nullPct}%` }}
                                  />
                                  {col.nullPct > 0 && (
                                    <div
                                      className="h-full bg-rose-500/80 transition-all"
                                      style={{ width: `${col.nullPct}%` }}
                                    />
                                  )}
                                </div>

                                {/* Stats row */}
                                <div className="grid grid-cols-2 gap-2 text-[11px] ui-subcard p-2.5 mb-3">
                                  <div>
                                    <span className="text-slate-500 dark:text-slate-400">Unique: </span>
                                    <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 font-medium">{col.distinctCount}</span>
                                  </div>
                                  <div>
                                    <span className="text-slate-500 dark:text-slate-400">Null: </span>
                                    <span className={`font-mono tabular-nums font-medium ${col.nullCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-200'}`}>
                                      {col.nullCount}
                                    </span>
                                  </div>
                                  {col.inferredType === 'number' && col.numMin !== null ? (
                                    <>
                                      <div>
                                        <span className="text-slate-500 dark:text-slate-400">Min/Max: </span>
                                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{col.numMin} / {col.numMax}</span>
                                      </div>
                                      <div>
                                        <span className="text-slate-500 dark:text-slate-400">Mean: </span>
                                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{col.numAvg}</span>
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div>
                                        <span className="text-slate-500 dark:text-slate-400">Min/Max Len: </span>
                                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{col.minLen} / {col.maxLen}</span>
                                      </div>
                                      <div>
                                        <span className="text-slate-500 dark:text-slate-400">Avg Len: </span>
                                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{col.avgLen} chars</span>
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Top 3 frequent values */}
                              {col.topValues.length > 0 && (
                                <div>
                                  <div className="ui-section-label mb-1.5">
                                    Top Frequent Values
                                  </div>
                                  <div className="space-y-1.5">
                                    {col.topValues.map((tv, idx) => (
                                      <div key={idx} className="space-y-0.5">
                                        <div className="flex items-center justify-between text-[11px]">
                                          <span className="truncate max-w-[180px] font-mono text-slate-700 dark:text-slate-300" title={tv.val}>
                                            {tv.val || '<empty>'}
                                          </span>
                                          <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                            {tv.count} ({tv.pct}%)
                                          </span>
                                        </div>
                                        <div className="h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                          <div
                                            className="h-full bg-indigo-500 rounded-full"
                                            style={{ width: `${tv.pct}%` }}
                                          />
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {viewMode === 'pipeline' && (
              /* Data Pipeline & Cleaning Studio */
              <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/60 dark:bg-slate-950/40">
                {pipelineToast && (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs rounded-lg flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{pipelineToast}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Action 1: Deduplication */}
                  <div className="ui-card p-4 space-y-3">
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-xs">
                      <Scissors className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>Smart Deduplication</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Eliminate duplicate rows by matching unique values in a key column (e.g. URL, Product ID).
                    </p>
                    <div>
                      <label className="ui-label">Key Column</label>
                      <select
                        value={dedupCol}
                        onChange={(e) => setDedupCol(e.target.value)}
                        className="ui-select w-full"
                      >
                        {selectedDataset.columns.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyDedup}
                      className="ui-btn-primary w-full"
                    >
                      Remove Duplicate Rows
                    </button>
                  </div>

                  {/* Action 2: Row Filter */}
                  <div className="ui-card p-4 space-y-3">
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-xs">
                      <Filter className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Row Filter &amp; Prune</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Keep rows matching criteria or prune empty / unwanted rows.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="ui-label">Column</label>
                        <select
                          value={filterCol}
                          onChange={(e) => setFilterCol(e.target.value)}
                          className="ui-select w-full"
                        >
                          {selectedDataset.columns.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="ui-label">Condition</label>
                        <select
                          value={filterOp}
                          onChange={(e) => setFilterOp(e.target.value as FilterOperator)}
                          className="ui-select w-full"
                        >
                          <option value="not_empty">Is Not Empty</option>
                          <option value="contains">Contains</option>
                          <option value="equals">Equals</option>
                          <option value="starts_with">Starts With</option>
                          <option value="greater_than">Greater Than (&gt;)</option>
                          <option value="less_than">Less Than (&lt;)</option>
                          <option value="regex">Regex Match</option>
                        </select>
                      </div>
                    </div>
                    {filterOp !== 'not_empty' && (
                      <input
                        type="text"
                        placeholder="Value to compare…"
                        value={filterVal}
                        onChange={(e) => setFilterVal(e.target.value)}
                        className="ui-input"
                      />
                    )}
                    <button
                      type="button"
                      onClick={handleApplyFilter}
                      className="w-full py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-medium transition-colors cursor-pointer"
                    >
                      Filter Dataset Rows
                    </button>
                  </div>

                  {/* Action 3: Column Transformation */}
                  <div className="ui-card p-4 space-y-3">
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-xs">
                      <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>Field Transformation &amp; Parsing</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Parse currency into numeric floats, trim spaces, extract regex groups, or format casing.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="ui-label">Column</label>
                        <select
                          value={transCol}
                          onChange={(e) => setTransCol(e.target.value)}
                          className="ui-select w-full"
                        >
                          {selectedDataset.columns.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="ui-label">Action</label>
                        <select
                          value={transAction}
                          onChange={(e) => setTransAction(e.target.value as TransformAction)}
                          className="ui-select w-full"
                        >
                          <option value="parse_number">Parse Numeric Number</option>
                          <option value="trim">Trim Whitespace</option>
                          <option value="lowercase">Lowercase</option>
                          <option value="uppercase">Uppercase</option>
                          <option value="titlecase">Title Case</option>
                          <option value="regex_extract">Regex Extract</option>
                          <option value="replace">Find &amp; Replace</option>
                        </select>
                      </div>
                    </div>
                    {(transAction === 'regex_extract' || transAction === 'replace') && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="Regex pattern (e.g. \d+)"
                          value={transPattern}
                          onChange={(e) => setTransPattern(e.target.value)}
                          className="ui-input font-mono"
                        />
                        {transAction === 'replace' && (
                          <input
                            type="text"
                            placeholder="Replacement string"
                            value={transReplace}
                            onChange={(e) => setTransReplace(e.target.value)}
                            className="ui-input"
                          />
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleApplyTransform}
                      className="w-full py-1.5 px-3 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-medium transition-colors cursor-pointer"
                    >
                      Apply Column Transformation
                    </button>
                  </div>

                  {/* Action 4: Column Drop */}
                  <div className="ui-card p-4 space-y-3 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-xs">
                        <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        <span>Drop Unwanted Column</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Permanently drop a column from all records to streamline exports.
                      </p>
                      <div className="mt-2">
                        <label className="ui-label">Column to Drop</label>
                        <select
                          value={dropCol}
                          onChange={(e) => setDropCol(e.target.value)}
                          className="ui-select w-full"
                        >
                          {selectedDataset.columns.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyDrop}
                      className="w-full py-1.5 px-3 bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                    >
                      Drop Column
                    </button>
                  </div>
                </div>

                {/* Quick Data Preview */}
                <div className="ui-card p-4">
                  <div className="flex items-center justify-between mb-3 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <span>Cleaned Sample (First 5 Rows of {selectedDataset.recordCount})</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400 text-[11px]">{selectedDataset.columns.length} columns</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-mono text-xs text-slate-800 dark:text-slate-200">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 text-[11px]">
                        <tr>
                          {selectedDataset.columns.map((c) => (
                            <th key={c} className="py-1.5 px-2.5 border-b border-slate-200 dark:border-slate-800 font-semibold">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {selectedDataset.records.slice(0, 5).map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-850">
                            {selectedDataset.columns.map((c) => (
                              <td key={c} className="py-1.5 px-2.5 max-w-xs truncate">{String(row[c] ?? '')}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <Database className="w-10 h-10 text-slate-400 dark:text-slate-500 mb-3" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">No Dataset Selected</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mt-1">
              Select a scraped dataset from the sidebar to inspect records or export them to CSV/JSON.
            </p>
          </div>
        )}
      </div>

      {/* Row Inspection Modal */}
      {previewRow && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[80vh]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
              <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FileCode className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Record Detail JSON</span>
              </span>
              <button
                type="button"
                onClick={() => setPreviewRow(null)}
                className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white p-1 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 font-mono text-xs text-slate-200 bg-slate-950">
              <pre>{JSON.stringify(previewRow, null, 2)}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
