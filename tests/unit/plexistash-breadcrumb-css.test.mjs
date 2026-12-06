/**
 * PlexiStash collection breadcrumb - scalar CSS-text assertions only.
 *
 * renderStashBreadcrumb() (src/js/suite/apps/plexistash/stash-home.js) builds
 * the collection-path nav with four classes: plexistash-breadcrumb, -root,
 * -separator and -current. None had a CSS rule anywhere in the committed
 * tree, so the bare inline run rendered "All collections/Collection" with no
 * space around the slash, the root button had no link affordance/hover, and
 * long collection names did not truncate. plexistash.css now lays the row out
 * as a token-spaced line with themed link/current ink. No other PlexiStash
 * surface is touched. Scalar assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/suite/apps/plexistash/stash-home.js');

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

const EMITTED = [
    'plexistash-breadcrumb',
    'plexistash-breadcrumb-root',
    'plexistash-breadcrumb-separator',
    'plexistash-breadcrumb-current',
];

test('dashboard emits all four breadcrumb classes (non-vacuity)', () => {
    for (const name of EMITTED) {
        assert.match(js, new RegExp(`className\\s*=\\s*['"]${name}['"]`), `renderer must emit ${name}`);
    }
});

test('every emitted breadcrumb class has a CSS rule', () => {
    for (const name of EMITTED) {
        assert.doesNotThrow(() => blockFor(`.${name}`), `.${name} must have a rule`);
    }
});

test('breadcrumb nav is a token-spaced, truncating line', () => {
    const rule = blockFor('.plexistash-breadcrumb');
    assert.match(rule, /display:\s*flex\s*;/, 'single-line breadcrumb');
    assert.match(rule, /align-items:\s*center\s*;/, 'crumbs vertically centred');
    assert.match(rule, /gap:\s*var\(--space-xs\)\s*;/, 'token gap between crumbs');
    assert.match(rule, /min-width:\s*0\s*;/, 'flex item may shrink');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token type size');
});

test('root crumb reads as a themed link with hover affordance', () => {
    const base = blockFor('.plexistash-breadcrumb-root');
    assert.match(base, /background:\s*transparent\s*;/, 'no UA button fill');
    assert.match(base, /border:\s*0\s*;/, 'no UA button border');
    assert.match(base, /color:\s*var\(--text-secondary\)\s*;/, 'secondary ink');
    assert.match(base, /padding:\s*2px 6px\s*;/, 'tappable link padding');
    assert.match(base, /font-size:\s*inherit\s*;/, 'inherits breadcrumb size');
    const hover = blockFor('.plexistash-breadcrumb-root:hover');
    assert.match(hover, /color:\s*var\(--accent-ink\)\s*;/, 'theme-aware accent ink on hover');
    assert.match(hover, /background:\s*var\(--accent-soft\)\s*;/, 'accent wash on hover');
});

test('separator is muted and current crumb is emphasised and truncates', () => {
    assert.match(blockFor('.plexistash-breadcrumb-separator'), /color:\s*var\(--text-muted\)\s*;/);
    const current = blockFor('.plexistash-breadcrumb-current');
    assert.match(current, /color:\s*var\(--text-primary\)\s*;/, 'current uses primary ink');
    assert.match(current, /font-weight:\s*600\s*;/, 'current is emphasised');
    assert.match(current, /overflow:\s*hidden\s*;/, 'clip long names');
    assert.match(current, /text-overflow:\s*ellipsis\s*;/, 'ellipsise long names');
    assert.match(current, /white-space:\s*nowrap\s*;/, 'keep crumb on one line');
});

test('breadcrumb fix introduces no hard-coded colours', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const name of EMITTED) {
        assert.doesNotMatch(blockFor(`.${name}`), noHex, `.${name} must use theme tokens`);
    }
    assert.doesNotMatch(blockFor('.plexistash-breadcrumb-root:hover'), noHex, 'hover must use theme tokens');
});

test('already-fixed context bar surface remains intact', () => {
    assert.match(blockFor('.plexistash-contextbar'), /display:\s*flex\s*;/, 'context bar still a flex row');
    assert.match(blockFor('.plexistash-context-title'), /font-size:\s*var\(--text-sm\)\s*;/,
        'non-collection title styling preserved');
});
