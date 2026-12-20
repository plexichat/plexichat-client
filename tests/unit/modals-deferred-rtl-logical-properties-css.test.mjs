/**
 * Deferred-modals RTL guard.
 *
 * The deferred modal stylesheet carries several direction-bearing edges:
 * rate-limit values were right-aligned, the checked template card pinned its
 * check glyph to the physical right corner, the HTTP warning plate and its
 * list indented from the left, and the report preview/user cards anchored
 * their accent bar on the left.
 *
 * Those are the leading edge only while the direction is LTR: under
 * `dir=rtl` the text starts at the right while the glyph, indent and accent
 * stay on the left, so the check detaches from the card's content corner,
 * the list markers collide with the text and the warning/report accents read
 * as trailing decorations. `text-align: right` is the mirror problem: the
 * values line up with the inline-start edge instead of the end edge.
 *
 * Logical properties (`inset-inline-end`, `padding-inline-start`,
 * `border-inline-start`, `border-inline-start-color`, `text-align: end`)
 * resolve to the identical declarations in LTR and follow the writing
 * direction when it flips, so this is a no-op for the current LTR-only UI
 * and correct once a direction is set.
 *
 * Scalar/string assertions only -- reads the stylesheet as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/components/modals-deferred.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Declaration block for the nth rule whose prelude contains `selector`.
 * `.report-user-info` appears in a shared prelude and in its own rule, so
 * callers pass the occurrence index instead of relying on match order.
 */
function blockFor(css, selector, nth = 0) {
    let start = -1;
    for (let i = 0; i <= nth; i += 1) {
        start = css.indexOf(selector, start + 1);
        assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    }
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(open, -1, `unbalanced CSS rule: ${selector}`);
    assert.notEqual(close, -1, `unbalanced CSS rule: ${selector}`);
    return css.slice(open + 1, close);
}

test('rate-limit values align to the inline end', () => {
    const block = blockFor(source, '.rate-limit-details dd');
    assert.match(
        block,
        /text-align:\s*end\s*;/,
        'definition values must align to the end edge so they sit opposite ' +
        'the term when dir=rtl flips it',
    );
    assert.doesNotMatch(block, /text-align:\s*(?:left|right)/);
});

test('template check glyph pins to the inline-end corner', () => {
    const block = blockFor(source, '.template-option input:checked + .template-card::after');
    assert.match(
        block,
        /inset-inline-end:\s*var\(--space-xs\)\s*;/,
        'the non-colour check cue must stay on the content corner in RTL',
    );
    assert.doesNotMatch(block, /(?:^|[;\s])right\s*:/);
});

test('HTTP warning accent and list indent anchor to the inline start', () => {
    const plate = blockFor(source, '.http-warning-danger');
    assert.match(plate, /border-inline-start:\s*4px solid var\(--error\)\s*;/);
    assert.doesNotMatch(plate, /(?:^|[;\s])border-left\s*:/);

    const list = blockFor(source, '.http-warning-list');
    assert.match(list, /padding-inline-start:\s*var\(--space-lg\)\s*;/);
    assert.doesNotMatch(list, /(?:^|[;\s])padding-left\s*:/);
});

test('report cards anchor their accent bar to the inline start', () => {
    const cards = blockFor(source, '.report-message-preview,');
    assert.match(cards, /border-inline-start:\s*3px solid var\(--accent\)\s*;/);
    assert.doesNotMatch(cards, /(?:^|[;\s])border-left\s*:/);

    const userInfo = blockFor(source, '.report-user-info', 1);
    assert.match(userInfo, /border-inline-start-color:\s*var\(--danger\)\s*;/);
    assert.doesNotMatch(userInfo, /(?:^|[;\s])border-left-color\s*:/);
});

test('non-vacuity: no physical inline-axis declarations remain', () => {
    assert.doesNotMatch(
        source,
        /(?:^|[\s;{])(?:left|right|border-left|border-right|padding-left|padding-right|margin-left|margin-right)\s*:/m,
        'every direction-bearing declaration in this file must be logical',
    );
});
