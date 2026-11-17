import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;

const { normalizeFontSize, findInputByValue } = await import(
    '../../src/js/settings/appearance/safe-style.js'
);

test('normalizeFontSize clamps poisoned values before CSS interpolation', () => {
    // The slider range is 12..20 (settings.html). Server/stored values must
    // never blow up or blank the UI via --font-size-base.
    assert.equal(normalizeFontSize('16'), '16');
    assert.equal(normalizeFontSize(16), '16');
    assert.equal(normalizeFontSize('999999'), '20');
    assert.equal(normalizeFontSize('-50'), '12');
    assert.equal(normalizeFontSize('14px; color:red'), '14',
        'non-numeric CSS payload must fall back, not reach setProperty');
    assert.equal(normalizeFontSize(''), '14');
    assert.equal(normalizeFontSize(undefined), '14');
    assert.equal(normalizeFontSize('NaN'), '14');
});

test('findInputByValue treats the value as data, not a CSS selector', () => {
    document.body.innerHTML = `
        <input type="radio" name="theme" value="ocean">
        <input type="radio" name="theme" value='"]'>
        <input type="radio" name="theme" value='"']>
    `;
    const ocean = findInputByValue('theme', 'ocean');
    assert.ok(ocean, 'normal value still matches');
    assert.equal(ocean.value, 'ocean');

    // These values used to break out of `querySelector(\`...value="${v}"\`)`
    // and throw a SyntaxError, aborting theme loading entirely.
    assert.equal(findInputByValue('theme', '"]')?.value, '"]');
    assert.equal(findInputByValue('theme', '"')?.value, '"');
    assert.equal(findInputByValue('theme', 'missing'), null);
});
