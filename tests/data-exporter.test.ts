import { describe, it, expect } from 'vitest';
import { DataExportEngine } from '../src/utils/automation-modules/data-exporter';

describe('Data Export Engine', () => {
  it('converts objects to valid CSV format with quote escaping', () => {
    const data = [
      { id: 1, name: 'Alice, Smith', role: 'Engineer' },
      { id: 2, name: 'Bob "The Builder"', role: 'Architect' },
    ];

    const csv = DataExportEngine.toCSV(data);
    expect(csv).toContain('id,name,role');
    expect(csv).toContain('1,"Alice, Smith",Engineer');
    expect(csv).toContain('2,"Bob ""The Builder""",Architect');
  });

  it('converts objects to valid TSV format for spreadsheet pasting', () => {
    const data = [
      { product: 'Widget A', price: '$25.00' },
      { product: 'Widget B', price: '$40.00' },
    ];

    const tsv = DataExportEngine.toTSV(data);
    expect(tsv).toBe('product\tprice\nWidget A\t$25.00\nWidget B\t$40.00');
  });
});
