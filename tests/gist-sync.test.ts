import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GistSyncEngine, DEFAULT_GIST_SYNC_CONFIG } from '../src/utils/automation-modules/gist-sync';
import { storage } from '../src/utils/storage';
import { ExcelBatchRunner } from '../src/utils/automation-modules/excel-runner';

describe('GitHub Private Gist Cloud Sync Engine', () => {
  let originalFetch: any;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('persists and retrieves Gist sync configuration', async () => {
    await GistSyncEngine.saveConfig({
      enabled: true,
      token: 'ghp_sampleSecretToken1234567890',
      gistId: 'gist_abc123',
      autoSync: true,
      username: 'testdev',
    });

    const config = await GistSyncEngine.getConfig();
    expect(config.enabled).toBe(true);
    expect(config.token).toBe('ghp_sampleSecretToken1234567890');
    expect(config.gistId).toBe('gist_abc123');
    expect(config.autoSync).toBe(true);
    expect(config.username).toBe('testdev');
  });

  it('validates a GitHub Personal Access Token via user API endpoint', async () => {
    // 1. Valid token
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: (h: string) => (h === 'x-oauth-scopes' ? 'gist, repo' : null),
      },
      json: async () => ({
        login: 'automation_wizard',
        avatar_url: 'https://github.com/images/error/octocat_happy.gif',
      }),
    });

    const validRes = await GistSyncEngine.testToken('ghp_valid_token');
    expect(validRes.success).toBe(true);
    expect(validRes.username).toBe('automation_wizard');
    expect(validRes.hasGistScope).toBe(true);

    // 2. Expired / Invalid token
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => null },
    });

    const invalidRes = await GistSyncEngine.testToken('ghp_bad_token');
    expect(invalidRes.success).toBe(false);
    expect(invalidRes.error).toContain('Invalid or expired');
  });

  it('builds full backup payload with workflows and human-readable Markdown manifest', async () => {
    await storage.set('autobrow_workflows', [
      { id: 'wf_test_1', name: 'Sample Workflow', steps: [] },
    ]);
    const { backupData, markdownManifest } = await GistSyncEngine.buildBackupPayload();

    expect(backupData).toBeDefined();
    expect(backupData.app).toBe('Autobrow');
    expect(Array.isArray(backupData.scripts)).toBe(true);
    expect(Array.isArray(backupData.workflows)).toBe(true);
    expect(backupData.workflows[0]?.id).toBe('wf_test_1');
    expect(markdownManifest).toContain('# 🤖 Autobrow Cloud Sync Backup');
    expect(markdownManifest).toContain('Installed Userscripts');
  });

  it('pushes backup payload to GitHub Gist (creates new Gist if ID is empty)', async () => {
    let capturedMethod = '';
    let capturedBody: any = null;

    globalThis.fetch = vi.fn().mockImplementation(async (url: string, init: any) => {
      capturedMethod = init?.method;
      capturedBody = JSON.parse(init?.body || '{}');
      return {
        ok: true,
        status: 201,
        json: async () => ({
          id: 'new_gist_id_999',
          html_url: 'https://gist.github.com/automation_wizard/new_gist_id_999',
        }),
      };
    });

    const pushRes = await GistSyncEngine.pushToGist({
      token: 'ghp_test_token',
      gistId: '', // Empty triggers POST to create a new Gist
    });

    expect(pushRes.success).toBe(true);
    expect(pushRes.gistId).toBe('new_gist_id_999');
    expect(capturedMethod).toBe('POST');
    expect(capturedBody.public).toBe(false); // Must be a Private Gist
    expect(capturedBody.files['autobrow_backup.json']).toBeDefined();
    expect(capturedBody.files['README.md']).toBeDefined();

    // Now test PATCH when updating an existing Gist
    globalThis.fetch = vi.fn().mockImplementation(async (url: string, init: any) => {
      capturedMethod = init?.method;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'existing_gist_id',
          html_url: 'https://gist.github.com/existing_gist_id',
        }),
      };
    });

    const patchRes = await GistSyncEngine.pushToGist({
      token: 'ghp_test_token',
      gistId: 'existing_gist_id',
    });

    expect(patchRes.success).toBe(true);
    expect(capturedMethod).toBe('PATCH');
  });

  it('pulls backup from Gist and restores scripts, CV profiles, and batch tasks', async () => {
    const mockBackupJson = JSON.stringify({
      app: 'Autobrow',
      version: '1.0.0',
      timestamp: Date.now(),
      scripts: [
        {
          id: 'cloud_script_1',
          name: 'Cloud Restored Script',
          code: '// ==UserScript==\n// @name Cloud Restored Script\n// ==/UserScript==',
          enabled: true,
        },
      ],
      cvProfiles: [
        {
          id: 'cloud_cv_1',
          name: 'Cloud Resume',
          personal: { fullName: 'Cloud User' },
        },
      ],
      batchTasks: {
        task_cloud_1: {
          id: 'task_cloud_1',
          name: 'Cloud Batch Task',
          fileName: 'prompts.xlsx',
          sheetName: 'Sheet1',
          rawTable: [['Prompt', 'Status'], ['Scene 1', 'Processed']],
          statusColIdx: 1,
          selectedMode: 'col_0',
          skipHeader: true,
          processedRows: [0],
          lastRowIndex: 0,
          totalRows: 1,
          completed: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
      workflows: [
        {
          id: 'cloud_wf_1',
          name: 'Cloud Restored Workflow',
          steps: [{ id: 's1', type: 'sleep', delayMs: 100 }],
        },
      ],
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        id: 'gist_12345',
        files: {
          'autobrow_backup.json': {
            content: mockBackupJson,
          },
        },
      }),
    });

    const pullRes = await GistSyncEngine.pullFromGist({
      token: 'ghp_test_token',
      gistId: 'gist_12345',
    });

    expect(pullRes.success).toBe(true);
    expect(pullRes.restored?.scriptsCount).toBe(1);
    expect(pullRes.restored?.cvProfilesCount).toBe(1);
    expect(pullRes.restored?.tasksCount).toBe(1);

    // Verify stored in storage
    const allScripts = await storage.getScripts();
    const foundScript = allScripts.find((s) => s.id === 'cloud_script_1');
    expect(foundScript).toBeDefined();
    expect(foundScript?.name).toBe('Cloud Restored Script');

    const storedTasks = await ExcelBatchRunner.getStoredTasks();
    expect(storedTasks['task_cloud_1']).toBeDefined();

    const storedWorkflows = await storage.get<any[]>('autobrow_workflows', []);
    expect(storedWorkflows.some((w) => w.id === 'cloud_wf_1')).toBe(true);
  });
});
