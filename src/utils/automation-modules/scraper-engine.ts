export interface FieldMapping {
  key: string;
  selector: string;
  attribute?: 'text' | 'html' | 'href' | 'src' | 'value' | string;
}

export class ScraperEngine {
  /**
   * Extracts data from standard HTML <table> elements into structured JSON objects.
   */
  static extractTable(tableOrSelector: string | HTMLTableElement): Array<Record<string, string>> {
    const table = typeof tableOrSelector === 'string'
      ? document.querySelector<HTMLTableElement>(tableOrSelector)
      : tableOrSelector;

    if (!table) return [];

    // Extract headers
    const headerCells = Array.from(table.querySelectorAll('thead th, tr:first-child th, tr:first-child td'));
    const headers = headerCells.map((th, idx) => {
      const text = th.textContent?.trim().replace(/[\s\r\n]+/g, ' ') || '';
      return text || `column_${idx + 1}`;
    });

    // Extract rows
    const rows = Array.from(table.querySelectorAll('tbody tr, tr:not(:first-child)'));
    const results: Array<Record<string, string>> = [];

    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td, th'));
      if (cells.length === 0) continue;

      const record: Record<string, string> = {};
      cells.forEach((cell, idx) => {
        const headerKey = headers[idx] || `col_${idx + 1}`;
        record[headerKey] = cell.textContent?.trim() || '';
      });
      results.push(record);
    }

    return results;
  }

  /**
   * Extracts repeating card/list items using mapped selectors and attributes.
   * Example: extractCards('.job-card', [
   *   { key: 'title', selector: '.job-title' },
   *   { key: 'company', selector: '.company-name' },
   *   { key: 'url', selector: 'a.apply-link', attribute: 'href' }
   * ])
   */
  static extractCards(
    cardContainerSelector: string,
    mappings: FieldMapping[]
  ): Array<Record<string, string | null>> {
    const cardNodes = Array.from(document.querySelectorAll(cardContainerSelector));
    const results: Array<Record<string, string | null>> = [];

    for (const card of cardNodes) {
      const item: Record<string, string | null> = {};

      for (const map of mappings) {
        const target = card.querySelector(map.selector);
        if (!target) {
          item[map.key] = null;
          continue;
        }

        const attr = map.attribute || 'text';
        if (attr === 'text') {
          item[map.key] = target.textContent?.trim() || '';
        } else if (attr === 'html') {
          item[map.key] = target.innerHTML.trim();
        } else if (attr === 'value' && (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) {
          item[map.key] = target.value;
        } else {
          item[map.key] = target.getAttribute(attr);
        }
      }

      results.push(item);
    }

    return results;
  }
}
