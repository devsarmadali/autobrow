interface ImportMetaEnv {
  readonly BROWSER?: string;
  readonly FIREFOX?: boolean;
  readonly CHROME?: boolean;
  readonly MANIFEST_VERSION?: 2 | 3;
  readonly VITE_GOOGLE_OAUTH_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
