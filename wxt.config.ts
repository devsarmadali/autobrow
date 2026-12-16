import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';
import { EXTENSION_VERSION } from './src/utils/version';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  imports: false,
  hooks: {
    'build:publicAssets': (_wxt, assets) => {
      const builtinDir = path.resolve(process.cwd(), 'src', 'builtin-scripts');
      if (!fs.existsSync(builtinDir)) return;
      for (const file of fs.readdirSync(builtinDir)) {
        if (!file.endsWith('.user.js')) continue;
        assets.push({
          absoluteSrc: path.join(builtinDir, file),
          relativeDest: `builtin-scripts/${file}`,
        });
      }
    },
  },
  vite: ({ browser }) => ({
    build: {
      target: 'es2022',
      reportCompressedSize: false,
      minify: browser === 'firefox' ? false : 'esbuild',
    },
  }),
  manifest: ({ browser }) => {
    const isFirefox = browser === 'firefox';
    const firefoxUpdateUrl = (process.env.FIREFOX_UPDATE_URL || '').trim();
    const permissions = [
      'storage',
      'unlimitedStorage',
      'tabs',
      'activeTab',
      'downloads',
      'notifications',
      'clipboardWrite',
      'alarms',
      'identity',
      ...(isFirefox ? [] : ['scripting', 'userScripts']),
    ];

    return {
      name: 'Autobrow - Browser Automation & Scripts',
      description: 'High-performance userscript manager and browser automation suite for Chrome & Firefox.',
      version: EXTENSION_VERSION,
      permissions,
      host_permissions: ['<all_urls>'],
      action: {
        default_title: 'Autobrow',
      },
      commands: {
        'toggle-excel-hud': {
          suggested_key: {
            default: 'Alt+Shift+H',
            mac: 'Alt+Shift+H',
          },
          description: 'Toggle Autobrow Excel Batch HUD',
        },
      },
      options_ui: {
        page: 'options.html',
        open_in_tab: true,
      },
      ...(isFirefox
        ? {
            web_accessible_resources: ['builtin-scripts/*.user.js'],
            browser_specific_settings: {
              gecko: {
                id: process.env.FIREFOX_EXTENSION_ID || 'autobrow@extension.local',
                strict_min_version: '140.0',
                ...(firefoxUpdateUrl ? { update_url: firefoxUpdateUrl } : {}),
                data_collection_permissions: {
                  required: ['none'],
                },
              } as Record<string, unknown>,
              gecko_android: {
                strict_min_version: '142.0',
              } as Record<string, unknown>,
            },
          }
        : {}),
    };
  },
});
