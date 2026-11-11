import { describe, it, expect } from 'vitest';
import { DataPipelineEngine } from '../src/utils/automation-modules/data-pipeline';

describe('DataPipelineEngine (Tabular Normalization & Cleaning)', () => {
  const sampleRecords = [
    { id: '1', title: '  Senior Software Engineer  ', price: '$1,299.50', category: 'engineering', views: '450' },
    { id: '2', title: 'Product Manager', price: 'USD 850.00', category: 'product', views: '120' },
    { id: '1', title: 'Senior Software Engineer (Duplicate)', price: '$1,299.50', category: 'engineering', views: '450' },
    { id: '3', title: 'Data Scientist', price: 'Free', category: 'engineering', views: '95' },
    { id: '4', title: '', price: '', category: 'marketing', views: '10' },
  ];

  it('deduplicates records based on primary key', () => {
    const { deduped, removedCount } = DataPipelineEngine.deduplicate(sampleRecords, 'id');
    expect(removedCount).toBe(1);
    expect(deduped.length).toBe(4);
    expect(deduped.map((r) => r.id)).toEqual(['1', '2', '3', '4']);
  });

  it('filters records with various operators', () => {
    // 1. not_empty
    const notEmpty = DataPipelineEngine.filter(sampleRecords, 'title', 'not_empty');
    expect(notEmpty.length).toBe(4);

    // 2. contains
    const engineering = DataPipelineEngine.filter(sampleRecords, 'category', 'contains', 'engineer');
    expect(engineering.length).toBe(3);

    // 3. greater_than numeric comparison
    const highViews = DataPipelineEngine.filter(sampleRecords, 'views', 'greater_than', '100');
    expect(highViews.length).toBe(3);

    // 4. regex match
    const regexMatch = DataPipelineEngine.filter(sampleRecords, 'title', 'regex', '^\\s*Senior');
    expect(regexMatch.length).toBe(2);
  });

  it('transforms columns (parse_number, trim, titlecase, regex_extract)', () => {
    // 1. parse_number
    const parsedPrices = DataPipelineEngine.transformColumn(sampleRecords, 'price', 'parse_number');
    expect(parsedPrices[0].price).toBe(1299.5);
    expect(parsedPrices[1].price).toBe(850.0);

    // 2. trim
    const trimmed = DataPipelineEngine.transformColumn(sampleRecords, 'title', 'trim');
    expect(trimmed[0].title).toBe('Senior Software Engineer');

    // 3. titlecase
    const titlecased = DataPipelineEngine.transformColumn(sampleRecords, 'category', 'titlecase');
    expect(titlecased[0].category).toBe('Engineering');
    expect(titlecased[1].category).toBe('Product');

    // 4. regex_extract
    const extracted = DataPipelineEngine.transformColumn(
      sampleRecords,
      'title',
      'regex_extract',
      { regexPattern: '(\\w+)\\s+Software' }
    );
    expect(extracted[0].title).toBe('Senior');
  });

  it('renames and drops columns', () => {
    const renamed = DataPipelineEngine.renameColumn(sampleRecords, 'views', 'impressions');
    expect(renamed[0].impressions).toBe('450');
    expect(renamed[0].views).toBeUndefined();

    const dropped = DataPipelineEngine.dropColumns(sampleRecords, ['views', 'category']);
    expect(dropped[0].views).toBeUndefined();
    expect(dropped[0].category).toBeUndefined();
    expect(dropped[0].id).toBe('1');
  });

  it('executes a sequential multi-step pipeline', () => {
    const pipeline = DataPipelineEngine.executePipeline(sampleRecords, [
      { id: '1', type: 'dedup', column: 'id' },
      { id: '2', type: 'filter', column: 'title', operator: 'not_empty' },
      { id: '3', type: 'transform', column: 'title', action: 'trim' },
    ]);

    expect(pipeline.result.length).toBe(3);
    expect(pipeline.result[0].title).toBe('Senior Software Engineer');
  });
});
