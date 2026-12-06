/**
 * PlexiSuite settings section headings: inline Phosphor icon alignment.
 *
 * Five sections (Script, Scribe, Board, Sum, Stash) render their heading as
 * `<h2><i class="ph ph-..."></i> Label</h2>`. The `.settings-section h2` rule
 * had only font-size + margin-bottom, so the inline-flex Phosphor icon rode
 * high on the line-box baseline and was separated from the label by a single
 * text space instead of a design token. Fix: make the heading a flex row with
 * a token gap, vertically centering the icon and label. Scalar CSS/HTML
 * assertions only — no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/layout/main-content.css', import.meta.url)),
    'utf8',
);
const HTML = fs.readFileSync(
    fileURLToPath(new URL('../../src/settings.html', import.meta.url)),
    'utf8',
);
const VARS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/base/variables.css', import.meta.url)),
    'utf8',
);

/** Declaration body of the exact `.settings-section h2 { ... }` rule. */
function headingRule() {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = '.settings-section h2 {';
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: .settings-section h2');
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, 'unbalanced .settings-section h2 block');
    return plain.slice(open + 1, close);
}

test('PlexiSuite section headings really render an icon before their label', () => {
    const matches = HTML.match(/<h2><i class="ph ph-[^"]+"><\/i>[^<]+<\/h2>/g) || [];
    assert.ok(
        matches.length >= 5,
        `expected at least 5 icon-bearing section headings, found ${matches.length}`,
    );
    for (const label of ['Script', 'Scribe', 'Board', 'Sum', 'Stash']) {
        assert.match(
            HTML,
            new RegExp(`<h2><i class="ph ph-[^"]+"></i> ${label}</h2>`),
            `missing icon heading for ${label}`,
        );
    }
});

test('settings section headings align the icon and label with a token gap', () => {
    const rule = headingRule();
    assert.match(rule, /display:\s*flex\b/, 'heading must be a flex row');
    assert.match(rule, /align-items:\s*center\b/, 'icon and label must be vertically centered');
    assert.match(
        rule,
        /gap:\s*var\(--space-sm\)\s*;/,
        'icon/label spacing must come from the --space-sm design token',
    );
});

test('section heading geometry leaves existing tokens intact', () => {
    const rule = headingRule();
    assert.match(rule, /font-size:\s*var\(--text-xl\)\s*;/, 'font-size token must remain');
    assert.match(rule, /margin-bottom:\s*var\(--space-lg\)\s*;/, 'margin token must remain');
    assert.match(VARS, /--space-sm:\s*var\(--space-2\)\s*;/, '--space-sm must alias --space-2');
    assert.match(VARS, /--space-2:\s*8px\s*;/, '--space-2 must remain 8px');
});
