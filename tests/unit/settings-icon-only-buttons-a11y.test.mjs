// A11y regression (WCAG 4.1.2 / 2.4.6): settings.html shipped four icon-only
// buttons with no accessible name -- the mobile sidebar toggle (ph-list) and
// the three modal dismiss controls (ph-x). Assistive tech announced a bare
// "button". Scalar/attribute source checks only, no DOM deep-diff
// (see scripts/run-node-test.mjs for why DOM diffing is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const HTML = fs.readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

/** Opening tag of the first button immediately after the given dialog heading. */
function closeButtonAfterHeading(heading) {
    const re = new RegExp(`<h2[^>]*>${heading}</h2>\\s*(<button\\b[^>]*>\\s*<i class="ph ph-x"><\\/i>\\s*<\\/button>)`, 'i');
    const m = HTML.match(re);
    return m ? m[1] : '';
}

const CLOSE_CASES = [
    { heading: 'Delete Account', label: 'Close delete account dialog' },
    { heading: 'Request Data Export', label: 'Close data export dialog' },
    { heading: 'Edit', label: 'Close edit dialog' },
];

test('the settings mobile menu toggle has an accessible name', () => {
    const tags = [...HTML.matchAll(/<button\b[^>]*>\s*<i class="ph ph-list"><\/i>\s*<\/button>/gi)]
        .map((m) => m[0]);
    assert.equal(tags.length, 1, 'expected exactly one ph-list icon-only button in settings.html');
    assert.match(tags[0], /aria-label="[^"]*settings[^"]*"/i,
        'the settings sidebar toggle needs an aria-label naming the settings menu');
    assert.match(HTML, /<button\b[^>]*\bid="settings-mobile-menu-btn"[^>]*\baria-label=/,
        '#settings-mobile-menu-btn specifically must carry the label');
});

for (const { heading, label } of CLOSE_CASES) {
    test(`the "${heading}" dialog dismiss button is named "${label}"`, () => {
        const tag = closeButtonAfterHeading(heading);
        assert.ok(tag, `expected a dismiss button after the "${heading}" heading`);
        assert.match(tag, /\bdata-close\b/, 'dismiss wiring must stay intact');
        assert.match(tag, new RegExp(`\\baria-label="${label}"`),
            'the icon-only control needs a non-empty accessible name');
        assert.match(tag, /<i class="ph ph-x"><\/i>/, 'the icon glyph must be preserved');
        assert.doesNotMatch(tag, />[^<]+</, 'button must stay icon-only (no visible text added)');
    });
}

test('every icon-only dismiss button in settings.html is named', () => {
    const tags = [...HTML.matchAll(/<button\b[^>]*>\s*<i class="ph ph-x"><\/i>\s*<\/button>/gi)]
        .map((m) => m[0]);
    assert.equal(tags.length, 3, 'expected the three modal dismiss controls');
    for (const tag of tags) {
        assert.match(tag, /\baria-label="[^"]+"/, 'no unnamed ph-x button may remain');
    }
});
