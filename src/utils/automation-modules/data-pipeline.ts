/**
 * Data Pipeline & Transformation Engine for Autobrow.
 * Provides high-performance, chainable data cleaning, normalization,
 * deduplication, and regex extraction for tabular scraped datasets.
 */

export type FilterOperator =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'not_equals'
  | 'starts_with'
  | 'ends_with'
  | 'regex'
  | 'not_empty'
  | 'is_empty'
  | 'greater_than'
  | 'less_than';

export type TransformAction =
  | 'trim'
  | 'lowercase'
  | 'uppercase'
  | 'titlecase'
  | 'regex_extract'
  | 'replace'
  | 'parse_number';

export interface PipelineRule {
  id: string;
  type: 'filter' | 'transform' | 'dedup' | 'rename' | 'drop';
  column: string;
  operator?: FilterOperator;
  action?: TransformAction;
  value?: string;
  replacement?: string;
  newColumnName?: string;
  regexPattern?: string;
}

export class DataPipelineEngine {
  /**
   * Removes duplicate rows based on one or more unique key fields.
   */
  static deduplicate(records: Record<string, any>[], keyField: string): {
    deduped: Record<string, any>[];
    removedCount: number;
  } {
    const seen = new Set<string>();
    const result: Record<string, any>[] = [];
    let removedCount = 0;

    for (const row of records) {
      const val = row[keyField];
      const keyStr = typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '');

      if (seen.has(keyStr)) {
        removedCount++;
      } else {
        seen.add(keyStr);
        result.push(row);
      }
    }

    return { deduped: result, removedCount };
  }

  /**
   * Filters records based on column operator and value.
   */
  static filter(
    records: Record<string, any>[],
    column: string,
    operator: FilterOperator,
    value: string = ''
  ): Record<string, any>[] {
    const targetVal = value.toLowerCase();

    return records.filter((row) => {
      const raw = row[column];
      const strVal = String(raw ?? '').trim();
      const lowerStr = strVal.toLowerCase();

      switch (operator) {
        case 'contains':
          return lowerStr.includes(targetVal);
        case 'not_contains':
          return !lowerStr.includes(targetVal);
        case 'equals':
          return lowerStr === targetVal;
        case 'not_equals':
          return lowerStr !== targetVal;
        case 'starts_with':
          return lowerStr.startsWith(targetVal);
        case 'ends_with':
          return lowerStr.endsWith(targetVal);
        case 'not_empty':
          return strVal.length > 0 && raw !== null && raw !== undefined;
        case 'is_empty':
          return strVal.length === 0 || raw === null || raw === undefined;
        case 'greater_than': {
          const num = Number(raw);
          const comp = Number(value);
          return !isNaN(num) && !isNaN(comp) && num > comp;
        }
        case 'less_than': {
          const num = Number(raw);
          const comp = Number(value);
          return !isNaN(num) && !isNaN(comp) && num < comp;
        }
        case 'regex':
          try {
            const re = new RegExp(value, 'i');
            return re.test(strVal);
          } catch {
            return true;
          }
        default:
          return true;
      }
    });
  }

  /**
   * Transforms values in a specific column across all records.
   */
  static transformColumn(
    records: Record<string, any>[],
    column: string,
    action: TransformAction,
    options: { regexPattern?: string; replacement?: string } = {}
  ): Record<string, any>[] {
    return records.map((row) => {
      const copy = { ...row };
      const raw = copy[column];
      if (raw === null || raw === undefined) return copy;

      const strVal = String(raw);

      switch (action) {
        case 'trim':
          copy[column] = strVal.trim();
          break;
        case 'lowercase':
          copy[column] = strVal.toLowerCase();
          break;
        case 'uppercase':
          copy[column] = strVal.toUpperCase();
          break;
        case 'titlecase':
          copy[column] = strVal.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
          break;
        case 'parse_number': {
          // Extracts first numeric string, handles commas e.g. "$1,499.50" -> 1499.50
          const match = strVal.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
          copy[column] = match ? parseFloat(match[0]) : raw;
          break;
        }
        case 'regex_extract':
          if (options.regexPattern) {
            try {
              const re = new RegExp(options.regexPattern);
              const m = strVal.match(re);
              if (m) {
                copy[column] = m[1] !== undefined ? m[1] : m[0];
              }
            } catch {}
          }
          break;
        case 'replace':
          if (options.regexPattern !== undefined) {
            try {
              const re = new RegExp(options.regexPattern, 'g');
              copy[column] = strVal.replace(re, options.replacement || '');
            } catch {
              copy[column] = strVal.split(options.regexPattern).join(options.replacement || '');
            }
          }
          break;
      }

      return copy;
    });
  }

  /**
   * Renames a column across all records.
   */
  static renameColumn(
    records: Record<string, any>[],
    oldName: string,
    newName: string
  ): Record<string, any>[] {
    if (!oldName || !newName || oldName === newName) return records;

    return records.map((row) => {
      const copy = { ...row };
      if (oldName in copy) {
        copy[newName] = copy[oldName];
        delete copy[oldName];
      }
      return copy;
    });
  }

  /**
   * Drops specified columns across all records.
   */
  static dropColumns(records: Record<string, any>[], columnsToDrop: string[]): Record<string, any>[] {
    const toDropSet = new Set(columnsToDrop);

    return records.map((row) => {
      const copy: Record<string, any> = {};
      for (const [key, val] of Object.entries(row)) {
        if (!toDropSet.has(key)) {
          copy[key] = val;
        }
      }
      return copy;
    });
  }

  /**
   * Executes a sequential pipeline of rules against dataset records.
   */
  static executePipeline(
    records: Record<string, any>[],
    rules: PipelineRule[]
  ): {
    result: Record<string, any>[];
    columns: string[];
    recordsModified: number;
  } {
    let current = [...records];
    const initialCount = current.length;

    for (const rule of rules) {
      switch (rule.type) {
        case 'dedup':
          current = this.deduplicate(current, rule.column).deduped;
          break;
        case 'filter':
          if (rule.operator) {
            current = this.filter(current, rule.column, rule.operator, rule.value);
          }
          break;
        case 'transform':
          if (rule.action) {
            current = this.transformColumn(current, rule.column, rule.action, {
              regexPattern: rule.regexPattern,
              replacement: rule.replacement,
            });
          }
          break;
        case 'rename':
          if (rule.newColumnName) {
            current = this.renameColumn(current, rule.column, rule.newColumnName);
          }
          break;
        case 'drop':
          current = this.dropColumns(current, [rule.column]);
          break;
      }
    }

    // Compute updated column set
    const columnSet = new Set<string>();
    for (const row of current) {
      for (const k of Object.keys(row)) {
        columnSet.add(k);
      }
    }

    return {
      result: current,
      columns: Array.from(columnSet),
      recordsModified: Math.abs(initialCount - current.length),
    };
  }
}
