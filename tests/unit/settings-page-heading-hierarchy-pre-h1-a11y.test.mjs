// Accessibility regression (WCAG 1.3.1 / 2.4.6): settings.html opened its
// document outline with four <h4> sidebar navigation labels and an <h3> mobile
// header label before the page-level <h1>. Screen-reader heading navigation
// therefore started at level 4 and skipped h1/h2/h3. Those labels are now plain
// paragraphs carrying classes that preserve their exact type styling, so the
// first heading in the document is the sr-only h1 followed by h2 sections.
// Scalar/attribute source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/settings.html', import.meta.url);
const SIDEBAR_CSS_URL = new URL('../../src/css/layout/sidebar.css', import.meta.url);
const SETTINGS_CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);

function html() {
    return readFileSync(HTML_URL, 'utf8');
}

function levels() {
    return [...html().matchAll(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi)].map((m) => Number(m[1]));
}

test('settings document outline starts at exactly one page-level h1', () => {
    const hs = levels();
    assert.ok(hs.length >= 1, 'page must expose headings');
    assert.equal(hs.filter((l) => l === 1).length, 1, 'exactly one h1');
    assert.equal(hs[0], 1, `first heading must be h1, got h${hs[0]}`);
    assert.match(html(), /<h1 class="pcx-sr-only">Settings<\/h1>/,
        'the page-level h1 stays in the accessibility tree on every viewport');
});

test('sidebar and mobile labels are not headings before the h1', () => {
    const s = html();
    assert.equal(
        /<h[1-6]\b[^>]*>\s*(User Settings|App Settings|Support|PlexiSuite)\s*<\/h[1-6]>/gi.test(s),
        false, 'settings nav labels must not be headings');
    assert.equal((s.match(/<p class="nav-section-heading">/g) || []).length, 4,
        'four nav section labels are styled paragraphs');
    assert.match(s, /<p class="settings-mobile-title">Settings<\/p>/,
        'mobile header label is a styled paragraph');
    assert.equal(/<h3\b[^>]*>\s*Settings\s*<\/h3>/i.test(s), false,
        'mobile header must not introduce a heading before the h1');
});

test('heading order after the h1 never skips a level', () => {
    const hs = levels();
    const idx = hs.indexOf(1);
    assert.ok(idx >= 0, 'page must contain an h1');
    for (let i = idx + 1; i < hs.length; i += 1) {
        assert.ok(hs[i] - hs[i - 1] <= 1,
            `heading level may not skip from h${hs[i - 1]} to h${hs[i]}`);
    }
});

test('replacement classes preserve the original heading type scale', () => {
    const sidebar = readFileSync(SIDEBAR_CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = sidebar.match(/\.nav-section\s+h4,\s*\.nav-section\s+\.nav-section-heading\s*\{([^}]*)\}/);
    assert.ok(rule, 'sidebar CSS must style .nav-section-heading like the old h4');
    assert.match(rule[1], /font-size:\s*var\(--text-xs\)/);
    assert.match(rule[1], /font-weight:\s*600/);
    assert.match(rule[1], /color:\s*var\(--text-muted\)/);
    assert.match(rule[1], /margin:\s*1\.33em\s+0/);
    assert.match(rule[1], /padding:\s*8px\s+12px/);

    const settings = readFileSync(SETTINGS_CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const m = settings.match(/\.settings-mobile-title\s*\{([^}]*)\}/);
    assert.ok(m, 'CSS must preserve the mobile title type scale');
    assert.match(m[1], /font-size:\s*var\(--text-lg\)/);
    assert.match(m[1], /font-weight:\s*var\(--weight-semibold\)/);
    assert.match(m[1], /line-height:\s*var\(--leading-tight\)/);
    assert.match(m[1], /color:\s*var\(--text-primary\)/);
});
