// Regression: theme-config.js mirrored server-controlled settings (theme,
// accent_color, layout_mode are written to localStorage by cloud-settings.js)
// straight into a CSS selector:
//
//   document.querySelector(`input[name="theme"][value="${theme}"]`)
//
// A value containing `"` can break out of the attribute selector. `ocean"],
// [data-poison="1"` made the selector match an unrelated input and check it;
// a lone quote produced a SyntaxError that aborted loadSavedTheme()/setupTheme()
// before the rest of the settings could be applied. The settings page already
// uses findInputByValue() for exactly this; theme-config.js now does too.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.CustomEvent = window.CustomEvent;
window.showToast = () => {};

// Statically imported escapers/guards are used by the modules under test; none
// of these globals are needed, but providing them keeps unrelated code paths
// from throwing.
document.body.innerHTML = `
    <input type="checkbox" data-poison="1" id="poison-input">
    <input type="radio" name="theme" value="ocean" id="theme-ocean">
    <input type="radio" name="accent" value="#54a98c" id="accent-default">
    <input type="radio" name="layout-mode" value="next" id="layout-next">
`;

const { loadSavedTheme, setupTheme } = await import(
    '../../src/js/modules/settings/theme-config.js'
);

function resetDom() {
    for (const el of document.querySelectorAll('input')) el.checked = false;
}

test('a quote-breaking theme value cannot check an injected selector target', () => {
    resetDom();
    localStorage.setItem('plexichat-theme', 'ocean"],[data-poison="1');
    assert.doesNotThrow(() => loadSavedTheme());
    assert.equal(
        document.getElementById('poison-input').checked,
        false,
        'the injected [data-poison] match must never be checked',
    );
    assert.equal(
        document.getElementById('theme-ocean').checked,
        false,
        'the poisoned value does not equal the real input value',
    );
});

test('a theme value containing a lone quote does not throw a selector SyntaxError', () => {
    resetDom();
    localStorage.setItem('plexichat-theme', 'ocean"');
    assert.doesNotThrow(() => loadSavedTheme());
});

test('setupTheme survives a poisoned stored layout mode', () => {
    resetDom();
    localStorage.setItem('plexichat-layout-mode', 'next"],[data-poison="1');
    assert.doesNotThrow(() => setupTheme());
    assert.equal(document.getElementById('poison-input').checked, false);
});

test('module no longer interpolates setting values into CSS selectors', () => {
    const source = readFileSync(
        new URL('../../src/js/modules/settings/theme-config.js', import.meta.url),
        'utf8',
    );
    assert.doesNotMatch(
        source,
        /querySelector\([^)]*\[value="\$\{/,
        'no raw [value="${...}"] selector interpolation may remain',
    );
    assert.match(
        source,
        /findInputByValue/,
        'the data-comparison helper must be in use',
    );
});
