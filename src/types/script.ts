export type RunAt = 'document-start' | 'document-body' | 'document-end' | 'document-idle';

export type ElementBlockScope = 'domain' | 'exact_url' | 'url_prefix' | 'all_sites';

export interface ElementBlockRule {
  id: string;
  selector: string;
  scope: ElementBlockScope;
  hostname: string;
  urlPattern: string;
  sourceUrl: string;
  label?: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ScriptMetadata {
  name: string;
  namespace?: string;
  version: string;
  description?: string;
  author?: string;
  matches: string[];
  includes: string[];
  excludes: string[];
  runAt: RunAt;
  grants: string[];
  connects?: string[];
  icon?: string;
  homepage?: string;
  downloadURL?: string;
  updateURL?: string;
  tags?: string[];
}

export interface UserScript extends ScriptMetadata {
  id: string;
  code: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  stateUpdatedAt?: number;
  lastExecutedAt?: number;
  executionCount?: number;
  sha256?: string;
  builtinUserModified?: boolean;
  macroWorkflowId?: string;
  recordedSteps?: any[];
}

export interface ScrapedDataset {
  id: string;
  name: string;
  sourceUrl?: string;
  columns: string[];
  records: Record<string, any>[];
  recordCount: number;
  createdAt: number;
  updatedAt: number;
  sizeBytes?: number;
}

export interface CVProfile {
  id: string;
  name: string;
  isDefault?: boolean;
  personal: {
    firstName: string;
    lastName: string;
    fullName: string;
    email: string;
    phone: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    linkedin: string;
    github: string;
    portfolio: string;
    summary: string;
  };
  experience: Array<{
    company: string;
    position: string;
    startDate: string;
    endDate: string;
    current: boolean;
    description: string;
  }>;
  education: Array<{
    institution: string;
    degree: string;
    field: string;
    graduationYear: string;
  }>;
  skills: string[];
  customFields: Record<string, string>;
}

export interface ScriptLog {
  id: string;
  scriptId: string;
  scriptName: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  message: string;
  timestamp: number;
  url: string;
}

export type ExtensionMessage =
  | { type: 'GET_SCRIPTS_FOR_URL'; url: string }
  | { type: 'EXECUTE_GM_XHR'; details: any }
  | { type: 'DOWNLOAD_FILE'; url: string; filename?: string }
  | { type: 'GET_STORAGE_VALUE'; scriptId: string; key: string }
  | { type: 'SET_STORAGE_VALUE'; scriptId: string; key: string; value: any }
  | { type: 'DELETE_STORAGE_VALUE'; scriptId: string; key: string }
  | { type: 'LIST_STORAGE_VALUES'; scriptId: string }
  | { type: 'GET_CV_PROFILES' }
  | { type: 'GET_CV_PROFILE'; idOrName?: string }
  | { type: 'LOG_MESSAGE'; log: Omit<ScriptLog, 'id'> }
  | { type: 'OPEN_TAB'; url: string; active?: boolean }
  | { type: 'SHOW_NOTIFICATION'; text: string; title?: string; icon?: string }
  | { type: 'SAVE_DATASET'; dataset: Partial<ScrapedDataset> & { records: Record<string, any>[] } }
  | { type: 'GET_DATASETS' }
  | { type: 'GET_DATASET'; id: string }
  | { type: 'DELETE_DATASET'; id: string }
  | { type: 'CLEAR_DATASETS' }
  | { type: 'TAB_ORCHESTRATE_OPEN'; url: string; active?: boolean }
  | { type: 'TAB_ORCHESTRATE_CLOSE'; tabId: number }
  | { type: 'TAB_ORCHESTRATE_BROADCAST'; channel: string; payload: any }
  | { type: 'FINISH_RECORDING_SESSION'; scriptCode: string; actions: any[]; macroWorkflow?: any }
  | { type: 'SAVE_RECORDED_SCRIPT'; script: Partial<UserScript> }
  | { type: 'SYNC_USER_SCRIPTS' }
  | { type: 'GET_USERSCRIPTS_STATUS' }
  | { type: 'EXECUTE_SCRIPT_NOW'; script: UserScript }
  | { type: 'MOUNT_EXCEL_RUNNER' }
  | { type: 'TOGGLE_EXCEL_HUD' }
  | { type: 'INJECT_EXCEL_HUD'; action?: 'mount' | 'mount_manual' | 'toggle' }
  | { type: 'MOUNT_HIPT_HUD' }
  | { type: 'TOGGLE_HIPT_HUD' }
  | { type: 'INJECT_HIPT_HUD'; action?: 'mount' | 'mount_manual' | 'toggle' }
  | { type: 'INJECT_UTILITY_WIDGETS'; hardRefresh?: boolean; zoomProfiles?: boolean; openZoomPopover?: boolean }
  | { type: 'MOUNT_UTILITY_WIDGETS'; hardRefresh?: boolean; zoomProfiles?: boolean; openZoomPopover?: boolean }
  | { type: 'START_ELEMENT_BLOCKER_PICKER' }
  | { type: 'INJECT_ELEMENT_BLOCKER_PICKER'; tabId?: number }
  | {
      type: 'ADD_ELEMENT_BLOCK_RULE';
      rule: Omit<ElementBlockRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
    }
  | { type: 'GET_ELEMENT_BLOCK_RULES' }
  | { type: 'DELETE_ELEMENT_BLOCK_RULE'; id: string }
  | { type: 'TOGGLE_ELEMENT_BLOCK_RULE'; id: string; enabled: boolean }
  | { type: 'HARD_REFRESH_TAB'; tabId?: number }
  | { type: 'SET_TAB_ZOOM'; zoomFactor: number; tabId?: number }
  | { type: 'GET_TAB_ZOOM'; tabId?: number }
  | { type: 'INJECT_RECORDER_RUNTIME' }
  | { type: 'INJECT_AUTOMATION_RUNTIME' }
  | { type: 'INJECT_BUILTIN_PORTAL_SCRIPT'; scriptId: string }
  | { type: 'BROADCAST_SCRIPTS_ENABLED'; enabled: boolean }
  | { type: 'EXECUTE_MACRO_STEP'; step: any }
  | { type: 'EXECUTE_MACRO_WORKFLOW'; workflow: any }
  | { type: 'SNAPSHOT_FILLED_FIELDS' }
  | { type: 'CLOUD_TRIGGER_AUTO_SYNC' }
  | { type: 'GOOGLE_SYNC_SIGN_IN'; clientId?: string }
  | { type: 'GOOGLE_SYNC_PUSH' }
  | { type: 'GOOGLE_SYNC_PULL' }
  | { type: 'GOOGLE_SYNC_SIGN_OUT' }
  | { type: 'BACKGROUND_KEEP_ALIVE' }
  | {
      type: 'PORTAL_DOWNLOAD_EVENT';
      state: 'started' | 'complete' | 'interrupted';
      downloadId: number;
      filename?: string;
      url?: string;
    }
  | {
      type: 'PORTAL_ISSUE_STATE';
      action: 'arm' | 'pdf_ready' | 'clear';
      pin?: string;
      url?: string;
    }
  | {
      type: 'PORTAL_AUTOMATION_STATE';
      running: boolean;
      scriptId?: string;
    }
  | { type: 'OPEN_BACKGROUND_TAB'; url: string; trackAsAutoSync?: boolean }
  | { type: 'CLOSE_SENDER_TAB'; reason?: 'payment_details' | 'uipt_autosync' }
  | { type: 'INJECT_UIPT_SHEET_WORKER' }
  | { type: 'PING' };
