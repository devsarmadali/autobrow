/**
 * Data export pipeline for transforming scraped page data into CSV, JSON, or TSV formats.
 */
export class DataExportEngine {
  /**
   * Converts an array of objects into RFC 4180 compliant CSV string.
   */
  static toCSV<T extends Record<string, any>>(records: T[], columns?: string[]): string {
    if (!records || records.length === 0) return '';

    const headers = columns || Array.from(new Set(records.flatMap((r) => Object.keys(r))));
    const escape = (val: any): string => {
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headerRow = headers.map(escape).join(',');
    const bodyRows = records.map((row) => headers.map((h) => escape(row[h])).join(','));

    return [headerRow, ...bodyRows].join('\r\n');
  }

  /**
   * Converts an array of objects into Tab-Separated Values (TSV) suitable for pasting directly into Excel/Google Sheets.
   */
  static toTSV<T extends Record<string, any>>(records: T[], columns?: string[]): string {
    if (!records || records.length === 0) return '';
    const headers = columns || Array.from(new Set(records.flatMap((r) => Object.keys(r))));
    const escape = (val: any): string => {
      if (val === null || val === undefined) return '';
      return String(val).replace(/\t/g, ' ').replace(/[\r\n]+/g, ' ');
    };

    const headerRow = headers.map(escape).join('\t');
    const bodyRows = records.map((row) => headers.map((h) => escape(row[h])).join('\t'));

    return [headerRow, ...bodyRows].join('\n');
  }

  /**
   * Downloads data content directly in the browser as a local file.
   */
  static downloadFile(content: string, filename: string, mimeType: string = 'text/csv;charset=utf-8;'): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    setTimeout(() => {
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    }, 100);
  }
}
