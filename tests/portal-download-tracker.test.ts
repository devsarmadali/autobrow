import { describe, it, expect } from 'vitest';
import {
  BackgroundTabFocusGuard,
  extractPropertyIdFromUrl,
  getBaseFilename,
  PortalDownloadTracker,
} from '../src/utils/portal-download-tracker';

const BASE_TIME = 1_700_000_000_000;
const TAB_A_URL =
  'http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId=PROP_AAA&ishotel=false';
const TAB_B_URL =
  'http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId=PROP_BBB&ishotel=false';

describe('portal-download-tracker helpers', () => {
  it('extracts PropertyId case-insensitively and returns basename', () => {
    expect(extractPropertyIdFromUrl(TAB_A_URL)).toBe('PROP_AAA');
    expect(
      extractPropertyIdFromUrl('http://116.0.52.52:82/TaxReports/PaymentDetails?propertyid=XYZ%2B1')
    ).toBe('XYZ+1');
    expect(extractPropertyIdFromUrl('https://example.com/')).toBe('');
    expect(getBaseFilename('C:\\Users\\Zamma\\Downloads\\pt5_challan.pdf')).toBe(
      'pt5_challan.pdf'
    );
    expect(getBaseFilename('/tmp/downloads/report.pdf')).toBe('report.pdf');
  });
});

describe('PortalDownloadTracker', () => {
  it('rejects downloads when no PaymentDetails tab is armed', () => {
    const tracker = new PortalDownloadTracker();
    expect(
      tracker.matchCreatedDownload(
        {
          id: 1,
          url: 'http://116.0.52.52:82/reports/pt5.pdf',
          referrer: TAB_A_URL,
          filename: 'pt5.pdf',
          state: 'in_progress',
        },
        BASE_TIME
      )
    ).toBeNull();
  });

  it('strictly rejects unrelated origins even if filename looks like a PT5 challan PDF', () => {
    const tracker = new PortalDownloadTracker();
    tracker.armTab({ tabId: 10, tabUrl: TAB_A_URL, pin: '06230-111', now: BASE_TIME });
    tracker.markPdfReady(10, BASE_TIME + 500);

    expect(
      tracker.matchCreatedDownload(
        {
          id: 2,
          url: 'https://mail.google.com/mail/u/0/pt5_challan.pdf',
          referrer: 'https://mail.google.com/',
          filename: 'pt5_challan.pdf',
          state: 'in_progress',
        },
        BASE_TIME + 800
      )
    ).toBeNull();

    expect(
      tracker.matchCreatedDownload(
        {
          id: 3,
          url: 'https://drive.google.com/uc?id=123&name=pt10.pdf',
          filename: 'pt10_06230-111.pdf',
          state: 'complete',
        },
        BASE_TIME + 900
      )
    ).toBeNull();
  });

  it('routes downloads with exact portal referrer only to the matching armed tab', () => {
    const tracker = new PortalDownloadTracker();
    tracker.armTab({ tabId: 10, tabUrl: TAB_A_URL, pin: '06230-111', now: BASE_TIME });
    tracker.armTab({ tabId: 20, tabUrl: TAB_B_URL, pin: '06230-222', now: BASE_TIME });

    const match = tracker.matchCreatedDownload(
      {
        id: 101,
        url: 'http://116.0.52.52:82/pt10/download',
        referrer: TAB_B_URL,
        filename: 'C:\\Downloads\\challan.pdf',
        state: 'in_progress',
      },
      BASE_TIME + 1200
    );

    expect(match).toEqual({
      tabId: 20,
      downloadId: 101,
      state: 'started',
      filename: 'challan.pdf',
      url: 'http://116.0.52.52:82/pt10/download',
    });

    // Completion routes strictly to tab 20, never tab 10.
    const done = tracker.handleDownloadChanged({
      id: 101,
      filename: { current: 'C:\\Downloads\\challan_final.pdf' },
      state: { current: 'complete' },
    });
    expect(done).toEqual({
      tabId: 20,
      downloadId: 101,
      state: 'complete',
      filename: 'challan_final.pdf',
      url: 'http://116.0.52.52:82/pt10/download',
    });

    // Subsequent unrelated event for same download ID is ignored.
    expect(
      tracker.handleDownloadChanged({ id: 101, state: { current: 'complete' } })
    ).toBeNull();
  });

  it('matches portal URL / filename by PropertyId or PIN when referrer is absent', () => {
    const tracker = new PortalDownloadTracker();
    tracker.armTab({ tabId: 10, tabUrl: TAB_A_URL, pin: '06230-111', now: BASE_TIME });
    tracker.armTab({ tabId: 20, tabUrl: TAB_B_URL, pin: '06230-222', now: BASE_TIME });

    const match = tracker.matchCreatedDownload(
      {
        id: 102,
        url: 'http://116.0.52.52:82/reports/Pt10_report.aspx?id=1',
        filename: 'PT5_06230-111.pdf',
        state: 'complete',
      },
      BASE_TIME + 1000
    );

    expect(match?.tabId).toBe(10);
    expect(match?.state).toBe('complete');
  });

  it('correlates data:application/pdf without referrer strictly via pdfReadyAt and rejects ambiguous concurrent tabs', () => {
    const tracker = new PortalDownloadTracker();
    tracker.armTab({ tabId: 10, tabUrl: TAB_A_URL, pin: '06230-111', now: BASE_TIME });
    tracker.armTab({ tabId: 20, tabUrl: TAB_B_URL, pin: '06230-222', now: BASE_TIME });

    // Without pdfReadyAt, refuse data: PDF completely.
    expect(
      tracker.matchCreatedDownload(
        {
          id: 201,
          url: 'data:application/pdf;base64,JVBERi0xLjcg',
          filename: 'download.pdf',
          state: 'in_progress',
        },
        BASE_TIME + 1000
      )
    ).toBeNull();

    // Ambiguous concurrent tabs (pdfReadyAt within 500ms of each other) -> refuse to guess!
    tracker.markPdfReady(10, BASE_TIME + 2000);
    tracker.markPdfReady(20, BASE_TIME + 2400);
    expect(
      tracker.matchCreatedDownload(
        {
          id: 202,
          url: 'data:application/pdf;base64,JVBERi0xLjcg',
          filename: 'download.pdf',
          state: 'in_progress',
        },
        BASE_TIME + 2600
      )
    ).toBeNull();

    // Clear tab 10 so tab 20 is unambiguous, now correlates cleanly to tab 20 and strips base64 payload.
    tracker.clearTab(10);
    const matched = tracker.matchCreatedDownload(
      {
        id: 203,
        url: 'data:application/pdf;base64,JVBERi0xLjcgHUGE_PAYLOAD',
        filename: 'challan.pdf',
        state: 'in_progress',
      },
      BASE_TIME + 3000
    );
    expect(matched).toEqual({
      tabId: 20,
      downloadId: 203,
      state: 'started',
      filename: 'challan.pdf',
      url: 'data:application/pdf',
    });

    // Well-separated timestamps (>1500ms gap) resolve to the most recent pdfReadyAt tab.
    const tracker2 = new PortalDownloadTracker();
    tracker2.armTab({ tabId: 30, tabUrl: TAB_A_URL, now: BASE_TIME });
    tracker2.armTab({ tabId: 40, tabUrl: TAB_B_URL, now: BASE_TIME });
    tracker2.markPdfReady(30, BASE_TIME + 1000);
    tracker2.markPdfReady(40, BASE_TIME + 3000);
    expect(
      tracker2.matchCreatedDownload(
        {
          id: 204,
          url: 'data:application/pdf;base64,JVBERi0xLjcg',
          filename: 'new.pdf',
          state: 'complete',
        },
        BASE_TIME + 3400
      )?.tabId
    ).toBe(40);
  });

  it('prunes expired armed entries and ignores downloads after clearTab', () => {
    const tracker = new PortalDownloadTracker();
    tracker.armTab({ tabId: 10, tabUrl: TAB_A_URL, now: BASE_TIME });
    tracker.markPdfReady(10, BASE_TIME + 1000);
    tracker.clearTab(10);

    expect(
      tracker.matchCreatedDownload(
        {
          id: 301,
          url: 'data:application/pdf;base64,JVBERi0xLjcg',
          state: 'complete',
        },
        BASE_TIME + 1500
      )
    ).toBeNull();

    tracker.armTab({ tabId: 11, tabUrl: TAB_A_URL, now: BASE_TIME });
    expect(
      tracker.matchCreatedDownload(
        {
          id: 302,
          url: 'http://116.0.52.52:82/reports/pt5.pdf',
          referrer: TAB_A_URL,
          state: 'complete',
        },
        BASE_TIME + 125_000
      )
    ).toBeNull();
  });
});

