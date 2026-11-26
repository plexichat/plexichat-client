// Accessibility regression (WCAG 1.3.1 / 2.4.6): error.html rendered its only
// visible page title as <div class="error-title">. A <div> carries no heading
// semantics, so the page exposed no <h1> at all and screen-reader users could
// not reach the title from the document's heading list. These assertions read
// only scalar tag/class data off the HTML source -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/error.html', import.meta.url);
const JS_URL = new URL('../../src/js/error-page.js', import.meta.url);

function headings() {
    const html = readFileSync(HTML_URL, 'utf8');
    return [...html.matchAll(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi)].map((m) => ({
        level: Number(m[1]),
        tag: m[0],
    }));
}

function titleTag() {
    const html = readFileSync(HTML_URL, 'utf8');
    const match = html.match(/<([a-z][a-z0-9]*)\b[^>]*\bid="error-title"[^>]*>/i);
    assert.ok(match, 'error.html must contain an #error-title element');
    return match;
}

test('error page title is a native h1, not styled non-heading text', () => {
    const match = titleTag();
    assert.equal(
        match[1].toLowerCase(),
        'h1',
        `#error-title must be an <h1> heading, got <${match[1]}>`,
    );
    assert.match(match[0], /class="error-title"/, 'styling class is preserved');
});

test('error page exposes exactly one h1 and it is the first heading', () => {
    const hs = headings();
    assert.ok(hs.length >= 1, 'page must expose at least one heading');
    assert.equal(
        hs.filter((h) => h.level === 1).length,
        1,
        'page must have exactly one h1',
    );
    assert.equal(hs[0].level, 1, `first heading must be h1, got h${hs[0].level}`);
});

test('error page title keeps its dynamic text sink', () => {
    const js = readFileSync(JS_URL, 'utf8');
    assert.equal(
        /getElementById\(\s*['"]error-title['"]\s*\)/.test(js)
            && /error-title[\s\S]*?textContent\s*=/.test(js),
        true,
        'error-page.js must still write dynamic text into #error-title',
    );
});
