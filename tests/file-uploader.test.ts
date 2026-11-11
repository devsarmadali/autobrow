import { describe, it, expect } from 'vitest';
import { FileUploadEngine } from '../src/utils/automation-modules/file-uploader';

describe('File Upload Simulator Module', () => {
  it('creates a File object from plain text content', () => {
    const file = FileUploadEngine.createFile('Hello World', 'test.txt', 'text/plain');
    expect(file).toBeDefined();
    expect(file.name).toBe('test.txt');
    expect(file.type).toBe('text/plain');
    expect(file.size).toBe(11);
  });

  it('creates a File object from base64 data URL', () => {
    // base64 for "Autobrow CV Document"
    const base64Data = 'data:application/pdf;base64,QXV0b2Jyb3cgQ1YgRG9jdW1lbnQ=';
    const file = FileUploadEngine.createFile(base64Data, 'resume.pdf', 'application/pdf');
    expect(file).toBeDefined();
    expect(file.name).toBe('resume.pdf');
    expect(file.type).toBe('application/pdf');
    expect(file.size).toBeGreaterThan(0);
  });

  it('safely handles non-file target gracefully', () => {
    const mockDiv = { type: 'text', dispatchEvent: () => true };
    const result = FileUploadEngine.attachFile(mockDiv as any, 'Sample content');
    expect(result).toBe(false);

    const missingSelectorResult = FileUploadEngine.attachFile('#not-found-input', 'Sample content');
    expect(missingSelectorResult).toBe(false);
  });
});
