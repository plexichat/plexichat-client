// Accessibility regression (WCAG 1.3.1 / 2.4.6): settings.html exposed no <h1>
// at all. Its page title was an <h3> inside a mobile-only header that is
// display:none on desktop, so the document outline started at <h2> and screen
// reader users had no page-level heading to jump to. Assertions read only
// scalar tag/class data off the HTML source -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/settings.html', import.meta.url);

function html() {
    return readFileSync(HTML_URL, 'utf8');
}

function headings() {
    return [...html().matchAll(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi)].map((m) => ({
        level: Number(m[1]),
        tag: m[0],
    }));
}

test('settings page exposes exactly one native h1', () => {
    const hs = headings();
    const h1s = hs.filter((h) => h.level === 1);
    assert.equal(h1s.length, 1, 'page must have exactly one h1');
    assert.match(h1s[0].tag, /class="pcx-sr-only"/,
        'h1 must stay in the accessibility tree on every viewport');
});

test('settings heading order never skips from h1 to h3', () => {
    const hs = headings();
    const h1Index = hs.findIndex((h) => h.level === 1);
    assert.ok(h1Index >= 0, 'page must contain an h1');
    for (let i = h1Index + 1; i < hs.length; i += 1) {
        const jump = hs[i].level - hs[i - 1].level;
        assert.ok(jump <= 1,
            `heading level may not jump by ${jump} (h${hs[i - 1].level} -> h${hs[i].level})`);
    }
});

test('settings dialog title keeps an h2', () => {
    assert.match(html(), /<h2\b[^>]*\bid="edit-modal-title"[^>]*>/i,
        'edit modal title must be an h2 heading');
});
