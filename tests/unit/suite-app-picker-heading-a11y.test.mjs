// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSuite app picker
// declares role="dialog" but its visible title was a styled <strong> with no
// heading semantics, so screen-reader heading navigation could not reach the
// dialog title and its accessible name came from a detached aria-label. Give
// the visible title role=heading (level 2) and name the dialog from it via
// aria-labelledby. Scalar source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SHELL_URL = new URL('../../src/js/suite/shell.js', import.meta.url);
const HTML_URL = new URL('../../src/suite.html', import.meta.url);

function wireAppPickerBody() {
    const src = readFileSync(SHELL_URL, 'utf8');
    const start = src.indexOf('function wireAppPicker()');
    assert.ok(start >= 0, 'shell.js must define wireAppPicker');
    const next = src.indexOf('\nfunction ', start + 1);
    return next >= 0 ? src.slice(start, next) : src.slice(start);
}

test('app picker dialog is named from its visible heading id', () => {
    const body = wireAppPickerBody();
    assert.match(
        body,
        /setCompositeWidget\(\s*picker\s*,\s*\{[^}]*role:\s*['"]dialog['"][^}]*labelledBy:\s*['"]suite-app-picker-title['"]/,
        'picker dialog must be wired with labelledBy pointing at its visible heading',
    );
});

test('app picker visible title is a real level-2 heading with a stable id', () => {
    const body = wireAppPickerBody();
    assert.match(body, /const title = document\.createElement\(['"]strong['"]\)/,
        'visible title element must remain the styled <strong>');
    assert.match(body, /title\.id\s*=\s*['"]suite-app-picker-title['"]/,
        'title needs a stable id for aria-labelledby');
    assert.match(body, /title\.setAttribute\(['"]role['"]\s*,\s*['"]heading['"]\)/,
        'title must expose heading semantics');
    assert.match(body, /title\.setAttribute\(['"]aria-level['"]\s*,\s*['"]2['"]\)/,
        'heading must be level 2');
});

test('suite page still declares the picker as a dialog landmark', () => {
    const html = readFileSync(HTML_URL, 'utf8');
    assert.match(html, /id="suite-app-picker"[^>]*\brole="dialog"/,
        'picker must keep its dialog role');
});
