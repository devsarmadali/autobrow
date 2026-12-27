export const UIPT_PORTAL_ORIGIN = 'http://116.0.52.52:82';
export const UIPT_PAYMENT_DETAILS_PREFIX = `${UIPT_PORTAL_ORIGIN}/TaxReports/PaymentDetails`;

export const ARMED_ISSUANCE_TTL_MS = 120_000;
export const TRACKED_DOWNLOAD_TTL_MS = 5 * 60 * 1000;
export const PDF_READY_WINDOW_MS = 10_000;
export const PDF_READY_DISAMBIGUATION_GAP_MS = 1500;
export const SUPPRESSED_TAB_TTL_MS = 2000;

export interface ArmedPortalIssuance {
  tabId: number;
  tabUrl: string;
  propertyId: string;
  pin: string;
  armedAt: number;
  pdfReadyAt?: number;
  matchedDownloadId?: number;
}

export interface TrackedPortalDownload {
  tabId: number;
  url: string;
  filename: string;
  startedAt: number;
}

export interface PortalDownloadMatch {
  tabId: number;
  downloadId: number;
  state: 'started' | 'complete' | 'interrupted';
  filename: string;
  url: string;
}

export interface DownloadCreatedLike {
  id: number;
  url?: string;
  finalUrl?: string;
  referrer?: string;
  filename?: string;
  state?: string;
}

export interface DownloadChangedLike {
  id: number;
  filename?: { current?: string };
  state?: { current?: string };
}

