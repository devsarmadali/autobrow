/**
 * File upload simulator for automated form submissions (e.g. attaching resumes, CVs, or scraped documents).
 */
export class FileUploadEngine {
  /**
   * Converts a base64 string or plain text into a browser File object.
   */
  static createFile(
    content: string | Uint8Array,
    filename: string = 'resume.pdf',
    mimeType: string = 'application/pdf'
  ): File {
    let blob: Blob;

    if (typeof content === 'string') {
      // Check if data URL
      if (content.startsWith('data:')) {
        const commaIdx = content.indexOf(',');
        const b64 = content.slice(commaIdx + 1);
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: mimeType });
      } else {
        // Plain text content
        blob = new Blob([content], { type: mimeType });
      }
    } else {
      blob = new Blob([content as any], { type: mimeType });
    }

    return new File([blob], filename, { type: mimeType, lastModified: Date.now() });
  }

  /**
   * Simulates attaching a file to an HTML `<input type="file">` element using the DataTransfer API.
   * Dispatches change and input events to trigger React/Vue file upload listeners.
   */
  static attachFile(
    target: string | HTMLInputElement,
    fileOrContent: File | string,
    filename: string = 'resume.pdf',
    mimeType: string = 'application/pdf'
  ): boolean {
    const input = typeof target === 'string'
      ? (typeof document !== 'undefined' ? document.querySelector<HTMLInputElement>(target) : null)
      : target;

    const isInput = typeof HTMLInputElement !== 'undefined'
      ? (input instanceof HTMLInputElement)
      : (input && typeof input === 'object' && 'type' in input);

    if (!input || !isInput || (input as any).type !== 'file') {
      console.warn('[Autobrow] Target element is not an <input type="file">');
      return false;
    }

    const file = fileOrContent instanceof File
      ? fileOrContent
      : this.createFile(fileOrContent, filename, mimeType);

    try {
      if (typeof DataTransfer !== 'undefined') {
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
      } else {
        Object.defineProperty(input, 'files', {
          value: [file],
          configurable: true,
          writable: true,
        });
      }
    } catch {
      try {
        Object.defineProperty(input, 'files', {
          value: [file],
          configurable: true,
          writable: true,
        });
      } catch {
        // Continue event dispatch even if file property mock fails in sandbox
      }
    }

    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
}
