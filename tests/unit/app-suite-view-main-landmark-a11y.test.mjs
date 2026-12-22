// Accessibility regression (WCAG 1.3.1 / 2.4.1): app.html is a two-view SPA.
// Opening the PlexiSuite view hides the chat <main> (display:none plus
// aria-hidden), so the document lost its only main landmark, and the skip link
// still pointed at that hidden chat main. The suite shell is now the active
// view's main landmark and the skip link follows the visible view.
// Scalar/attribute source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const SHELL_JS = readFileSync(
    new URL('../../src/js/suite/launcher/shell.js', import.meta.url), 'utf8');

function shellTag() {
    const m = HTML.match(/<section\b[^>]*\bid="plexisuite-shell"[^>]*>/i);
    assert.ok(m, 'app.html must define the PlexiSuite shell');
    return m[0];
}

function functionBody(name) {
    const m = SHELL_JS.match(
        new RegExp(`export function ${name}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n\\}`));
    assert.ok(m, `shell.js must define ${name}()`);
    return m[1];
}

test('the suite view container is the active view main landmark', () => {
    const tag = shellTag();
    assert.match(tag, /\brole="main"/,
        'the suite shell must expose the suite view main landmark');
    assert.match(tag, /\btabindex="-1"/,
        'the suite main must be programmatically focusable for the skip link');
});

test('the suite shell stays hidden until its view opens', () => {
    const tag = shellTag();
    assert.match(tag, /class="[^"]*\bhidden\b/,
        'the suite shell is hidden by default so only one main is exposed at a time');
    const mains = HTML.match(/<main\b/gi) || [];
    assert.equal(mains.length, 1, 'app.html keeps a single native <main> (the chat view)');
});

test('opening the suite view retargets the skip link at the visible main', () => {
    const body = functionBody('showSuiteShell');
    assert.match(body, /document\.querySelector\(\s*['"]\.skip-link['"]\s*\)/,
        'showSuiteShell must find the page skip link');
    assert.match(body, /setAttribute\(\s*['"]href['"]\s*,\s*['"]#plexisuite-shell['"]\s*\)/,
        'the skip link must point at the suite view main while chat is hidden');
});

test('closing the suite view restores the skip link to the chat main', () => {
    const body = functionBody('closeSuiteShell');
    assert.match(body, /setAttribute\(\s*['"]href['"]\s*,\s*['"]#main-content['"]\s*\)/,
        'the skip link must point back at the chat main when chat is restored');
});
