/**
 * Touch-target regression for the mobile navigation hamburger
 * (`.mobile-menu-btn`).
 *
 * On the mobile layout the hamburger is the only way to open the channel
 * drawer, but it was never included in the 44px coarse-pointer floor that
 * responsive.css applies to the header controls
 * (`body.mobile-layout .content-header-actions .header-action-btn/.icon-btn`):
 * the button carries neither class, and its own box is just 8px padding
 * around a 1em Phosphor glyph -- measured 30x30 in Chromium at 320/375/768/
 * 1024px. The neighbouring controls are 44x44, so the primary nav control
 * was the smallest target in the header. The fix raises only the invisible
 * hit box; padding, ink and glyph size are unchanged.
 *
 * Stylesheet text assertions only (scalar/boolean, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const responsive = readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);
const buttons = readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);

/** Every flat rule block in a stylesheet, as { selector, body }. */
function flatRules(source) {
    const rules = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
    let match;
    while ((match = re.exec(clean)) !== null) {
        rules.push({ selector: match[1], body: match[2] });
    }
    return rules;
}

/** Normalised selector list of a rule prelude. */
function selectorsOf(rule) {
    return rule.selector
        .split(',')
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
}

/** All rules whose selector list contains the exact selector. */
function rulesFor(source, selector) {
    return flatRules(source).filter((r) => selectorsOf(r).includes(selector));
}

/** Declared px length for one property, or null. */
function declaredPx(block, property) {
    const match = new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`).exec(block);
    if (!match) return null;
    const literal = match[1].trim().match(/^([\d.]+)px$/);
    return literal ? Number(literal[1]) : null;
}

const mobileSelector = 'body.mobile-layout .mobile-menu-btn';
const [mobileRule] = rulesFor(responsive, mobileSelector);
assert.ok(mobileRule, `${mobileSelector} not found`);

test('the hamburger meets the 44px mobile touch floor', () => {
    const width = declaredPx(mobileRule.body, 'min-width');
    const height = declaredPx(mobileRule.body, 'min-height');
    assert.equal(width !== null && width >= 44, true,
        `expected at least 44px target width, got ${width}`);
    assert.equal(height !== null && height >= 44, true,
        `expected at least 44px target height, got ${height}`);
});

test('the hit-box floor is scoped to the mobile layout', () => {
    const unsized = rulesFor(responsive, '.mobile-menu-btn').filter((rule) => (
        declaredPx(rule.body, 'min-width') !== null
        || declaredPx(rule.body, 'min-height') !== null
    ));
    assert.deepEqual(unsized, [], 'no bare .mobile-menu-btn rule may set a hit-box size');
});

test('the visible hamburger appearance is unchanged', () => {
    const base = rulesFor(buttons, '.mobile-menu-btn')
        .find((rule) => /padding\s*:/.test(rule.body));
    assert.ok(base, 'base .mobile-menu-btn rule with padding exists');
    assert.match(base.body, /padding:\s*var\(--space-sm\)\s*;/,
        'padding stays on the existing token');
    assert.equal(/(^|[;\s])(min-)?width\s*:/.test(base.body), false,
        'the base rule still declares no width');
    const [glyph] = rulesFor(buttons, '.mobile-menu-btn svg');
    assert.ok(glyph, 'glyph rule exists');
    assert.equal(declaredPx(glyph.body, 'width'), 24, 'glyph width unchanged');
    assert.equal(declaredPx(glyph.body, 'height'), 24, 'glyph height unchanged');
});
