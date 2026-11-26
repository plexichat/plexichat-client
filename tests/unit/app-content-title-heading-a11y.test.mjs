// Accessibility regression (WCAG 1.3.1 / 2.4.6): the visible chat surface's
// <main> landmark exposed #content-title as an <h3> with no h1/h2 before it,
// so heading navigation started at level 3 and the chat page had no
// page-level heading. Promote the title to the page h1. Scalar/attribute
// source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/app.html', import.meta.url);
const CSS_URL = new URL('../../src/css/layout/header.css', import.meta.url);
const JS_URL = new URL('../../src/js/channels.js', import.meta.url);

function mainMarkup() {
    const html = readFileSync(HTML_URL, 'utf8');
    const m = html.match(/<main\b[^>]*class="[^"]*main-content[^"]*"[^>]*>[\s\S]*?<\/main>/i);
    assert.ok(m, 'app.html must expose the main chat landmark');
    return m[0];
}

function titleTag() {
    const m = mainMarkup().match(/<([a-z][a-z0-9]*)\b[^>]*\bid="content-title"[^>]*>/i);
    assert.ok(m, 'expected #content-title inside the main landmark');
    return m;
}

test('chat main landmark exposes its visible title as an h1', () => {
    const m = titleTag();
    assert.equal(m[1].toLowerCase(), 'h1', `#content-title must be an h1, got <${m[1]}>`);
});

test('no heading precedes the page h1 inside the chat main landmark', () => {
    const main = mainMarkup();
    const idx = main.search(/<h1\b[^>]*\bid="content-title"[^>]*>/i);
    assert.ok(idx >= 0, '#content-title must be the page-level h1');
    assert.equal(/<h[1-6]\b/i.test(main.slice(0, idx)), false,
        'the main landmark must not open with an h2-h6 before its h1');
});

test('the h1 title keeps its ellipsis styling', () => {
    const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const block = css.match(/\.content-header h1\s*\{([^}]*)\}/);
    assert.ok(block, 'expected a .content-header h1 CSS rule');
    assert.match(block[1], /white-space:\s*nowrap\b/);
    assert.match(block[1], /overflow:\s*hidden\b/);
    assert.match(block[1], /text-overflow:\s*ellipsis\b/);
});

test('dynamic channel names still flow into the h1', () => {
    const js = readFileSync(JS_URL, 'utf8');
    assert.equal(
        /getElementById\(\s*['"]content-title['"]\s*\)\.textContent\s*=/.test(js),
        true, 'channels.js must still write channel names into #content-title');
});
