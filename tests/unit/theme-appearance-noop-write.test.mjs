// Appearance bootstrap used to write every theme/layout/accent value back to
// localStorage even when the value was already stored (and the cloud loaders
// wrote each changed value twice). Those are synchronous localStorage writes
// on the critical path of every page load. Count setItem calls to pin that
// applying an unchanged value is a no-op while a real change still persists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
const appState = { currentUser: null };
win.AppState = appState;
globalThis.AppState = appState;

// happy-dom's Storage ignores instance-level setItem assignment, so wrap the
// whole area in a Proxy and count the setItem calls that storage.js makes.
let writes = 0;
const storage = new Proxy(win.localStorage, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver);
    if (typeof value === 'function') {
      return (...args) => {
        if (prop === 'setItem') writes += 1;
        return value.apply(target, args);
      };
    }
    return value;
  },
});
globalThis.localStorage = storage;

const theme = await import('../../src/js/ui/theme.js');

function seed({ t = 'ocean', a = '#54a98c', l = 'next' } = {}) {
  // Seed through the raw storage so the counter only tracks the code under test.
  win.localStorage.setItem('plexichat-theme', t);
  win.localStorage.setItem('plexichat-accent', a);
  win.localStorage.setItem('plexichat-layout-mode', l);
  writes = 0;
}

test('re-applying already-stored appearance values performs no localStorage writes', () => {
  seed();

  theme.applyTheme('ocean');
  theme.applyAccentColor('#54a98c');
  theme.applyLayoutMode('next');

  assert.ok(writes === 0, `expected 0 writes for no-op applies, saw ${writes}`);
  assert.ok(document.documentElement.getAttribute('data-theme') === 'ocean');
  assert.ok(document.documentElement.getAttribute('data-layout-mode') === 'next');
});

test('loadSavedTheme does not write back the values it just read from storage', () => {
  seed({ t: 'dark', a: '#123456', l: 'classic' });

  theme.loadSavedTheme();

  assert.ok(writes === 0, `expected 0 writes for a saved-theme re-apply, saw ${writes}`);
  assert.ok(document.documentElement.getAttribute('data-theme') === 'dark');
});

test('a genuine theme change still persists exactly once', () => {
  seed();

  theme.applyTheme('dark');

  assert.ok(writes === 1, `expected 1 write for a real change, saw ${writes}`);
  assert.ok(win.localStorage.getItem('plexichat-theme') === 'dark');
});

test('the cloud appearance loader persists each changed setting once, not twice', async () => {
  seed();
  win.PlexiAPI = {
    getSettings: async () => ({
      settings: { theme: 'dark', accent_color: '#123456', layout_mode: 'classic' },
    }),
    getMessagingSettings: async () => ({}),
  };

  await theme.loadCloudSettings();

  assert.ok(writes === 3, `expected 3 writes for 3 changed settings, saw ${writes}`);
  assert.ok(win.localStorage.getItem('plexichat-theme') === 'dark');
  assert.ok(win.localStorage.getItem('plexichat-accent') === '#123456');
  assert.ok(win.localStorage.getItem('plexichat-layout-mode') === 'classic');
});

test('the settings cloud loader does not duplicate appearance writes', async () => {
  seed({ t: 'dark', a: '#123456', l: 'classic' });
  // The settings page binds these bridges before the cloud loader runs.
  window.applyTheme = theme.applyTheme;
  window.applyAccentColor = theme.applyAccentColor;
  window.applyLayoutMode = theme.applyLayoutMode;

  const { PlexiAPI } = await import('../../src/js/api.js');
  PlexiAPI.getSettings = async () => ({
    settings: { theme: 'dark', accent_color: '#123456', layout_mode: 'classic' },
  });
  PlexiAPI.getMessagingSettings = async () => ({});
  const { loadCloudSettingsForSettingsPage } = await import(
    '../../src/js/settings/account/cloud-settings.js'
  );

  await loadCloudSettingsForSettingsPage();

  assert.ok(
    writes === 0,
    `expected 0 writes when cloud values already match storage, saw ${writes}`,
  );
});
