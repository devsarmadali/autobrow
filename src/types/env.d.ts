interface ImportMetaEnv {
  readonly BROWSER?: string;
  readonly FIREFOX?: boolean;
  readonly CHROME?: boolean;
  readonly MANIFEST_VERSION?: 2 | 3;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
