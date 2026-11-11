/**
 * Script Configuration Engine for Autobrow.
 * Allows userscripts to define schema-driven user parameters (scrape limits, search terms,
 * webhook URLs, feature toggles) that can be configured by the user without modifying code.
 */

export type ConfigFieldType = 'string' | 'number' | 'boolean' | 'select';

export interface ConfigFieldDefinition {
  type: ConfigFieldType;
  label: string;
  default: any;
  options?: string[];
  description?: string;
}

export interface ScriptConfigSchema {
  [key: string]: ConfigFieldDefinition;
}

export interface ScriptConfigInstance<T extends Record<string, any>> {
  values: T;
  get: <K extends keyof T>(key: K) => T[K];
  set: <K extends keyof T>(key: K, value: T[K]) => Promise<void>;
  getAll: () => T;
}

export class ScriptConfigEngine {
  /**
   * Initializes and loads config values for a script, merging defaults with stored values.
   */
  static async initConfig<T extends Record<string, any>>(
    scriptId: string,
    schema: ScriptConfigSchema,
    getStorageValue: (key: string, defaultValue?: any) => Promise<any>,
    setStorageValue: (key: string, value: any) => Promise<void>
  ): Promise<ScriptConfigInstance<T>> {
    const values: Record<string, any> = {};

    for (const [key, def] of Object.entries(schema)) {
      const stored = await getStorageValue(`cfg_${key}`, undefined);
      if (stored !== undefined) {
        values[key] = stored;
      } else {
        values[key] = def.default;
      }
    }

    const currentValues = values as T;

    return {
      values: currentValues,
      get: <K extends keyof T>(key: K): T[K] => {
        return currentValues[key];
      },
      set: async <K extends keyof T>(key: K, value: T[K]): Promise<void> => {
        currentValues[key] = value;
        await setStorageValue(`cfg_${String(key)}`, value);
      },
      getAll: (): T => {
        return { ...currentValues };
      },
    };
  }
}