describe('BackgroundTabFocusGuard', () => {
  it('restores the user-selected tab (not opener) when an automated background tab steals focus', () => {
    const guard = new BackgroundTabFocusGuard();
    guard.setAutomationRunning(1, true);
    guard.recordUserActiveTab(100, 5, BASE_TIME); // User is reading unrelated Tab 5

    // Background automation tab 1 opens Tab 99 and the portal tries to focus it.
    expect(
      guard.onTabCreated(
        { id: 99, windowId: 100, openerTabId: 1, active: true },
        BASE_TIME + 100
      )
    ).toEqual({ restoreTabId: 5 });

    // Chrome also fires onActivated for suppressed Tab 99 -> still restores Tab 5 without overwriting userActiveTabByWindow.
    expect(guard.onTabActivated(100, 99, BASE_TIME + 150)).toEqual({ restoreTabId: 5 });

    // User manually clicks Tab 7 -> accepted as the new user active tab!
    expect(guard.onTabActivated(100, 7, BASE_TIME + 300)).toBeNull();

    // Next popup opened by Tab 1 restores Tab 7 (the user's newly focused tab).
    expect(
      guard.onTabCreated(
        { id: 100, windowId: 100, openerTabId: 1, active: true },
        BASE_TIME + 400
      )
    ).toEqual({ restoreTabId: 7 });
  });

  it('does not interfere with manual tabs opened when automation is idle or after tab removal', () => {
    const guard = new BackgroundTabFocusGuard();
    guard.recordUserActiveTab(100, 2, BASE_TIME);
    expect(
      guard.onTabCreated(
        { id: 50, windowId: 100, openerTabId: 2, active: true },
        BASE_TIME + 50
      )
    ).toBeNull();

    guard.setAutomationRunning(2, true);
    guard.onTabRemoved(2);
    expect(
      guard.onTabCreated(
        { id: 51, windowId: 100, openerTabId: 2, active: true },
        BASE_TIME + 100
      )
    ).toBeNull();
  });
});
