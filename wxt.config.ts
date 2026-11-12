import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Autobrow - Cross-Browser Automation & Script Manager',
    description: 'High-performance userscript manager and browser automation suite for Chrome & Firefox.',
    version: '1.0.0',
    permissions: [
      'storage',
      'unlimitedStorage',
      'tabs',
      'activeTab',
      'scripting',
      'downloads',
      'notifications',
      'clipboardWrite',
      'alarms',
      'userScripts',
    ],
    host_permissions: ['<all_urls>'],
    action: {
      default_title: 'Autobrow',
    },
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
    browser_specific_settings: {
      gecko: {
        id: 'autobrow@extension.local',
        strict_min_version: '109.0',
      },
    },
  },
});
