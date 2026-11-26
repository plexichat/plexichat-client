// Regression: the settings startup restore path in modules/settings/theme-
// config.js mirrored the server-controlled `plexichat-font-size` value from
// localStorage straight into --font-size-base:
//
//   const fontSize = readStorage('plexichat-font-size') || '14';
//   document.documentElement.style.setProperty('--font-size-base', fontSize + 'px');
//
// The cloud loader in ui/theme.js was clamped, but this second sink was not.
// A poisoned stored/server value such as `999999` blows up every
// `font-size: var(--font-size-base)` rule, and `14px; background:url(...)`
// smuggles declarations through the custom property. The settings page's own
// restore path already funnels the value through normalizeFontSize(); this
// module must do the same.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.CustomEvent = window.CustomEvent;
window.showToast = () => {};

document.body.innerHTML = `
    <input type="radio" name="theme" value="ocean" id="theme-ocean">
    <input type="radio" name="accent" value="#54a98c" id="accent-default">
    <input type="radio" name="layout-mode" value="next" id="layout-next">
    <input type="range" min="12" max="20" id="font-size">
    <span id="font-size-value"></span>
`;

const { loadSavedTheme } = await import(
    '../../src/js/modules/settings/theme-config.js'
);

function fontSizeProperty() {
    return document.documentElement.style.getPropertyValue('--font-size-base');
}

test('a huge stored font size is clamped to the slider range on restore', () => {
    localStorage.setItem('plexichat-font-size', '999999');
    loadSavedTheme();
    const value = fontSizeProperty();
    assert.equal(value, '20px', 'the poisoned value must be clamped to the max, got ' + value);
    assert.equal(value.includes('999999'), false, 'raw value leaked into the CSS custom property');
});

test('a CSS payload in the stored font size cannot reach the custom property', () => {
    localStorage.setItem('plexichat-font-size', '14px; background-image: url(https://attacker.example/beacon)');
    loadSavedTheme();
    const value = fontSizeProperty();
    assert.equal(value.includes('url('), false, 'a url() beacon leaked into CSS: ' + value);
    assert.equal(value.includes(';'), false, 'injected declaration leaked into CSS: ' + value);
    assert.equal(value, '14px', 'non-numeric payload must fall back to the default, got ' + value);
});

test('a normal stored font size is still restored', () => {
    localStorage.setItem('plexichat-font-size', '16');
    loadSavedTheme();
    assert.equal(fontSizeProperty(), '16px', 'a valid persisted size must still apply');
});