export function extractPropertyIdFromUrl(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    for (const [key, value] of parsed.searchParams.entries()) {
      if (key.toLowerCase() === 'propertyid') {
        return value.trim();
      }
    }
  } catch {
    const match = raw.match(/[?&]propertyid=([^&#]+)/i);
    if (match) {
      try {
        return decodeURIComponent(match[1]).trim();
      } catch {
        return match[1].trim();
      }
    }
  }
  return '';
}

export function getBaseFilename(filePath?: string): string {
  return String(filePath || '').split(/[\\/]/).pop() || '';
}

/**
 * Strictly correlates browser download events to the exact armed PaymentDetails tab
 * that initiated challan issuance, preventing unrelated downloads or concurrent tabs
 * from triggering false-positive completion or premature tab closure.
 */
export class PortalDownloadTracker {
  private readonly armed = new Map<number, ArmedPortalIssuance>();
  private readonly trackedDownloads = new Map<number, TrackedPortalDownload>();

  public armTab(params: {
    tabId: number;
    tabUrl: string;
    pin?: string;
    now?: number;
  }): void {
    const now = params.now ?? Date.now();
    this.prune(now);

    // Clear any previous download mappings tied to this tab before re-arming.
    for (const [dlId, dl] of this.trackedDownloads) {
      if (dl.tabId === params.tabId) {
        this.trackedDownloads.delete(dlId);
      }
    }

    const tabUrl = String(params.tabUrl || '');
    this.armed.set(params.tabId, {
      tabId: params.tabId,
      tabUrl,
      propertyId: extractPropertyIdFromUrl(tabUrl),
      pin: String(params.pin || '').trim(),
      armedAt: now,
    });
  }

  public markPdfReady(tabId: number, now = Date.now()): void {
    this.prune(now);
    const entry = this.armed.get(tabId);
    if (!entry) return;
    entry.pdfReadyAt = now;
  }

  public clearTab(tabId: number): void {
    this.armed.delete(tabId);
    for (const [dlId, dl] of this.trackedDownloads) {
      if (dl.tabId === tabId) {
        this.trackedDownloads.delete(dlId);
      }
    }
  }

  public prune(now = Date.now()): void {
    for (const [tabId, entry] of this.armed) {
      if (now - entry.armedAt > ARMED_ISSUANCE_TTL_MS) {
        this.armed.delete(tabId);
      }
    }
    for (const [dlId, dl] of this.trackedDownloads) {
      if (now - dl.startedAt > TRACKED_DOWNLOAD_TTL_MS) {
        this.trackedDownloads.delete(dlId);
      }
    }
  }

  public matchCreatedDownload(
    item: DownloadCreatedLike,
    now = Date.now()
  ): PortalDownloadMatch | null {
    this.prune(now);
    if (this.armed.size === 0) return null;

    const url = String(item.url || '');
    const finalUrl = String(item.finalUrl || '');
    const effectiveUrl = finalUrl || url;
    const referrer = String(item.referrer || '');
    const filename = getBaseFilename(item.filename);

    const isPortalUrl = effectiveUrl.startsWith(`${UIPT_PORTAL_ORIGIN}/`);
    const isPortalBlob = /^blob:http:\/\/116\.0\.52\.52:82\//i.test(effectiveUrl);
    const isDataPdf = /^data:application\/pdf/i.test(effectiveUrl);
    const isPortalReferrer = referrer.startsWith(`${UIPT_PORTAL_ORIGIN}/`);

    // Strict origin gate: never match downloads from unrelated sites.
    if (!isPortalUrl && !isPortalBlob && !isDataPdf && !isPortalReferrer) {
      return null;
    }

    const eligible = Array.from(this.armed.values()).filter(
      (entry) =>
        entry.matchedDownloadId === undefined &&
        now >= entry.armedAt - 1000 &&
        now - entry.armedAt <= ARMED_ISSUANCE_TTL_MS
    );
    if (eligible.length === 0) return null;

    let selected: ArmedPortalIssuance | null = null;

    // Rule 1: Exact tab referrer match (exact URL or matching PropertyId).
    if (isPortalReferrer) {
      const refPropId = extractPropertyIdFromUrl(referrer);
      const refMatches = eligible.filter(
        (entry) =>
          entry.tabUrl === referrer ||
          (entry.propertyId !== '' && refPropId !== '' && entry.propertyId === refPropId)
      );
      if (refMatches.length === 1) {
        selected = refMatches[0];
      }
    }

    // Rule 2: Portal URL or filename containing the armed tab's PropertyId or PIN.
    if (!selected && isPortalUrl) {
      const idMatches = eligible.filter(
        (entry) =>
          (entry.propertyId !== '' && effectiveUrl.includes(entry.propertyId)) ||
          (entry.pin !== '' &&
            (effectiveUrl.includes(entry.pin) || filename.includes(entry.pin)))
      );
      if (idMatches.length === 1) {
        selected = idMatches[0];
      }
    }

    // Rule 3: data:/blob: PDF without referrer correlated strictly to a single pdfReadyAt window.
    if (!selected && (isDataPdf || isPortalBlob) && !referrer) {
      const readyCandidates = eligible
        .filter(
          (entry) =>
            typeof entry.pdfReadyAt === 'number' &&
            now >= entry.pdfReadyAt - 500 &&
            now - entry.pdfReadyAt <= PDF_READY_WINDOW_MS
        )
        .sort((a, b) => (b.pdfReadyAt ?? 0) - (a.pdfReadyAt ?? 0));

      if (readyCandidates.length === 1) {
        selected = readyCandidates[0];
      } else if (readyCandidates.length > 1) {
        const newest = readyCandidates[0].pdfReadyAt ?? 0;
        const second = readyCandidates[1].pdfReadyAt ?? 0;
        if (newest - second > PDF_READY_DISAMBIGUATION_GAP_MS) {
          selected = readyCandidates[0];
        } else {
          // Ambiguous concurrent downloads — refuse to guess.
          return null;
        }
      }
    }

    if (!selected) return null;

    selected.matchedDownloadId = item.id;
    const state: 'started' | 'complete' | 'interrupted' =
      item.state === 'complete'
        ? 'complete'
        : item.state === 'interrupted'
        ? 'interrupted'
        : 'started';
    const safeUrl = /^data:/i.test(effectiveUrl) ? 'data:application/pdf' : effectiveUrl;

    if (state === 'started') {
      this.trackedDownloads.set(item.id, {
        tabId: selected.tabId,
        url: safeUrl,
        filename,
        startedAt: now,
      });
    }

    return {
      tabId: selected.tabId,
      downloadId: item.id,
      state,
      filename,
      url: safeUrl,
    };
  }

  public handleDownloadChanged(delta: DownloadChangedLike): PortalDownloadMatch | null {
    const tracked = this.trackedDownloads.get(delta.id);
    if (!tracked) return null;

    if (delta.filename?.current) {
      tracked.filename = getBaseFilename(delta.filename.current);
    }

    const nextState = delta.state?.current;
    if (nextState === 'complete' || nextState === 'interrupted') {
      this.trackedDownloads.delete(delta.id);
      const entry = this.armed.get(tracked.tabId);
      if (entry && entry.matchedDownloadId === delta.id) {
        entry.matchedDownloadId = undefined;
      }
      return {
        tabId: tracked.tabId,
        downloadId: delta.id,
        state: nextState,
        filename: tracked.filename,
        url: tracked.url,
      };
    }

    return null;
  }
}

/**
 * Prevents tabs opened by running portal automation scripts from stealing focus
 * away from whichever tab the user has currently selected.
 */
export class BackgroundTabFocusGuard {
  private readonly activeAutomationTabs = new Set<number>();
  private readonly userActiveTabByWindow = new Map<number, number>();
  private readonly suppressedAutoTabIds = new Map<number, number>();

  public setAutomationRunning(tabId: number, running: boolean): void {
    if (running) {
      this.activeAutomationTabs.add(tabId);
    } else {
      this.activeAutomationTabs.delete(tabId);
    }
  }

  public recordUserActiveTab(windowId: number, tabId: number, now = Date.now()): void {
    this.pruneSuppressed(now);
    if (this.suppressedAutoTabIds.has(tabId)) return;
    this.userActiveTabByWindow.set(windowId, tabId);
  }

  public onTabCreated(
    tab: { id?: number; windowId?: number; openerTabId?: number; active?: boolean },
    now = Date.now()
  ): { restoreTabId: number } | null {
    this.pruneSuppressed(now);
    if (
      tab.id !== undefined &&
      tab.windowId !== undefined &&
      tab.openerTabId !== undefined &&
      this.activeAutomationTabs.has(tab.openerTabId) &&
      tab.active
    ) {
      this.suppressedAutoTabIds.set(tab.id, now + SUPPRESSED_TAB_TTL_MS);
      const restoreTabId = this.userActiveTabByWindow.get(tab.windowId) ?? tab.openerTabId;
      if (restoreTabId !== tab.id) {
        return { restoreTabId };
      }
    }
    return null;
  }

  public onTabActivated(
    windowId: number,
    tabId: number,
    now = Date.now()
  ): { restoreTabId: number } | null {
    this.pruneSuppressed(now);
    if (this.suppressedAutoTabIds.has(tabId)) {
      const restoreTabId = this.userActiveTabByWindow.get(windowId);
      if (restoreTabId !== undefined && restoreTabId !== tabId) {
        return { restoreTabId };
      }
      return null;
    }
    this.userActiveTabByWindow.set(windowId, tabId);
    return null;
  }

  public onTabRemoved(tabId: number): void {
    this.activeAutomationTabs.delete(tabId);
    this.suppressedAutoTabIds.delete(tabId);
    for (const [windowId, activeTabId] of this.userActiveTabByWindow) {
      if (activeTabId === tabId) {
        this.userActiveTabByWindow.delete(windowId);
      }
    }
  }

  private pruneSuppressed(now: number): void {
    for (const [tabId, expiresAt] of this.suppressedAutoTabIds) {
      if (expiresAt <= now) {
        this.suppressedAutoTabIds.delete(tabId);
      }
    }
  }
}
