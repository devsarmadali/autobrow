import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GoogleDriveSyncEngine } from '../src/utils/automation-modules/google-drive-sync';
import { storage } from '../src/utils/storage';
import { getStoredExcelTasks, setStoredExcelTasks } from '../src/utils/excel-task-storage';

describe('GoogleDriveSyncEngine (Google Sign-In & Private Drive AppData Sync)', () => {
  const originalFetch = globalThis.fetch;
  const originalChrome = (globalThis as any).chrome;

  beforeEach(async () => {
    await storage.remove(GoogleDriveSyncEngine.STORAGE_KEY);
    await storage.remove('autobrow_scripts');
    await storage.remove('autobrow_deleted_script_ids');
    await storage.remove('autobrow_settings');
    await storage.remove('autobrow_workflows');
    await storage.remove('autobrow_migration_v13_done');
    await storage.remove('autobrow_hipt_bulk_state_v1');
    await storage.remove('autobrow_hipt_completed_ledger_v1');
    await storage.remove('autobrow_hipt_arrear_ledger_v1');
    await storage.remove('autobrow_logs');
    await storage.remove('autobrow_datasets');
    await setStoredExcelTasks({});
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as any).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('parses OAuth callback URLs and enforces CSRF state matching', () => {
    const validCallback =
      'https://abcdefg.chromiumapp.org/google#access_token=ya29.mock_token_123&token_type=Bearer&expires_in=3599&state=secure_state_42';
    const parsed = GoogleDriveSyncEngine.parseAuthCallbackUrl(validCallback, 'secure_state_42');
    expect(parsed.accessToken).toBe('ya29.mock_token_123');
    expect(parsed.expiresInSec).toBe(3599);

    expect(() =>
      GoogleDriveSyncEngine.parseAuthCallbackUrl(validCallback, 'wrong_state')
    ).toThrow(/state mismatch/i);

    expect(() =>
      GoogleDriveSyncEngine.parseAuthCallbackUrl(
        'https://abcdefg.chromiumapp.org/google#error=access_denied',
        'secure_state_42'
      )
    ).toThrow(/access_denied/i);
  });

  it('hydrates scripts, settings, workflows, and Excel tasks onto a new PC on signInAndSync', async () => {
    // Mock chrome.identity.launchWebAuthFlow
    (globalThis as any).chrome = {
      runtime: { id: 'testextid123', sendMessage: vi.fn() },
      identity: {
        getRedirectURL: (path?: string) => `https://testextid123.chromiumapp.org/${path || ''}`,
        launchWebAuthFlow: ({ url }: { url: string }, cb: (responseUrl?: string) => void) => {
          const parsedAuth = new URL(url);
          const state = parsedAuth.searchParams.get('state');
          expect(parsedAuth.searchParams.get('scope')).toContain('drive.appdata');
          cb(
            `https://testextid123.chromiumapp.org/google#access_token=ya29.live_token&expires_in=3600&state=${state}`
          );
        },
      },
    };

    const remoteCloudPayload = {
      app: 'Autobrow' as const,
      schemaVersion: 1 as const,
      version: '1.4.0',
      timestamp: Date.now(),
      exportDate: new Date().toISOString(),
      accountEmail: 'alex@example.com',
      scripts: [
        {
          id: 'script_cloud_1',
          name: 'Cloud Synced Scraper',
          version: '1.2.0',
          matches: ['https://claude.ai/*'],
          includes: [],
          excludes: [],
          runAt: 'document-idle' as const,
          grants: [],
          enabled: true,
          createdAt: 1000,
          updatedAt: 5000,
          code: '// ==UserScript==\n// @name Cloud Synced Scraper\n// @match https://claude.ai/*\n// ==/UserScript==\nconsole.log("synced");',
        },
      ],
      deletedScriptIds: {
        script_deleted_on_pc1: 9000,
      },
      cvProfiles: [],
      settings: {
        showBadgeCount: true,
        developerModeNoticeDismissed: true,
        theme: 'dark' as const,
        logRetentionLimit: 200,
        excelBatchUrlPatterns: ['https://claude.ai/*', 'https://chatgpt.com/*'],
        excelBatchAutoMount: false,
        excelMaxRows: 500,
        enableStarterScripts: false,
      },
      batchTasks: {
        task_500: {
          id: 'task_500',
          name: 'Documentary_500.xlsx',
          fileName: 'Documentary_500.xlsx',
          sheetName: 'Sheet1',
          rawTable: [['Prompt'], ['Scene 1'], ['Scene 2']],
          statusColIdx: 1,
          selectedMode: 'col_0',
          skipHeader: true,
          processedRows: [0],
          lastRowIndex: 1,
          totalRows: 2,
          completed: false,
          createdAt: 1000,
          updatedAt: 6000,
        },
      },
      activeBatchTaskId: 'task_500',
      schedules: [],
      vault: [],
      workflows: [{ id: 'wf_cloud_1', name: 'Cloud Macro', steps: [], updatedAt: 4000 }],
      datasets: [],
    };

    // Seed a local script that was deleted on PC 1 + a brand-new local script on PC 2
    await storage.saveScriptsBulk(
      [
        {
          id: 'script_deleted_on_pc1',
          name: 'Old Deleted Script',
          version: '1.0.0',
          matches: ['*://example.com/*'],
          includes: [],
          excludes: [],
          runAt: 'document-idle',
          grants: [],
          enabled: true,
          createdAt: 1000,
          updatedAt: 2000,
          code: 'console.log("old");',
        },
        {
          id: 'script_local_pc2',
          name: 'PC2 Local Script',
          version: '1.0.0',
          matches: ['https://gemini.google.com/*'],
          includes: [],
          excludes: [],
          runAt: 'document-idle',
          grants: [],
          enabled: false,
          createdAt: 3000,
          updatedAt: 7000,
          code: 'console.log("pc2");',
        },
      ],
      { syncCloud: false, replaceAll: true }
    );

    let patchedPayload: any = null;

    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google-uid-99',
            email: 'alex@example.com',
            name: 'Alex Morgan',
            picture: 'https://lh3.googleusercontent.com/a/avatar',
          }),
          { status: 200 }
        );
      }
      if (url.includes('/drive/v3/files?spaces=appDataFolder')) {
        if (url.includes(encodeURIComponent(GoogleDriveSyncEngine.PROCESSING_DRIVE_FILE_NAME))) {
          return new Response(JSON.stringify({ files: [] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            files: [
              {
                id: 'drive_file_abc123',
                name: GoogleDriveSyncEngine.DRIVE_FILE_NAME,
                modifiedTime: '2026-11-28T11:00:00.000Z',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/drive/v3/files/drive_file_abc123?alt=media')) {
        return new Response(JSON.stringify(remoteCloudPayload), { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files/drive_file_abc123') && init?.method === 'PATCH') {
        patchedPayload = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            id: 'drive_file_abc123',
            modifiedTime: '2026-11-28T11:05:00.000Z',
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as any;

    const result = await GoogleDriveSyncEngine.signInAndSync({
      clientId: '123456-testclient.apps.googleusercontent.com',
    });

    expect(result.success).toBe(true);
    expect(result.action).toBe('pulled_and_merged');
    expect(result.user?.email).toBe('alex@example.com');

    // Verify settings hydrated from Google Account onto this PC
    const syncedSettings = await storage.getSettings();
    expect(syncedSettings.theme).toBe('dark');
    expect(syncedSettings.excelBatchUrlPatterns).toEqual([
      'https://claude.ai/*',
      'https://chatgpt.com/*',
    ]);

    // Verify cloud script + PC2 local script merged, and script deleted on PC1 was pruned!
    const allScripts = await storage.getScripts();
    expect(allScripts.some((s) => s.id === 'script_cloud_1')).toBe(true);
    expect(allScripts.some((s) => s.id === 'script_local_pc2')).toBe(true);
    expect(allScripts.some((s) => s.id === 'script_deleted_on_pc1')).toBe(false);

    // Verify Excel batch task hydrated
    const tasks = await getStoredExcelTasks();
    expect(tasks['task_500']?.fileName).toBe('Documentary_500.xlsx');

    // Verify unified merged snapshot was pushed back to Drive
    expect(patchedPayload).toBeTruthy();
    expect(patchedPayload.scripts.some((s: any) => s.id === 'script_local_pc2')).toBe(true);
  });

  it('initializes a brand-new appDataFolder file via multipart upload when signing in for the first time', async () => {
    (globalThis as any).chrome = {
      runtime: { id: 'testextid123', sendMessage: vi.fn() },
      identity: {
        getRedirectURL: () => 'https://testextid123.chromiumapp.org/google',
        launchWebAuthFlow: ({ url }: { url: string }, cb: (responseUrl?: string) => void) => {
          const state = new URL(url).searchParams.get('state');
          cb(`https://testextid123.chromiumapp.org/google#access_token=ya29.first_time&expires_in=3600&state=${state}`);
        },
      },
    };

    let multipartCreated = false;
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({ sub: 'u1', email: 'newuser@gmail.com', name: 'New User' }),
          { status: 200 }
        );
      }
      if (url.includes('/drive/v3/files?spaces=appDataFolder')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files?uploadType=multipart') && init?.method === 'POST') {
        multipartCreated = String(init.body).includes('appDataFolder');
        return new Response(
          JSON.stringify({ id: 'new_drive_file_1', modifiedTime: '2026-11-28T12:00:00.000Z' }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as any;

    const res = await GoogleDriveSyncEngine.signInAndSync({
      clientId: '999-new.apps.googleusercontent.com',
    });

    expect(res.success).toBe(true);
    expect(res.action).toBe('initialized_cloud');
    expect(multipartCreated).toBe(true);

    await GoogleDriveSyncEngine.signOut();
    const afterOut = await GoogleDriveSyncEngine.getConfig();
    expect(afterOut.signedIn).toBe(false);
    expect(afterOut.accessToken).toBeUndefined();
    expect(afterOut.clientId).toBe('999-new.apps.googleusercontent.com');
  });

  it('uses privately bundled default Client ID when no custom override exists and keeps getConfig().clientId empty', async () => {
    const bundledSpy = vi
      .spyOn(GoogleDriveSyncEngine, 'getBundledOAuthClientId')
      .mockReturnValue('bundled-client.apps.googleusercontent.com');

    expect(GoogleDriveSyncEngine.hasBundledClientId()).toBe(true);
    expect(GoogleDriveSyncEngine.getEffectiveClientId('', '')).toBe(
      'bundled-client.apps.googleusercontent.com'
    );
    expect(GoogleDriveSyncEngine.getEffectiveClientId('custom-id', '')).toBe('custom-id');

    const cfgBefore = await GoogleDriveSyncEngine.getConfig();
    expect(cfgBefore.clientId).toBe('');

    let capturedAuthUrl = '';
    (globalThis as any).chrome = {
      runtime: { id: 'testextid123', sendMessage: vi.fn() },
      identity: {
        getRedirectURL: () => 'https://testextid123.chromiumapp.org/google',
        launchWebAuthFlow: ({ url }: { url: string }, cb: (responseUrl?: string) => void) => {
          capturedAuthUrl = url;
          const state = new URL(url).searchParams.get('state');
          cb(`https://testextid123.chromiumapp.org/google#access_token=ya29.bundled_tok&expires_in=3600&state=${state}`);
        },
      },
    };

    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({ sub: 'u2', email: 'bundled@gmail.com', name: 'Bundled User' }),
          { status: 200 }
        );
      }
      if (url.includes('/drive/v3/files?spaces=appDataFolder')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files?uploadType=multipart') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ id: 'new_drive_file_2', modifiedTime: '2026-12-09T12:00:00.000Z' }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as any;

    const res = await GoogleDriveSyncEngine.signInAndSync();
    expect(res.success).toBe(true);
    expect(new URL(capturedAuthUrl).searchParams.get('client_id')).toBe(
      'bundled-client.apps.googleusercontent.com'
    );

    const cfgAfter = await GoogleDriveSyncEngine.getConfig();
    expect(cfgAfter.clientId).toBe('');
    bundledSpy.mockRestore();
  });

  it('deduplicates legacy built-in copies and preserves higher semantic versions during Drive smart_merge', async () => {
    const builtin = (await storage.getScripts()).find((s) => s.id === 'builtin-uipt-pt5-challan')!;

    // Scenario A: remote has stale legacy script_* v2.0.0 with newer updatedAt -> keep local v2.0.2, tombstone remote ID
    const remoteStalePayload: any = {
      app: 'Autobrow',
      schemaVersion: 1,
      version: '1.7.2',
      timestamp: Date.now(),
      exportDate: new Date().toISOString(),
      accountEmail: 'alex@example.com',
      scripts: [
        {
          ...builtin,
          id: 'script_remote_legacy_stale',
          namespace: 'http://tampermonkey.net/',
          version: '2.0.0',
          updatedAt: Date.now() + 50000,
          code: '// stale remote 2.0.0',
        },
      ],
      deletedScriptIds: {},
      cvProfiles: [],
      settings: {},
    };

    await GoogleDriveSyncEngine.applyCloudPayloadLocally(remoteStalePayload, 'smart_merge');
    const afterStale = await storage.getScripts();
    const staleMatches = afterStale.filter((s) => s.name === builtin.name);
    expect(staleMatches.length).toBe(1);
    expect(staleMatches[0].id).toBe('builtin-uipt-pt5-challan');
    expect(staleMatches[0].version).toBe(builtin.version);
    expect((await storage.getDeletedScriptIds())['script_remote_legacy_stale']).toBeTypeOf('number');

    // Scenario B: remote has refined v2.9.0 -> upgrades canonical builtin in-place
    const remoteRefinedPayload: any = {
      ...remoteStalePayload,
      scripts: [
        {
          ...builtin,
          id: 'script_remote_refined_290',
          namespace: 'Violentmonkey Scripts',
          version: '2.9.0',
          updatedAt: Date.now() + 60000,
          code: builtin.code.replace(builtin.version, '2.9.0'),
        },
      ],
    };

    await GoogleDriveSyncEngine.applyCloudPayloadLocally(remoteRefinedPayload, 'smart_merge');
    const afterRefined = await storage.getScripts();
    const refinedMatches = afterRefined.filter((s) => s.name === builtin.name);
    expect(refinedMatches.length).toBe(1);
    expect(refinedMatches[0].id).toBe('builtin-uipt-pt5-challan');
    expect(refinedMatches[0].version).toBe('2.9.0');
  });

  it('builds and compacts passive processing payloads while preserving ledgers, records, and resume state', async () => {
    const bigRows = Array.from({ length: 120 }, (_, i) => [
      `Row-${i}`,
      'X'.repeat(80),
    ]);
    await storage.set('autobrow_hipt_bulk_state_v1', {
      fileName: 'HIPT_Ready.xlsx',
      sheetNames: ['HIPT_Commercial'],
      activeSheet: 'HIPT_Commercial',
      rawTable: bigRows,
      records: [
        { id: 'r1', unitKey: 'V-9-1', status: 'pending', arrearStatus: 'pending', unit: { propertyNo: '1' } },
        { id: 'r2', unitKey: 'V-9-2', status: 'pending', arrearStatus: 'pending', unit: { propertyNo: '2' } },
      ],
      activeIndex: 0,
      updatedAt: 5000,
    });
    await storage.set('autobrow_hipt_completed_ledger_v1', {
      'V-9-1': { unitKey: 'V-9-1', propertyNo: '1', serialNo: '1', savedAt: 4000 },
    });
    await storage.set('autobrow_logs', [
      { id: 'log_1', scriptId: 's1', scriptName: 'S1', level: 'info', message: 'ok', timestamp: 1000, url: 'http://x' },
    ]);

    const payload = await GoogleDriveSyncEngine.buildProcessingPayload();
    expect(payload.kind).toBe('processing-files');
    expect(payload.hiptBulkState.records).toHaveLength(2);
    expect(payload.hiptCompletedLedger?.['V-9-1']).toBeDefined();

    // Force compaction with a small maxBytes threshold
    const compacted = GoogleDriveSyncEngine.serializeProcessingPayloadSafe(payload, 2048);
    expect(compacted.compacted).toBe(true);
    const parsed = JSON.parse(compacted.json);
    expect(parsed.hiptBulkState.rawTable).toEqual([]);
    expect(parsed.hiptBulkState.records).toHaveLength(2);
    expect(parsed.hiptCompletedLedger['V-9-1']).toBeDefined();
  });

  it('smart-merges processing files, reconciles HIPT ledgers, advances activeIndex, unions batchTasks rows, and guards sync loops', async () => {
    await setStoredExcelTasks({
      t1: {
        id: 't1',
        name: 'Batch.xlsx',
        fileName: 'Batch.xlsx',
        sheetName: 'Sheet1',
        rawTable: [['P'], ['A'], ['B'], ['C']],
        statusColIdx: 1,
        selectedMode: 'col_0',
        skipHeader: true,
        processedRows: [0],
        lastRowIndex: 1,
        totalRows: 3,
        completed: false,
        createdAt: 100,
        updatedAt: 1000,
      },
    });
    await storage.set('autobrow_hipt_completed_ledger_v1', {
      'V-9-1': { unitKey: 'V-9-1', propertyNo: '1', serialNo: '1', savedAt: 1000 },
    });
    await storage.set('autobrow_hipt_bulk_state_v1', {
      fileName: 'HIPT.xlsx',
      sheetNames: ['S1'],
      activeSheet: 'S1',
      rawTable: [['PIN'], ['V-9-1'], ['V-9-2'], ['V-9-3']],
      records: [
        { id: '1', unitKey: 'V-9-1', status: 'saved', arrearStatus: 'pending', unit: { propertyNo: '1' } },
        { id: '2', unitKey: 'V-9-2', status: 'pending', arrearStatus: 'pending', unit: { propertyNo: '2' } },
        { id: '3', unitKey: 'V-9-3', status: 'pending', arrearStatus: 'pending', unit: { propertyNo: '3' } },
      ],
      activeIndex: 1,
      updatedAt: 1000,
    });
    await storage.set('autobrow_logs', [
      { id: 'local_1', scriptId: 's', scriptName: 'S', level: 'info', message: 'L1', timestamp: 1000, url: 'http://x' },
    ]);

    expect(GoogleDriveSyncEngine.isApplyingRemotePayload()).toBe(false);
    const counts = await GoogleDriveSyncEngine.applyProcessingPayloadLocally(
      {
        batchTasks: {
          t1: {
            id: 't1',
            name: 'Batch.xlsx',
            fileName: 'Batch.xlsx',
            sheetName: 'Sheet1',
            rawTable: [['P'], ['A'], ['B'], ['C']],
            statusColIdx: 1,
            selectedMode: 'col_0',
            skipHeader: true,
            processedRows: [1],
            lastRowIndex: 2,
            totalRows: 3,
            completed: false,
            createdAt: 100,
            updatedAt: 2000,
          },
        },
        hiptCompletedLedger: {
          'V-9-2': { unitKey: 'V-9-2', systemPin: 'PH-2', propertyNo: '2', serialNo: '2', savedAt: 2000 },
        },
        hiptArrearLedger: {
          'V-9-1': { unitKey: 'V-9-1', systemPin: 'PH-1', propertyNo: '1', serialNo: '1', savedAt: 2500 },
        },
        hiptBulkState: {
          fileName: 'HIPT.xlsx',
          sheetNames: ['S1'],
          activeSheet: 'S1',
          rawTable: [], // simulate compacted remote state
          records: [
            { id: '1', unitKey: 'V-9-1', status: 'pending', arrearStatus: 'pending', unit: { propertyNo: '1' } },
            { id: '2', unitKey: 'V-9-2', status: 'pending', arrearStatus: 'pending', unit: { propertyNo: '2' } },
            { id: '3', unitKey: 'V-9-3', status: 'pending', arrearStatus: 'pending', unit: { propertyNo: '3' } },
          ],
          activeIndex: 0,
          updatedAt: 2000,
        },
        logs: [
          { id: 'remote_1', scriptId: 's', scriptName: 'S', level: 'info', message: 'R1', timestamp: 2000, url: 'http://x' },
          { id: 'local_1', scriptId: 's', scriptName: 'S', level: 'info', message: 'L1', timestamp: 1000, url: 'http://x' },
        ],
      },
      'smart_merge'
    );
    expect(GoogleDriveSyncEngine.isApplyingRemotePayload()).toBe(false);
    expect(counts.hiptRecordsCount).toBe(3);
    expect(counts.logsCount).toBe(2);

    const tasks = await getStoredExcelTasks();
    expect(tasks['t1'].processedRows).toEqual([0, 1]);
    expect(tasks['t1'].lastRowIndex).toBe(2);

    const bulk = await storage.get<any>('autobrow_hipt_bulk_state_v1', null);
    // Preserved local rawTable when remote was compacted!
    expect(bulk.rawTable).toHaveLength(4);
    // Both V-9-1 and V-9-2 reconciled to saved, V-9-1 arrear marked saved, activeIndex advanced to 2 (V-9-3)!
    expect(bulk.records[0].status).toBe('saved');
    expect(bulk.records[0].arrearStatus).toBe('saved');
    expect(bulk.records[1].status).toBe('saved');
    expect(bulk.records[1].unit.systemPin).toBe('PH-2');
    expect(bulk.records[2].status).toBe('pending');
    expect(bulk.activeIndex).toBe(2);

    const logs = await storage.getLogs();
    expect(logs.map((l) => l.id)).toEqual(['remote_1', 'local_1']);
  });

  it('recovers automatically from interaction_required on interactive push and reports actionable message when non-interactive', async () => {
    await GoogleDriveSyncEngine.saveConfig({
      signedIn: true,
      clientId: 'client-123.apps.googleusercontent.com',
      accessToken: 'expired_tok',
      tokenExpiresAt: Date.now() - 10_000,
      user: { sub: 'u9', email: 'user@example.com', name: 'Test User' },
      driveFileId: 'drive_f1',
      syncProcessingFiles: false,
    });

    const interactiveFlags: boolean[] = [];
    (globalThis as any).chrome = {
      runtime: { id: 'testextid123', sendMessage: vi.fn() },
      identity: {
        getRedirectURL: () => 'https://testextid123.chromiumapp.org/google',
        launchWebAuthFlow: (
          { url, interactive }: { url: string; interactive: boolean },
          cb: (responseUrl?: string) => void
        ) => {
          interactiveFlags.push(interactive);
          const state = new URL(url).searchParams.get('state');
          if (!interactive) {
            cb(`https://testextid123.chromiumapp.org/google#error=interaction_required&state=${state}`);
            return;
          }
          cb(
            `https://testextid123.chromiumapp.org/google#access_token=ya29.fresh_interactive&expires_in=3600&state=${state}`
          );
        },
      },
    };

    // Non-interactive refresh fails with clear actionable message
    await expect(GoogleDriveSyncEngine.getValidAccessToken(false, false)).rejects.toThrow(
      /interaction_required.*Reconnect Google/i
    );

    // Interactive push seamlessly falls back to interactive OAuth and succeeds
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      if (String(input).includes('/upload/drive/v3/files/drive_f1') && init?.method === 'PATCH') {
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer ya29.fresh_interactive');
        return new Response(
          JSON.stringify({ id: 'drive_f1', modifiedTime: '2026-12-24T17:00:00.000Z' }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as any;

    const pushRes = await GoogleDriveSyncEngine.pushToDrive({ interactive: true });
    expect(pushRes.success).toBe(true);
    expect(interactiveFlags).toEqual([false, false, true]);
  });

  it('creates accumulating semi-monthly ZIP script archives on the 1st and 15th even when unchanged', async () => {
    expect(GoogleDriveSyncEngine.getSemiMonthlyArchiveSlot(new Date(2026, 11, 1))).toBe('2026-12-01');
    expect(GoogleDriveSyncEngine.getSemiMonthlyArchiveSlot(new Date(2026, 11, 14))).toBe('2026-12-01');
    expect(GoogleDriveSyncEngine.getSemiMonthlyArchiveSlot(new Date(2026, 11, 15))).toBe('2026-12-15');
    expect(GoogleDriveSyncEngine.getSemiMonthlyArchiveSlot(new Date(2026, 11, 31))).toBe('2026-12-15');

    const nextFrom10 = GoogleDriveSyncEngine.getNextScriptArchiveDate(new Date(2026, 11, 10));
    expect(nextFrom10.getFullYear()).toBe(2026);
    expect(nextFrom10.getMonth()).toBe(11);
    expect(nextFrom10.getDate()).toBe(15);

    const nextFrom20 = GoogleDriveSyncEngine.getNextScriptArchiveDate(new Date(2026, 11, 20));
    expect(nextFrom20.getFullYear()).toBe(2027);
    expect(nextFrom20.getMonth()).toBe(0);
    expect(nextFrom20.getDate()).toBe(1);

    await GoogleDriveSyncEngine.saveConfig({
      signedIn: true,
      clientId: 'client-123.apps.googleusercontent.com',
      accessToken: 'ya29.valid_tok',
      tokenExpiresAt: Date.now() + 3600_000,
      user: { sub: 'u10', email: 'archive@example.com', name: 'Archive User' },
      autoScriptArchive: true,
    });

    await storage.saveScript({
      id: 'script_arch_1',
      name: 'My Archive Test Script',
      namespace: 'autobrow',
      version: '1.0.0',
      matches: ['https://example.com/*'],
      includes: [],
      excludes: [],
      runAt: 'document-idle',
      grants: ['none'],
      code: '// ==UserScript==\n// @name My Archive Test Script\n// ==/UserScript==\nconsole.log(1);',
      enabled: true,
      createdAt: 1000,
      updatedAt: 1000,
    });

    const uploadedFiles: Array<{ id: string; name: string; modifiedTime: string; size: string; isZip: boolean }> = [];
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/upload/drive/v3/files') && init?.method === 'POST') {
        const blob = init.body as Blob;
        const buf = new Uint8Array(await blob.arrayBuffer());
        const text = new TextDecoder().decode(buf);
        const nameMatch = text.match(/"name":"([^"]+)"/);
        const name = nameMatch ? nameMatch[1] : `unknown-${uploadedFiles.length}.zip`;
        // Verify PKZIP local file header magic bytes (PK\x03\x04) appear in the multipart payload
        let hasPk = false;
        for (let i = 0; i < buf.length - 3; i++) {
          if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
            hasPk = true;
            break;
          }
        }
        const entry = {
          id: `arch_${uploadedFiles.length + 1}`,
          name,
          modifiedTime: '2026-12-01T00:00:00.000Z',
          size: String(buf.length),
          isZip: hasPk,
        };
        uploadedFiles.push(entry);
        return new Response(JSON.stringify(entry), { status: 200 });
      }
      if (url.includes('/drive/v3/files?') && (!init?.method || init.method === 'GET')) {
        const decoded = decodeURIComponent(url);
        const matched = uploadedFiles.filter((f) => decoded.includes(f.name) || decoded.includes("contains 'autobrow-scripts-archive-'"));
        return new Response(JSON.stringify({ files: matched }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    }) as any;

    // 1st of month creates archive ZIP
    const run1 = await GoogleDriveSyncEngine.ensureScheduledScriptArchive(new Date(2026, 11, 1));
    expect(run1.archived).toBe(true);
    expect(run1.fileName).toBe('autobrow-scripts-archive-2026-12-01.zip');
    expect(uploadedFiles.length).toBe(1);
    expect(uploadedFiles[0].isZip).toBe(true);

    // Repeating inside same slot skips duplicate
    const run1Dup = await GoogleDriveSyncEngine.ensureScheduledScriptArchive(new Date(2026, 11, 10));
    expect(run1Dup.archived).toBe(false);
    expect(run1Dup.skipped).toBe(true);
    expect(uploadedFiles.length).toBe(1);

    // 15th of month creates a NEW accumulating ZIP even though scripts are unchanged
    const run2 = await GoogleDriveSyncEngine.ensureScheduledScriptArchive(new Date(2026, 11, 15));
    expect(run2.archived).toBe(true);
    expect(run2.fileName).toBe('autobrow-scripts-archive-2026-12-15.zip');
    expect(uploadedFiles.length).toBe(2);
    expect(uploadedFiles[1].isZip).toBe(true);

    const listed = await GoogleDriveSyncEngine.listScriptArchives();
    expect(listed.map((f) => f.name)).toEqual([
      'autobrow-scripts-archive-2026-12-01.zip',
      'autobrow-scripts-archive-2026-12-15.zip',
    ]);
  });

  it('syncs UIPT shared property sheet in processing payload, smart-merges row statuses, replaces on new upload, and honors removal tombstone', async () => {
    const baseSheet = {
      sheetId: 'uipt_sheet_100_abc',
      fileName: 'SearchPropertyRecords.xlsx',
      sheetName: 'Properties',
      uploadedAt: 1000,
      updatedAt: 2000,
      headers: ['Pin', 'Balance', 'Challan Issued Status', 'Calculate Tax Status', 'Challan Printed Status'],
      baseHeaders: ['Pin', 'Balance'],
      pinColumnName: 'Pin',
      balanceColumnName: 'Balance',
      hasBalanceColumn: true,
      rows: [
        {
          rowIndex: 0,
          pin: '06230-111',
          balance: 12634,
          challanIssuedStatus: 'Issued' as const,
          calculateTaxStatus: '' as const,
          challanPrintedStatus: '' as const,
          challanIssuedAt: 2000,
        },
        {
          rowIndex: 1,
          pin: '06230-222',
          balance: 5000,
          challanIssuedStatus: '' as const,
          calculateTaxStatus: '' as const,
          challanPrintedStatus: '' as const,
        },
      ],
      rawRows: [
        ['06230-111', 12634],
        ['06230-222', 5000],
      ],
    };

    await storage.set('autobrow_uipt_shared_sheet_v1', baseSheet);
    await storage.set('autobrow_uipt_shared_sheet_removed_at_v1', 0);

    const payload = await GoogleDriveSyncEngine.buildProcessingPayload();
    expect(payload.uiptSharedSheet?.sheetId).toBe('uipt_sheet_100_abc');

    // Same sheetId smart-merges Issued + Done + Printed
    await GoogleDriveSyncEngine.applyProcessingPayloadLocally(
      {
        uiptSharedSheet: {
          ...baseSheet,
          updatedAt: 3000,
          rows: [
            {
              ...baseSheet.rows[0],
              challanIssuedStatus: '',
              calculateTaxStatus: 'Done',
              calculateTaxAt: 3000,
            },
            {
              ...baseSheet.rows[1],
              challanIssuedStatus: 'Issued',
              challanIssuedAt: 3000,
              challanPrintedStatus: 'Printed',
              challanPrintedAt: 3000,
            },
          ],
        },
        uiptSharedSheetRemovedAt: 0,
      },
      'smart_merge'
    );

    const merged = await storage.get<any>('autobrow_uipt_shared_sheet_v1', null);
    expect(merged.rows[0].challanIssuedStatus).toBe('Issued');
    expect(merged.rows[0].calculateTaxStatus).toBe('Done');
    expect(merged.rows[1].challanIssuedStatus).toBe('Issued');
    expect(merged.rows[1].challanPrintedStatus).toBe('Printed');

    // Newer sheetId cleanly replaces the older file
    await GoogleDriveSyncEngine.applyProcessingPayloadLocally(
      {
        uiptSharedSheet: {
          ...baseSheet,
          sheetId: 'uipt_sheet_5000_xyz',
          fileName: 'NextCircle.xlsx',
          uploadedAt: 5000,
          updatedAt: 5000,
        },
        uiptSharedSheetRemovedAt: 0,
      },
      'smart_merge'
    );
    const replaced = await storage.get<any>('autobrow_uipt_shared_sheet_v1', null);
    expect(replaced.sheetId).toBe('uipt_sheet_5000_xyz');
    expect(replaced.fileName).toBe('NextCircle.xlsx');

    // Removal tombstone newer than uploadedAt clears sheet
    await GoogleDriveSyncEngine.applyProcessingPayloadLocally(
      {
        uiptSharedSheet: replaced,
        uiptSharedSheetRemovedAt: 9000,
      },
      'smart_merge'
    );
    expect(await storage.get<any>('autobrow_uipt_shared_sheet_v1', null)).toBeNull();
  });
});
