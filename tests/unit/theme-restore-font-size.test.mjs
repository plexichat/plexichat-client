// Regression: the main-app appearance restore (ui/theme.js loadSavedTheme)
// re-applies theme, accent, layout, timestamps and compact mode from
// localStorage, but not the saved font size. The cloud loader only applies
// font_size when the server value DIFFERS from local, so once the choice is
// synced (server === local) a reload never set --font-size-base and messages
// fell back to the 14px CSS default even though the user's choice was saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
win.AppState = { currentUser: null };
globalThis.AppState = win.AppState;

const theme = await import('../../src/js/ui/theme.js');

test('loadSavedTheme restores the saved font size', () => {
  localStorage.setItem('plexichat-font-size', '18');
  document.documentElement.style.removeProperty('--font-size-base');

  theme.loadSavedTheme();

  assert.equal(
    document.documentElement.style.getPropertyValue('--font-size-base'),
    '18px',
    'a saved font size must be re-applied on the main app, not only on the settings page',
  );
});

test('loadSavedTheme clamps a poisoned saved font size', () => {
  localStorage.setItem('plexichat-font-size', '999999');
  document.documentElement.style.removeProperty('--font-size-base');

  theme.loadSavedTheme();

  assert.equal(
    document.documentElement.style.getPropertyValue('--font-size-base'),
    '20px',
    'the stored value is untrusted and must be clamped before reaching the CSS custom property',
  );
});
