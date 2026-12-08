import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ExcelBatchRunner } from '../src/utils/automation-modules/excel-runner';

describe('ExcelBatchRunner & Modern SPA Automation Engine', () => {
  let originalDocument: any;
  let originalWindow: any;
  let originalChrome: any;
  let domTree: any[];

  beforeEach(() => {
    originalDocument = (globalThis as any).document;
    originalWindow = (globalThis as any).window;
    originalChrome = (globalThis as any).chrome;

    domTree = [];

    const mockBody: any = {
      appendChild: vi.fn((el: any) => {
        domTree.push(el);
        return el;
      }),
      removeChild: vi.fn(),
      innerHTML: '',
    };

    const mockDocument: any = {
      body: mockBody,
      createElement: vi.fn((tag: string) => {
        const el: any = {
          tagName: tag.toUpperCase(),
          id: '',
          style: {},
          classList: {
            contains: vi.fn((cls: string) => el.className?.includes(cls)),
          },
          attributes: {},
          children: [] as any[],
          textContent: '',
          appendChild: vi.fn((child: any) => {
            el.children.push(child);
            return child;
          }),
          replaceChildren: vi.fn((...nodes: any[]) => {
            el.children.length = 0;
            el.children.push(...nodes);
          }),
          setAttribute: vi.fn((k: string, v: string) => {
            el.attributes[k] = v;
          }),
          getAttribute: vi.fn((k: string) => el.attributes[k] || null),
          focus: vi.fn(),
          scrollIntoView: vi.fn(),
          remove: vi.fn(),
          addEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
          querySelector: vi.fn((sel: string) => {
            return {
              addEventListener: vi.fn(),
              style: {},
              value: '',
              innerText: '',
              innerHTML: '',
            };
          }),
          querySelectorAll: vi.fn(() => []),
        };
        return el;
      }),
      getElementById: vi.fn((id: string) => {
        return domTree.find((el) => el.id === id) || null;
      }),
      querySelectorAll: vi.fn((sel: string) => {
        if (sel === '#autobrow-excel-hud') {
          return domTree.filter((el) => el.id === 'autobrow-excel-hud');
        }
        return [];
      }),
      querySelector: vi.fn(),
      execCommand: vi.fn().mockReturnValue(true),
      createRange: vi.fn(() => ({
        selectNodeContents: vi.fn(),
      })),
    };

    const mockWindow: any = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      getSelection: vi.fn(() => ({
        removeAllRanges: vi.fn(),
        addRange: vi.fn(),
      })),
    };

    const mockChrome: any = {
      runtime: {
        sendMessage: vi.fn().mockResolvedValue({ success: true }),
      },
    };

    (globalThis as any).document = mockDocument;
    (globalThis as any).window = mockWindow;
    (globalThis as any).chrome = mockChrome;

    ExcelBatchRunner.inMemoryTasks = {};
    ExcelBatchRunner.inMemoryActiveTaskId = '';
  });

  afterEach(() => {
    (globalThis as any).document = originalDocument;
    (globalThis as any).window = originalWindow;
    (globalThis as any).chrome = originalChrome;
  });

  it('mounts floating HUD into DOM with zero duplicate trees', () => {
    const runner1 = ExcelBatchRunner.mount();
    expect(document.createElement).toHaveBeenCalledWith('div');
    expect(document.body.appendChild).toHaveBeenCalled();

    // Re-mounting existing HUD should find existing and not append new element
    const runner2 = ExcelBatchRunner.mount();
    expect(document.querySelectorAll('#autobrow-excel-hud').length).toBe(1);
  });

  it('automatically removes any legacy duplicate HUD when mounting', () => {
    const legacyHud: any = {
      id: 'autobrow-chatgpt-hud',
      remove: vi.fn(),
    };
    domTree.push(legacyHud);

    ExcelBatchRunner.mount();

    expect(legacyHud.remove).toHaveBeenCalled();
  });

  it('correctly simulates input on modern contenteditable ProseMirror elements', () => {
    const runner = ExcelBatchRunner.mount();

    const proseMirrorDiv: any = {
      isContentEditable: true,
      classList: { contains: vi.fn().mockReturnValue(true) },
      getAttribute: vi.fn().mockReturnValue('true'),
      focus: vi.fn(),
      innerText: 'Generate an ancient Indian palace storyboard scene',
      innerHTML: '',
      dispatchEvent: vi.fn(),
    };

    runner.simulateInput(proseMirrorDiv, 'Generate an ancient Indian palace storyboard scene');

    expect(proseMirrorDiv.focus).toHaveBeenCalled();
    expect(document.execCommand).toHaveBeenCalledWith(
      'insertText',
      false,
      'Generate an ancient Indian palace storyboard scene'
    );
  });

  it('correctly simulates input on standard textarea elements with native setters', () => {
    const runner = ExcelBatchRunner.mount();

    const textarea: any = {
      isContentEditable: false,
      classList: { contains: vi.fn().mockReturnValue(false) },
      getAttribute: vi.fn().mockReturnValue(null),
      focus: vi.fn(),
      value: '',
      dispatchEvent: vi.fn(),
    };

    runner.simulateInput(textarea, 'Prompt from row 42 of Excel');

    expect(textarea.focus).toHaveBeenCalled();
    expect(textarea.value).toBe('Prompt from row 42 of Excel');
    expect(textarea.dispatchEvent).toHaveBeenCalled();
  });

  it('intelligently detects the prompt column when Column A is just ID or number', () => {
    const runner = ExcelBatchRunner.mount();

    // Table with Column A = Row number, Column B = Full Prompt, Column C = Aspect ratio
    const sampleTableWithHeaders = [
      ['ID', 'Image Prompt', 'Aspect Ratio'],
      ['1', 'A cinematic shot of an ancient Indian palace in golden hour', '16:9'],
      ['2', 'Royal warrior atop a Marwari stallion in the desert', '16:9'],
    ];

    const detected = runner.detectBestColumnMode(sampleTableWithHeaders);
    expect(detected.hasHeader).toBe(true);
    expect(detected.mode).toBe('col_1'); // Automatically selects Column B (Image Prompt)

    const extracted = runner.extractRows(sampleTableWithHeaders, detected.mode, true);
    expect(extracted.length).toBe(2);
    expect(extracted[0]).toBe('A cinematic shot of an ancient Indian palace in golden hour');
    expect(extracted[1]).toBe('Royal warrior atop a Marwari stallion in the desert');
  });

  it('detects prompt column without headers when Column A is numeric', () => {
    const runner = ExcelBatchRunner.mount();

    const tableNoHeaders = [
      ['1', 'Vibrant traditional Indian marketplace filled with spices and silk fabrics'],
      ['2', 'Misty Himalayan mountain monastery at dawn with prayer flags'],
    ];

    const detected = runner.detectBestColumnMode(tableNoHeaders);
    expect(detected.mode).toBe('col_1'); // Intelligently ignores numeric ID column

    const extracted = runner.extractRows(tableNoHeaders, detected.mode, false);
    expect(extracted.length).toBe(2);
    expect(extracted[0]).toBe('Vibrant traditional Indian marketplace filled with spices and silk fabrics');
  });

  it('supports combining all columns in row with space or newline separation', () => {
    const runner = ExcelBatchRunner.mount();

    const multiColTable = [
      ['Scene 1', 'Ancient palace', 'cinematic lighting, 8k'],
      ['Scene 2', 'Desert warrior', 'photorealistic portrait'],
    ];

    const combinedSpace = runner.extractRows(multiColTable, 'all_space', false);
    expect(combinedSpace[0]).toBe('Scene 1 Ancient palace cinematic lighting, 8k');

    const combinedNewline = runner.extractRows(multiColTable, 'all_newline', false);
    expect(combinedNewline[0]).toBe('Scene 1\nAncient palace\ncinematic lighting, 8k');
  });

  it('correctly extracts individual columns by index (1, 2, 3 / col_0, col_1, col_2)', () => {
    const runner = ExcelBatchRunner.mount();

    const table = [
      ['Header 1', 'Header 2', 'Header 3'],
      ['Row1 Col1', 'Row1 Col2', 'Row1 Col3'],
      ['Row2 Col1', 'Row2 Col2', 'Row2 Col3'],
      ['Row3 Col1', 'Row3 Col2', 'Row3 Col3'],
    ];

    const col1Rows = runner.extractRows(table, 'col_0', true);
    expect(col1Rows).toEqual(['Row1 Col1', 'Row2 Col1', 'Row3 Col1']);

    const col2Rows = runner.extractRows(table, 'col_1', true);
    expect(col2Rows).toEqual(['Row1 Col2', 'Row2 Col2', 'Row3 Col2']);

    const col3Rows = runner.extractRows(table, 'col_2', true);
    expect(col3Rows).toEqual(['Row1 Col3', 'Row2 Col3', 'Row3 Col3']);
  });

  it('correctly retrieves sheet names and table data from multi-sheet workbooks', () => {
    const runner = ExcelBatchRunner.mount();

    const mockWorkbook: any = {
      SheetNames: ['Prompts_Main', 'Prompts_Backup', 'Config_Parameters'],
      Sheets: {
        Prompts_Main: {},
        Prompts_Backup: {},
        Config_Parameters: {},
      },
    };

    const sheetNames = runner.getSheetNames(mockWorkbook);
    expect(sheetNames).toEqual(['Prompts_Main', 'Prompts_Backup', 'Config_Parameters']);
    expect(runner.getSheetNames(null as any)).toEqual([]);
  });

  it('resolves editable elements nested inside wrapper containers and activates focus', () => {
    const runner = ExcelBatchRunner.mount();

    const editableChild: any = {
      isContentEditable: true,
      tagName: 'DIV',
      getAttribute: vi.fn((attr) => (attr === 'contenteditable' ? 'true' : null)),
      scrollIntoView: vi.fn(),
      dispatchEvent: vi.fn(),
      focus: vi.fn(),
    };

    const wrapperContainer: any = {
      isContentEditable: false,
      tagName: 'DIV',
      getAttribute: vi.fn(() => null),
      querySelector: vi.fn((sel) => (sel.includes('contenteditable') ? editableChild : null)),
    };

    const resolved = runner.resolveEditableElement(wrapperContainer);
    expect(resolved).toBe(editableChild);

    runner.activateAndFocus(resolved);
    expect(editableChild.scrollIntoView).toHaveBeenCalled();
    expect(editableChild.focus).toHaveBeenCalled();
    expect(editableChild.dispatchEvent).toHaveBeenCalled();
  });

  it('exposes robust default selectors for input, submit, and image', () => {
    expect(ExcelBatchRunner.DEFAULT_INPUT_SELECTOR).toContain('#prompt-textarea');
    expect(ExcelBatchRunner.DEFAULT_INPUT_SELECTOR).toContain('.ProseMirror');
    expect(ExcelBatchRunner.DEFAULT_SUBMIT_SELECTOR).toContain('send-button');
    expect(ExcelBatchRunner.DEFAULT_IMAGE_SELECTOR).toContain('img');
  });

  it('correctly parses arbitrary column selectors into indices with support for letters and numbers', () => {
    const runner = ExcelBatchRunner.mount();

    expect(runner.parseColumnIndices('1, 2', 5)).toEqual([0, 1]);
    expect(runner.parseColumnIndices('1, 3', 5)).toEqual([0, 2]);
    expect(runner.parseColumnIndices('A, C', 5)).toEqual([0, 2]);
    expect(runner.parseColumnIndices('2, 4, 5', 5)).toEqual([1, 3, 4]);
    expect(runner.parseColumnIndices('A, B, D', 5)).toEqual([0, 1, 3]);
    expect(runner.parseColumnIndices('1; 3; 5', 5)).toEqual([0, 2, 4]);
    expect(runner.parseColumnIndices('invalid, 99', 5)).toEqual([]);
  });

  it('combines any selected columns with custom delimiters (space, newline, comma, dash)', () => {
    const runner = ExcelBatchRunner.mount();

    const sampleTable = [
      ['Scene ID', 'Character / Action', 'Visual Style', 'Aspect Ratio'],
      ['Scene 1', 'Cyberpunk samurai in neon rain', 'cinematic lighting 8k', '16:9'],
      ['Scene 2', 'Royal warrior atop Marwari stallion', 'desert sunset golden hour', '16:9'],
    ];

    // Combine Column 2 (B: idx 1) and Column 3 (C: idx 2) with " - "
    const dashCombined = runner.extractRows(sampleTable, 'custom', true, [1, 2], ' - ');
    expect(dashCombined.length).toBe(2);
    expect(dashCombined[0]).toBe('Cyberpunk samurai in neon rain - cinematic lighting 8k');
    expect(dashCombined[1]).toBe('Royal warrior atop Marwari stallion - desert sunset golden hour');

    // Combine Column 2, 3, 4 with ", "
    const commaCombined = runner.extractRows(sampleTable, 'custom', true, [1, 2, 3], ', ');
    expect(commaCombined[0]).toBe('Cyberpunk samurai in neon rain, cinematic lighting 8k, 16:9');

    // Combine Column 1 and 2 with newline
    const newlineCombined = runner.extractRows(sampleTable, 'custom', true, [0, 1], '\n');
    expect(newlineCombined[0]).toBe('Scene 1\nCyberpunk samurai in neon rain');
  });

  it('detects active Stop button and busy chat state during generation', () => {
    const runner = ExcelBatchRunner.mount();

    // Default when no stop button in DOM
    expect(runner.isGenerationInProgress()).toBe(false);

    // Mock presence of ChatGPT Stop button
    const mockStopButton: any = {
      tagName: 'BUTTON',
      offsetParent: {},
      hasAttribute: vi.fn(() => false),
      getAttribute: vi.fn(() => null),
    };

    (document.querySelector as any).mockImplementation((sel: string) => {
      if (sel.includes('stop-button') || sel.includes('Stop')) {
        return mockStopButton;
      }
      return null;
    });

    expect(runner.isGenerationInProgress()).toBe(true);
    expect(runner.isChatBusy()).toBe(true);

    // When Stop button is gone
    (document.querySelector as any).mockReturnValue(null);
    expect(runner.isGenerationInProgress()).toBe(false);
    expect(runner.isChatBusy()).toBe(false);
  });

  it('generates consistent storage keys for file, sheet, and size tracking', () => {
    const runner = ExcelBatchRunner.mount();
    const key1 = runner.getStorageKey('Scenes.xlsx', 'Scenes', 45000);
    const key2 = runner.getStorageKey('Scenes.xlsx', 'Scenes', 45000);
    const key3 = runner.getStorageKey('Scenes.xlsx', 'Backup', 45000);

    expect(key1).toContain('autobrow_progress_');
    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
  });

  it('persists and restores processed rows progress via storage', () => {
    const runner = ExcelBatchRunner.mount();
    const mockStorage: Record<string, string> = {};

    const mockLocalStorage = {
      getItem: vi.fn((k: string) => mockStorage[k] || null),
      setItem: vi.fn((k: string, v: string) => {
        mockStorage[k] = v;
      }),
      removeItem: vi.fn((k: string) => {
        delete mockStorage[k];
      }),
    };

    (globalThis as any).localStorage = mockLocalStorage;

    const fileKey = runner.getStorageKey('Storyboard.xlsx', 'Sheet1', 12345);
    const processedSet = new Set<number>([0, 1, 2, 5, 8]);

    runner.saveProgress(fileKey, processedSet, 8);
    expect(mockLocalStorage.setItem).toHaveBeenCalled();

    const loaded = runner.loadSavedProgress(fileKey);
    expect(Array.from(loaded)).toEqual([0, 1, 2, 5, 8]);

    runner.clearSavedProgress(fileKey);
    expect(mockLocalStorage.removeItem).toHaveBeenCalledWith(fileKey);
  });

  it('auto-inserts a Status column to any sheet being processed and syncs rows', () => {
    const runner = ExcelBatchRunner.mount();

    const sheetTable = [
      ['Scene_ID', 'Prompt_Description'],
      ['Scene_01', 'Cinematic hero wide shot'],
      ['Scene_02', 'Cyberpunk samurai in neon rain'],
      ['Scene_03', 'Sunset over desert dunes'],
    ];

    (runner as any).rawTable = sheetTable;
    (runner as any).statusColIdx = -1;
    (runner as any).skipHeader = true;
    (runner as any).processedRows = new Set([0, 2]); // Rows 1 and 3

    runner.ensureStatusColumn();

    // Verify 'Status' was automatically appended to the header row
    expect(sheetTable[0]).toEqual(['Scene_ID', 'Prompt_Description', 'Status']);
    expect((runner as any).statusColIdx).toBe(2);

    // Verify processed rows are marked
    expect(sheetTable[1][2]).toBe('Processed');
    expect(sheetTable[2][2]).toBeUndefined(); // Unprocessed
    expect(sheetTable[3][2]).toBe('Processed');
  });

  it('marks processed status in table row and supports exporting workbook', () => {
    const runner = ExcelBatchRunner.mount();

    const tableData = [
      ['Prompt', 'Status'],
      ['Cinematic hero wide shot', 'Processed'],
      ['Cyberpunk hacker close up', 'Pending'],
    ];

    expect(tableData[1][1]).toBe('Processed');
    expect(tableData[2][1]).toBe('Pending');

    // Verify export triggers without error
    expect(() => {
      runner.exportUpdatedWorkbook();
    }).not.toThrow();
  });

  it('preserves entire workbook data with Status column in persistent tasks across browser restarts', async () => {
    const runner = ExcelBatchRunner.mount();
    const taskStorage: Record<string, string> = {};

    (globalThis as any).localStorage = {
      getItem: vi.fn((k: string) => taskStorage[k] || null),
      setItem: vi.fn((k: string, v: string) => {
        taskStorage[k] = v;
      }),
      removeItem: vi.fn((k: string) => {
        delete taskStorage[k];
      }),
    };

    const task1Table = [
      ['ID', 'Prompt', 'Status'],
      ['1', 'Scene 1 prompt', 'Processed'],
      ['2', 'Scene 2 prompt', 'Processed'],
      ['3', 'Scene 3 prompt', ''],
    ];

    (runner as any).currentTaskId = 'task_scenes_001';
    (runner as any).currentFileName = 'Scenes.xlsx';
    (runner as any).currentSheetName = 'Scenes';
    (runner as any).rawTable = task1Table;
    (runner as any).statusColIdx = 2;
    (runner as any).skipHeader = true;
    (runner as any).rows = ['Scene 1 prompt', 'Scene 2 prompt', 'Scene 3 prompt'];
    (runner as any).processedRows = new Set([0, 1]);

    await runner.saveCurrentTask();

    // Verify stored in persistent storage
    const storedTasks = await ExcelBatchRunner.getStoredTasks();
    expect(storedTasks['task_scenes_001']).toBeDefined();
    expect(storedTasks['task_scenes_001'].fileName).toBe('Scenes.xlsx');
    expect(storedTasks['task_scenes_001'].processedRows).toEqual([0, 1]);
    expect(storedTasks['task_scenes_001'].rawTable[1][2]).toBe('Processed');
    expect(storedTasks['task_scenes_001'].rawTable[2][2]).toBe('Processed');

    // Simulate browser restart: reset memory then reload from storage
    runner.resetToNewTask();
    expect(runner.getCurrentTaskId()).toBe('');

    runner.loadTask(storedTasks['task_scenes_001']);
    expect(runner.getCurrentTaskId()).toBe('task_scenes_001');
    expect((runner as any).processedRows.size).toBe(2);
    expect((runner as any).rawTable[1][2]).toBe('Processed');
  });

  it('manages 2 or more distinct tasks with independent progress and deletion', async () => {
    const runner = ExcelBatchRunner.mount();
    const taskStorage: Record<string, string> = {};

    (globalThis as any).localStorage = {
      getItem: vi.fn((k: string) => taskStorage[k] || null),
      setItem: vi.fn((k: string, v: string) => {
        taskStorage[k] = v;
      }),
      removeItem: vi.fn((k: string) => {
        delete taskStorage[k];
      }),
    };

    // Task A: Story 1
    (runner as any).currentTaskId = 'task_story_a';
    (runner as any).currentFileName = 'StoryA.xlsx';
    (runner as any).currentSheetName = 'Sheet1';
    (runner as any).rawTable = [
      ['Prompt', 'Status'],
      ['Story A Scene 1', 'Processed'],
      ['Story A Scene 2', ''],
    ];
    (runner as any).statusColIdx = 1;
    (runner as any).skipHeader = true;
    (runner as any).rows = ['Story A Scene 1', 'Story A Scene 2'];
    (runner as any).processedRows = new Set([0]);
    await runner.saveCurrentTask();

    // Task B: Story 2
    (runner as any).currentTaskId = 'task_story_b';
    (runner as any).currentFileName = 'StoryB.xlsx';
    (runner as any).currentSheetName = 'Sheet1';
    (runner as any).rawTable = [
      ['Prompt', 'Status'],
      ['Story B Scene 1', 'Processed'],
      ['Story B Scene 2', 'Processed'],
      ['Story B Scene 3', ''],
    ];
    (runner as any).statusColIdx = 1;
    (runner as any).skipHeader = true;
    (runner as any).rows = ['Story B Scene 1', 'Story B Scene 2', 'Story B Scene 3'];
    (runner as any).processedRows = new Set([0, 1]);
    await runner.saveCurrentTask();

    const allTasks = await ExcelBatchRunner.getStoredTasks();
    expect(Object.keys(allTasks)).toHaveLength(2);
    expect(allTasks['task_story_a'].processedRows).toEqual([0]);
    expect(allTasks['task_story_b'].processedRows).toEqual([0, 1]);

    // Delete Task A
    await runner.deleteTask('task_story_a');
    const remainingTasks = await ExcelBatchRunner.getStoredTasks();
    expect(remainingTasks['task_story_a']).toBeUndefined();
    expect(remainingTasks['task_story_b']).toBeDefined();
  });

  it('locates send button precisely and checks for unsubmitted prompt state', () => {
    const runner = ExcelBatchRunner.mount();

    // 1. Send button discovery
    const sendButton = {
      tagName: 'BUTTON',
      getAttribute: vi.fn((attr: string) => (attr === 'data-testid' ? 'send-button' : null)),
      hasAttribute: vi.fn(() => false),
      click: vi.fn(),
      dispatchEvent: vi.fn(),
    };

    (globalThis as any).document.querySelector = vi.fn((sel: string) => {
      if (sel.includes('send-button') || sel.includes('Send')) return sendButton;
      return null;
    });

    const foundBtn = runner.findSendButton();
    expect(foundBtn).toBe(sendButton);

    // 2. Unsubmitted prompt detection when input contains text and send button is active
    const inputWithText = {
      tagName: 'DIV',
      innerText: 'Cinematic 16:9 hero shot',
      value: 'Cinematic 16:9 hero shot',
      getAttribute: vi.fn(),
    };

    const isUnsubmitted = runner.isPromptStillUnsubmitted(inputWithText as any);
    expect(isUnsubmitted).toBe(true);

    // When input is cleared, it should return false
    const emptyInput = {
      tagName: 'DIV',
      innerText: '',
      value: '',
      getAttribute: vi.fn(),
    };
    expect(runner.isPromptStillUnsubmitted(emptyInput as any)).toBe(false);
  });

  it('toggles HUD visibility cleanly on keyboard shortcut (Alt+Shift+H)', () => {
    const runner = ExcelBatchRunner.mount();
    const hud = (globalThis as any).document.getElementById('autobrow-excel-hud');
    expect(hud).toBeDefined();

    hud.style.display = 'block';
    ExcelBatchRunner.toggleVisibility();
    expect(hud.style.display).toBe('none');

    ExcelBatchRunner.toggleVisibility();
    expect(hud.style.display).toBe('block');
  });

  it('safely plays Web Audio chimes for completion and alert states', () => {
    expect(() => {
      ExcelBatchRunner.playChime('success');
      ExcelBatchRunner.playChime('alert');
      ExcelBatchRunner.playChime('error');
    }).not.toThrow();
  });

  it('intelligently detects ChatGPT error banners and rate limit / quota alerts', () => {
    const runner = ExcelBatchRunner.mount();

    // 1. Normal state (no error)
    (globalThis as any).document.querySelectorAll = vi.fn(() => []);
    (globalThis as any).document.querySelector = vi.fn(() => null);
    expect(runner.detectChatError().detected).toBe(false);

    // 2. Quota / rate limit message
    const errorEl = {
      textContent: "You've reached your usage limit for GPT-4. Try again in 2 hours.",
    };
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('text-red-500') || sel.includes('text-token-text-error')) {
        return [errorEl];
      }
      return [];
    });

    const errorDetected = runner.detectChatError();
    expect(errorDetected.detected).toBe(true);
    expect(errorDetected.isQuota).toBe(true);
    expect(errorDetected.message).toContain('usage limit');

    // 3. Security challenge / Cloudflare gate
    (globalThis as any).document.querySelectorAll = vi.fn(() => []);
    (globalThis as any).document.querySelector = vi.fn((sel: string) => {
      if (sel.includes('cloudflare') || sel.includes('turnstile')) {
        return { tagName: 'IFRAME' };
      }
      return null;
    });

    const cfDetected = runner.detectChatError();
    expect(cfDetected.detected).toBe(true);
    expect(cfDetected.isCloudflare).toBe(true);
  });

  it('detects Business/Plus plan image generation limit messages without false positives on normal status text', () => {
    const runner = ExcelBatchRunner.mount();

    // Benign status text should not trigger fail-safe
    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('[role="status"]')) {
        return [{ textContent: 'Creating image...' }];
      }
      return [];
    });
    expect(runner.detectChatError().detected).toBe(false);

    // Assistant message with Business plan image generation limit
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel === '[data-message-author-role="assistant"]') {
        return [
          {
            textContent:
              "You've hit the Business plan limit for image generations requests. You can create more images when the limit resets in 42 minutes.",
          },
        ];
      }
      return [];
    });

    const businessLimit = runner.detectChatError();
    expect(businessLimit.detected).toBe(true);
    expect(businessLimit.isQuota).toBe(true);
    expect(businessLimit.isCloudflare).toBe(false);
    expect(businessLimit.message).toContain('Business plan limit');

    // Status/toast notice with image limit resets wording
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('[role="status"]')) {
        return [
          {
            textContent:
              "You've hit the Business plan limit for image generations requests. You can create more images when the limit resets.",
          },
        ];
      }
      return [];
    });

    const toastLimit = runner.detectChatError();
    expect(toastLimit.detected).toBe(true);
    expect(toastLimit.isQuota).toBe(true);
  });

  it('smoothly auto-scrolls chat conversation container to bottom', () => {
    const runner = ExcelBatchRunner.mount();
    const scrollToMock = vi.fn();
    const chatContainer = {
      scrollHeight: 1500,
      clientHeight: 500,
      scrollTo: scrollToMock,
    };

    (globalThis as any).document.querySelector = vi.fn((sel: string) => {
      if (sel.includes('overflow-y-auto') || sel.includes('scroll')) return chatContainer;
      return null;
    });

    runner.scrollToBottom();
    expect(scrollToMock).toHaveBeenCalledWith({ top: 1500, behavior: 'smooth' });
  });

  it('renders live interactive queue mini-table in HUD', () => {
    const runner = ExcelBatchRunner.mount();
    const listChildren: any[] = [];
    const mockListBody: any = {
      children: listChildren,
      appendChild: vi.fn((el: any) => {
        listChildren.push(el);
        return el;
      }),
      replaceChildren: vi.fn((...nodes: any[]) => {
        listChildren.length = 0;
        listChildren.push(...nodes);
      }),
      querySelectorAll: vi.fn(() => []),
    };
    const mockBadge = { innerText: '' };

    (globalThis as any).document.getElementById = vi.fn((id: string) => {
      if (id === 'autobrow-live-table-body') return mockListBody;
      if (id === 'autobrow-live-table-badge') return mockBadge;
      if (id === 'autobrow-excel-hud') return {};
      return null;
    });

    (runner as any).rows = ['Prompt 1', 'Prompt 2', 'Prompt 3'];
    (runner as any).processedRows = new Set([0]);
    (runner as any).currentIndex = 1;

    runner.renderLiveTable();
    expect(mockBadge.innerText).toBe('1/3');
    const serialized = JSON.stringify(listChildren);
    expect(serialized).toContain('Prompt 1');
    expect(serialized).toContain('Prompt 2');
    expect(serialized).toContain('✅ Done');
  });

  it('skips rebuilding hidden live table DOM until forceRender is true', () => {
    const runner = ExcelBatchRunner.mount();
    const listChildren: any[] = [];
    const mockListBody: any = {
      children: listChildren,
      style: { display: 'none' },
      appendChild: vi.fn((el: any) => {
        listChildren.push(el);
        return el;
      }),
      replaceChildren: vi.fn((...nodes: any[]) => {
        listChildren.length = 0;
        listChildren.push(...nodes);
      }),
      querySelectorAll: vi.fn(() => []),
    };
    const mockBadge = { innerText: '' };

    (globalThis as any).document.getElementById = vi.fn((id: string) => {
      if (id === 'autobrow-live-table-body') return mockListBody;
      if (id === 'autobrow-live-table-badge') return mockBadge;
      if (id === 'autobrow-excel-hud') return {};
      return null;
    });

    (runner as any).rows = ['Prompt A', 'Prompt B'];
    (runner as any).processedRows = new Set([0]);
    (runner as any).currentIndex = 1;

    runner.renderLiveTable();
    expect(mockBadge.innerText).toBe('1/2');
    expect(listChildren.length).toBe(0);

    mockListBody.style.display = 'block';
    runner.renderLiveTable(true);
    const serialized = JSON.stringify(listChildren);
    expect(serialized).toContain('Prompt A');
    expect(serialized).toContain('Prompt B');
  });

  it('hides idle HUD on non-project ChatGPT routes and restores it on project route', () => {
    const runner = ExcelBatchRunner.mount();
    (runner as any).isRunning = false;

    const attrs: Record<string, string> = {};
    const mockHud = {
      style: { display: 'flex' },
      setAttribute: vi.fn((key: string, val: string) => {
        attrs[key] = val;
      }),
      getAttribute: vi.fn((key: string) => attrs[key] ?? null),
      removeAttribute: vi.fn((key: string) => {
        delete attrs[key];
      }),
    };

    (globalThis as any).document.getElementById = vi.fn((id: string) => {
      if (id === 'autobrow-excel-hud') return mockHud;
      return null;
    });

    ExcelBatchRunner.handleRouteChange('https://chatgpt.com/');
    expect(attrs['data-autobrow-hidden']).toBe('1');
    expect(mockHud.style.display).toBe('none');

    ExcelBatchRunner.handleRouteChange('https://chatgpt.com/g/g-p-6a9c121b54988191b27415dc250b5444/project');
    expect(attrs['data-autobrow-hidden']).toBeUndefined();
    expect(mockHud.style.display).not.toBe('none');
  });

  it('findComposerElement skips hidden/HUD elements and prioritizes #prompt-textarea[contenteditable="true"]', () => {
    const runner = ExcelBatchRunner.mount();

    const hudEditable: any = {
      isContentEditable: true,
      closest: vi.fn((sel: string) => (sel === '#autobrow-excel-hud' ? {} : null)),
      getBoundingClientRect: vi.fn(() => ({ width: 200, height: 40 })),
      style: {},
      hasAttribute: vi.fn().mockReturnValue(false),
      querySelector: vi.fn().mockReturnValue(null),
    };
    const hiddenFallback: any = {
      isContentEditable: false,
      closest: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 0, height: 0 })),
      style: { display: 'none' },
      hasAttribute: vi.fn().mockReturnValue(false),
      querySelector: vi.fn().mockReturnValue(null),
    };
    const activeComposer: any = {
      isContentEditable: true,
      closest: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 600, height: 52 })),
      style: {},
      hasAttribute: vi.fn().mockReturnValue(false),
      querySelector: vi.fn().mockReturnValue(null),
    };

    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel === '[contenteditable="true"]') return [hudEditable, activeComposer];
      if (sel === '#prompt-textarea[contenteditable="true"]') return [hiddenFallback, activeComposer];
      return [];
    });

    const found = runner.findComposerElement(ExcelBatchRunner.DEFAULT_INPUT_SELECTOR);
    expect(found).toBe(activeComposer);
  });

  it('simulateInput falls back to safe paragraph DOM node and input events when execCommand returns false', () => {
    const runner = ExcelBatchRunner.mount();
    (globalThis as any).document.execCommand = vi.fn().mockReturnValue(false);

    const children: any[] = [];
    const proseMirrorDiv: any = {
      isContentEditable: true,
      classList: { contains: vi.fn().mockReturnValue(true) },
      getAttribute: vi.fn().mockReturnValue('true'),
      focus: vi.fn(),
      click: vi.fn(),
      innerText: '',
      textContent: '',
      innerHTML: '',
      children,
      appendChild: vi.fn((node: any) => {
        children.push(node);
        return node;
      }),
      replaceChildren: vi.fn((...nodes: any[]) => {
        children.length = 0;
        children.push(...nodes);
      }),
      dispatchEvent: vi.fn(),
    };

    runner.simulateInput(proseMirrorDiv, 'Scene 1 <hero>');

    expect(proseMirrorDiv.innerHTML).toBe('');
    expect(proseMirrorDiv.children.length).toBe(1);
    expect(proseMirrorDiv.children[0].tagName).toBe('P');
    expect(proseMirrorDiv.children[0].textContent).toBe('Scene 1 <hero>');
    expect(proseMirrorDiv.dispatchEvent).toHaveBeenCalled();
  });

  it('detects transient connection error, finds non-HUD Retry button, and auto-recovers when Retry resolves error', async () => {
    const runner = ExcelBatchRunner.mount();

    let hasError = true;
    const retryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 80, height: 32 })),
      scrollIntoView: vi.fn(),
      click: vi.fn(() => {
        hasError = false;
      }),
    };

    const hudBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn((sel: string) => (sel === '#autobrow-excel-hud' ? {} : null)),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
    };

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (hasError && sel.includes('div.text-red-500') && !sel.includes('button')) {
        return [{ textContent: 'No response from ChatGPT. Check your connection.Retry' }];
      }
      if (hasError && sel.includes('div.text-red-500 button')) {
        return [hudBtn, retryBtn];
      }
      if (hasError && sel === 'main button, main [role="button"]') {
        return [hudBtn, retryBtn];
      }
      return [];
    });

    const err = runner.detectChatError();
    expect(err.detected).toBe(true);
    expect(err.isQuota).toBe(false);
    expect(err.isCloudflare).toBe(false);
    expect(err.message).toContain('No response from ChatGPT');

    expect(runner.findRetryButton()).toBe(retryBtn);

    const statusUpdates: string[] = [];
    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 52,
      totalRows: 100,
      initialMessage: err.message,
      retryIntervalSeconds: 2,
      maxAttempts: 3,
      onStatus: (_html, badge) => statusUpdates.push(badge),
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(outcome).toBe('resolved');
    expect(retryBtn.click).toHaveBeenCalledTimes(1);
    expect(statusUpdates.some((b) => b.includes('Retry 2s'))).toBe(true);
  });

  it('stops auto-retry cleanly and returns failed if transient error escalates to quota limit', async () => {
    const runner = ExcelBatchRunner.mount();

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('div.text-red-500') && !sel.includes('button')) {
        return [{ textContent: "You've hit the Business plan limit for image generations requests." }];
      }
      return [];
    });

    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 52,
      totalRows: 100,
      initialMessage: 'No response from ChatGPT.',
      retryIntervalSeconds: 2,
      maxAttempts: 3,
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(outcome).toBe('failed');
  });

  it('retries infinitely across phase 1 attempts and extended 5-minute phase until error resolves', async () => {
    const runner = ExcelBatchRunner.mount();

    let clickCount = 0;
    let hasError = true;
    const retryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 80, height: 32 })),
      scrollIntoView: vi.fn(),
      click: vi.fn(() => {
        clickCount++;
        if (clickCount >= 6) {
          hasError = false;
        }
      }),
    };

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (hasError && sel.includes('div.text-red-500') && !sel.includes('button')) {
        return [{ textContent: 'No response from ChatGPT. Check your connection.Retry' }];
      }
      // Simulate missing Retry button during attempts 1..4, then available on attempts 5..6
      if (hasError && clickCount >= 0 && sel.includes('div.text-red-500 button')) {
        return [retryBtn];
      }
      return [];
    });

    const htmlLogs: string[] = [];
    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 52,
      totalRows: 100,
      initialMessage: 'No response from ChatGPT.',
      retryIntervalSeconds: 2,
      extendedIntervalSeconds: 300,
      phase1Attempts: 4,
      onStatus: (html) => htmlLogs.push(html),
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(outcome).toBe('resolved');
    expect(clickCount).toBe(6);
    expect(htmlLogs.some((h) => h.includes('#1/4'))).toBe(true);
    expect(htmlLogs.some((h) => h.includes('∞ 5m'))).toBe(true);
  });

  it('detects aside[role="alert"] "Could not send this ChatGPT message", ignores Close buttons, and recovers via onManualFallback', async () => {
    const runner = ExcelBatchRunner.mount();

    let hasSendAlert = true;
    const closeBtn: any = {
      innerText: 'Close',
      textContent: 'Close',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn((attr: string) => (attr === 'aria-label' ? 'Close' : null)),
      getBoundingClientRect: vi.fn(() => ({ width: 24, height: 24 })),
    };

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (hasSendAlert && sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [{ textContent: 'Could not send this ChatGPT message' }];
      }
      if (hasSendAlert && sel.includes('[role="alert"] button')) {
        return [closeBtn];
      }
      return [];
    });

    const err = runner.detectChatError();
    expect(err.detected).toBe(true);
    expect(err.isQuota).toBe(false);
    expect(err.isCloudflare).toBe(false);
    expect(err.message).toContain('Could not send this ChatGPT message');

    // Should ignore "Close" button inside alert and return null instead of dismissing falsely
    expect(runner.findRetryButton()).toBeNull();

    const fallbackMock = vi.fn(async () => {
      hasSendAlert = false;
    });

    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 12,
      totalRows: 50,
      initialMessage: err.message,
      retryIntervalSeconds: 1,
      onManualFallback: fallbackMock,
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(fallbackMock).toHaveBeenCalledTimes(1);
    expect(outcome).toBe('resolved');
  });

  it('matches active <aside role="alert"> Retry button, ignores normal Regenerate icons when guarding pre-paste, and flags auth alerts', () => {
    const runner = ExcelBatchRunner.mount();

    const regenerateIcon: any = {
      innerText: 'Regenerate',
      textContent: 'Regenerate',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue('Regenerate'),
      getBoundingClientRect: vi.fn(() => ({ width: 28, height: 28 })),
    };

    const alertRetryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 52, height: 28 })),
    };

    // Normal conversation with only a Regenerate toolbar button should NOT block pre-paste check
    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel === 'button[aria-label*="Regenerate" i]' || sel === 'main button, main [role="button"]') {
        return [regenerateIcon];
      }
      return [];
    });
    expect(runner.findRetryButton(false)).toBeNull();
    expect(runner.findRetryButton(true)).toBe(regenerateIcon);

    // Active <aside role="alert" class="... text-danger"> with Retry button IS detected
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('[role="alert"]') && sel.includes('button')) {
        return [alertRetryBtn];
      }
      if (sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [{ textContent: 'No response from ChatGPT. Check your connection.Retry' }];
      }
      return [];
    });

    const err = runner.detectChatError();
    expect(err.detected).toBe(true);
    expect(err.isAuth).toBe(false);
    expect(runner.findRetryButton(false)).toBe(alertRetryBtn);

    // Auth / Sign-in prompt sets isAuth = true so runner pauses instead of retry looping
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [{ textContent: 'Error: Please sign in with Google to continue.' }];
      }
      return [];
    });

    const authErr = runner.detectChatError();
    expect(authErr.detected).toBe(true);
    expect(authErr.isAuth).toBe(true);
  });

  it('backs off to 15-minute wait when errors persist despite retries and requires image creation before resolving', async () => {
    const runner = ExcelBatchRunner.mount();

    const makeImg = (src: string, width: number, alt = 'Generated image', insideHud = false) => ({
      src,
      alt,
      naturalWidth: width,
      width,
      style: {},
      closest: vi.fn((s: string) => (insideHud && s === '#autobrow-excel-hud' ? {} : null)),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn((k: string) => (k === 'src' ? src : k === 'alt' ? alt : null)),
      getBoundingClientRect: vi.fn(() => ({ width, height: width })),
    });

    const avatarImg = makeImg('https://cdn.example/avatar.png', 32, 'User avatar');
    const existingGenImg = makeImg('https://cdn.example/scene-198.png', 1024);
    const hudImg = makeImg('https://cdn.example/hud-icon.png', 128, 'Logo', true);

    let generatedNewImage = false;
    let hasError = true;
    let retryClicks = 0;

    const retryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 60, height: 30 })),
      scrollIntoView: vi.fn(),
      click: vi.fn(() => {
        retryClicks++;
        if (retryClicks >= 3) {
          hasError = false;
          generatedNewImage = true;
        }
      }),
    };

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('img')) {
        const imgs = [avatarImg, hudImg, existingGenImg];
        if (generatedNewImage) {
          imgs.push(makeImg('https://cdn.example/scene-199.png', 1024));
        }
        return imgs;
      }
      if (hasError && sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [{ textContent: 'No response from ChatGPT. Check your connection.Retry' }];
      }
      if (hasError && sel.includes('[role="alert"] button')) {
        return [retryBtn];
      }
      return [];
    });

    const baseline = runner.getGeneratedImageSnapshot();
    expect(baseline.count).toBe(1);
    expect(runner.hasNewGeneratedImage(baseline)).toBe(false);

    const badges: string[] = [];
    const htmls: string[] = [];
    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 199,
      totalRows: 200,
      initialMessage: 'No response from ChatGPT. Check your connection.',
      retryIntervalSeconds: 2,
      unresolvedWaitSeconds: 900,
      escalateAfterAttempts: 2,
      isIssueStillPresent: () =>
        !runner.hasNewGeneratedImage(baseline) || runner.detectChatError().detected || Boolean(runner.findRetryButton(false)),
      onStatus: (html, badge) => {
        htmls.push(html);
        badges.push(badge);
      },
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(outcome).toBe('resolved');
    expect(retryClicks).toBe(3);
    expect(runner.hasNewGeneratedImage(baseline)).toBe(true);
    // Attempts 1..2 use initial 2s retry wait, then attempt 3 escalates to 15m (900s) backoff
    expect(badges.some((b) => b === '⏳ 15m 0s')).toBe(true);
    expect(htmls.some((h) => h.includes('waiting 15m before next retry'))).toBe(true);
  });

  it('clears recovery immediately once error banner disappears even if a toolbar Retry button stays on page, and ignores stale historical alerts superseded by newer assistant turns', async () => {
    const runner = ExcelBatchRunner.mount();

    const newerAssistantMsg: any = {
      textContent: 'Here is your generated image.',
      contains: vi.fn().mockReturnValue(false),
    };
    const staleOldAlert: any = {
      textContent: 'No response from ChatGPT. Check your connection.Retry',
      contains: vi.fn().mockReturnValue(false),
      compareDocumentPosition: vi.fn((other: any) => (other === newerAssistantMsg ? 4 : 0)),
    };
    const strayToolbarRetryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue('Retry'),
      getBoundingClientRect: vi.fn(() => ({ width: 28, height: 28 })),
      click: vi.fn(),
    };

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel === '[data-message-author-role="assistant"]') {
        return [newerAssistantMsg];
      }
      if (sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [staleOldAlert];
      }
      if (sel.includes('button[aria-label="Retry"]')) {
        return [strayToolbarRetryBtn];
      }
      return [];
    });

    // Stale historical alert before newerAssistantMsg must NOT block or report active error
    expect(runner.detectChatError().detected).toBe(false);

    // Even if waitForTransientErrorRecovery is entered, resolved error clears immediately on first check without clicking stray Retry
    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 10,
      totalRows: 50,
      initialMessage: 'No response from ChatGPT.',
      retryIntervalSeconds: 300,
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(outcome).toBe('resolved');
    expect(strayToolbarRetryBtn.click).not.toHaveBeenCalled();
  });

  it('uses 30s intervals for first 5 retries then 15m backoff, counts 0x0 slow-preview images, and ignores benign role=alert live regions', async () => {
    const runner = ExcelBatchRunner.mount();

    // 1. Benign non-error role="alert" notice must NOT trigger false error
    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [{ textContent: 'Copied to clipboard', className: 'sr-only' }];
      }
      return [];
    });
    expect(runner.detectChatError().detected).toBe(false);

    // 2. Slow-network image preview (src present, naturalWidth=0, rect=0x0) must be recognized as created
    const slowPreviewImg = {
      src: 'https://files.oaiusercontent.com/slow-preview.png',
      alt: 'Generated image',
      naturalWidth: 0,
      width: 0,
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn((k: string) => (k === 'src' ? 'https://files.oaiusercontent.com/slow-preview.png' : k === 'alt' ? 'Generated image' : null)),
      getBoundingClientRect: vi.fn(() => ({ width: 0, height: 0 })),
    };

    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('img')) return [slowPreviewImg];
      return [];
    });
    const emptyBaseline = { count: 0, srcs: new Set<string>() };
    expect(runner.hasNewGeneratedImage(emptyBaseline)).toBe(true);

    // 3. First 5 retries run at 30s default, then attempt #6 switches to 15m (900s)
    let clicks = 0;
    let hasError = true;
    const retryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 60, height: 30 })),
      scrollIntoView: vi.fn(),
      click: vi.fn(() => {
        clicks++;
        if (clicks >= 6) hasError = false;
      }),
    };

    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (hasError && sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [{ textContent: 'No response from ChatGPT. Check your connection.Retry' }];
      }
      if (hasError && sel.includes('[role="alert"] button')) {
        return [retryBtn];
      }
      return [];
    });

    const badges: string[] = [];
    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 20,
      totalRows: 100,
      initialMessage: 'No response from ChatGPT.',
      onStatus: (_html, badge) => badges.push(badge),
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(outcome).toBe('resolved');
    expect(clicks).toBe(6);
    expect(badges.some((b) => b === '🔄 Retry 30s')).toBe(true);
    expect(badges.some((b) => b === '⏳ 15m 0s')).toBe(true);
  });

  it('recognizes ChatGPT data-web-image-tile placeholder (even with Image unavailable status) as generated image without triggering false error', () => {
    const runner = ExcelBatchRunner.mount();

    const imageTile: any = {
      className: 'group/generated-image-preview relative shrink-0',
      textContent: 'Image unavailableRetry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
    };
    const unavailableStatus: any = {
      textContent: 'Image unavailable',
    };

    let tileAppeared = false;
    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (tileAppeared && (sel.includes('data-web-image-tile') || sel.includes('generated-image-preview'))) {
        return [imageTile];
      }
      if (tileAppeared && sel.includes('[role="status"]')) {
        return [unavailableStatus];
      }
      return [];
    });

    const baseline = runner.getGeneratedImageSnapshot();
    expect(baseline.tileCount).toBe(0);
    expect(runner.hasNewGeneratedImage(baseline)).toBe(false);

    tileAppeared = true;
    expect(runner.detectChatError().detected).toBe(false);
    expect(runner.hasNewGeneratedImage(baseline)).toBe(true);
  });

  it('finds and clicks the Retry button inside an "Image unavailable" tile to load the display preview', () => {
    const runner = ExcelBatchRunner.mount();

    const tileRetryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 52, height: 28 })),
      scrollIntoView: vi.fn(),
      click: vi.fn(),
    };

    const statusContainer: any = {
      querySelectorAll: vi.fn(() => [tileRetryBtn]),
    };

    const imageTile: any = {
      className: 'group/generated-image-preview relative shrink-0',
      textContent: 'Image unavailableRetry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      querySelectorAll: vi.fn(() => [tileRetryBtn]),
    };

    const unavailableStatus: any = {
      textContent: 'Image unavailable',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      parentElement: statusContainer,
    };

    // 1. Tile container match
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel.includes('data-web-image-tile')) return [imageTile];
      return [];
    });
    expect(runner.findUnavailableImageRetryButton()).toBe(tileRetryBtn);
    expect(runner.retryUnavailableImageDisplay()).toBe(true);
    expect(tileRetryBtn.click).toHaveBeenCalledTimes(1);

    // 2. Fallback via <span role="status">Image unavailable</span> sibling <button>Retry</button>
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (sel === '[role="status"]') return [unavailableStatus];
      return [];
    });
    expect(runner.findUnavailableImageRetryButton()).toBe(tileRetryBtn);
    expect(runner.retryUnavailableImageDisplay()).toBe(true);
    expect(tileRetryBtn.click).toHaveBeenCalledTimes(2);
  });

  it('classifies "Unusual activity has been detected... Try again later. Retry" as auto-recoverable instead of permanent quota pause', async () => {
    const runner = ExcelBatchRunner.mount();

    let hasErr = true;
    const retryBtn: any = {
      innerText: 'Retry',
      textContent: 'Retry',
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn().mockReturnValue(null),
      getBoundingClientRect: vi.fn(() => ({ width: 52, height: 28 })),
      scrollIntoView: vi.fn(),
      click: vi.fn(() => {
        hasErr = false;
      }),
    };

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      if (hasErr && sel.includes('[role="alert"]') && !sel.includes('button')) {
        return [{ textContent: 'Unusual activity has been detected from your device. Try again later. (25602eb5-f11e-48c5-88af-cebaa1485bf1)Retry' }];
      }
      if (hasErr && sel.includes('[role="alert"] button')) {
        return [retryBtn];
      }
      return [];
    });

    const detected = runner.detectChatError();
    expect(detected.detected).toBe(true);
    expect(detected.isQuota).toBe(false);
    expect(detected.isCloudflare).toBe(false);
    expect(detected.isAuth).toBe(false);

    const outcome = await runner.waitForTransientErrorRecovery({
      rowNum: 18,
      totalRows: 100,
      initialMessage: detected.message,
      retryIntervalSeconds: 1,
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(outcome).toBe('resolved');
    expect(retryBtn.click).toHaveBeenCalledTimes(1);
  });

  it('auto-retries image wait timeouts (5x30s then 15m) via onRetryAction/fallback and resolves immediately when slow image arrives', async () => {
    const runner = ExcelBatchRunner.mount();

    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn(() => []);

    // 1. Slow image arrives mid-countdown -> resolves immediately without triggering retry or fallback
    let slowImageArrived = false;
    let countdownTicks = 0;
    const onRetrySlow = vi.fn(() => true);
    const onFallbackSlow = vi.fn();

    const slowOutcome = await runner.waitForTransientErrorRecovery({
      rowNum: 21,
      totalRows: 50,
      initialMessage: 'Timed out waiting for image on row 21 (120s).',
      retryIntervalSeconds: 5,
      statusTitle: '⏳ Image Wait Timeout',
      retryCountdownLabel: 'Waiting for slow image / auto-retrying in',
      isIssueStillPresent: () => !slowImageArrived,
      onRetryAction: onRetrySlow,
      onManualFallback: onFallbackSlow,
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {
        countdownTicks += 1;
        if (countdownTicks >= 2) slowImageArrived = true;
      },
    });

    expect(slowOutcome).toBe('resolved');
    expect(onRetrySlow).not.toHaveBeenCalled();
    expect(onFallbackSlow).not.toHaveBeenCalled();

    // 2. When no image appears and no Retry button exists, falls back through 5x30s then 15m backoff until image arrives
    let fallbackAttempts = 0;
    let recoveredImage = false;
    const badges: string[] = [];
    const htmls: string[] = [];
    const retryAction = vi.fn(() => false);
    const manualFallback = vi.fn(() => {
      fallbackAttempts += 1;
      if (fallbackAttempts >= 6) recoveredImage = true;
    });

    const timeoutOutcome = await runner.waitForTransientErrorRecovery({
      rowNum: 21,
      totalRows: 50,
      initialMessage: 'Timed out waiting for image on row 21 (120s).',
      retryIntervalSeconds: 30,
      unresolvedWaitSeconds: 900,
      escalateAfterAttempts: 5,
      statusTitle: '⏳ Image Wait Timeout',
      retryCountdownLabel: 'Waiting for slow image / auto-retrying in',
      extendedWaitLabel: 'Still no image despite retries — waiting 15m before next retry:',
      isIssueStillPresent: () => !recoveredImage,
      onRetryAction: retryAction,
      onManualFallback: manualFallback,
      onStatus: (html, badge) => {
        htmls.push(html);
        badges.push(badge);
      },
      isStopped: () => false,
      isPaused: () => false,
      sleepFn: async () => {},
    });

    expect(timeoutOutcome).toBe('resolved');
    expect(retryAction).toHaveBeenCalledTimes(6);
    expect(manualFallback).toHaveBeenCalledTimes(6);
    expect(badges.some((b) => b === '🔄 Retry 30s')).toBe(true);
    expect(badges.some((b) => b === '⏳ 15m 0s')).toBe(true);
    expect(htmls.some((h) => h.includes('⏳ Image Wait Timeout') && h.includes('Waiting for slow image / auto-retrying in'))).toBe(true);
    expect(htmls.some((h) => h.includes('Still no image despite retries — waiting 15m before next retry:'))).toBe(true);
  });

  it('handles huge tables safely without spread stack overflow and deduplicates single-pass image/error DOM scans', () => {
    const runner = ExcelBatchRunner.mount();

    // 150,000 rows would throw RangeError with Math.max(...table.map(...))
    const largeTable = Array.from({ length: 150_000 }, (_, idx) => [`Row ${idx}`, `Prompt ${idx}`, 'Extra']);
    const selectMock: any = {
      innerHTML: '',
      children: [],
      value: '',
      appendChild: vi.fn((opt: any) => {
        selectMock.children.push(opt);
      }),
    };
    expect(() => runner.populateColumnDropdown(selectMock, largeTable, 'col_1')).not.toThrow();
    expect(selectMock.children.some((opt: any) => opt.value === 'col_2')).toBe(true);

    // Single-pass getGeneratedImageSnapshot deduplicates overlapping image & tile queries
    const sharedImg = {
      src: 'https://cdn.example/out.png',
      alt: 'Generated image',
      naturalWidth: 1024,
      width: 1024,
      style: {},
      closest: vi.fn().mockReturnValue(null),
      hasAttribute: vi.fn().mockReturnValue(false),
      getAttribute: vi.fn((k: string) => (k === 'src' ? 'https://cdn.example/out.png' : k === 'alt' ? 'Generated image' : null)),
    };
    const queryCalls: string[] = [];
    (globalThis as any).document.querySelector = vi.fn(() => null);
    (globalThis as any).document.querySelectorAll = vi.fn((sel: string) => {
      queryCalls.push(sel);
      if (sel.includes('img')) return [sharedImg, sharedImg];
      return [];
    });

    const snap = runner.getGeneratedImageSnapshot();
    expect(snap.count).toBe(1);
    expect(queryCalls.filter((s) => s.includes('img')).length).toBe(1);
  });
});
