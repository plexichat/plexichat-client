/**
 * Compact message rows stay denser than full rows.
 *
 * features/messages.css owns the grouped-continuation rhythm (`.message-compact`
 * rows collapse to 1-2px and the last row of a group keeps 10px) and the
 * `body.compact-mode` density toggle. Two higher-specificity rules defeated
 * both:
 *   - themes/next.css re-declared the base `.message` padding at (0,2,1) and is
 *     imported after messages.css, so every grouping rule (0,2,0) lost and a
 *     continuation row was spaced exactly like a full row;
 *   - `body.compact-mode .message` (0,2,1) repeated the base 6px padding, so
 *     the density toggle only shrank the avatar -- and it re-inflated grouped
 *     rows whenever it was on.
 *
 * Scalar CSS assertions only: the stylesheets are read as text and the
 * cascade is applied by hand. No DOM is built.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const strip = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

const messagesCss = strip(read('../../src/css/features/messages.css'));
const nextCss = strip(read('../../src/css/themes/next.css'));
const variablesCss = strip(read('../../src/css/base/variables.css'));

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

/** Last declaration wins, matching the cascade for equal specificity. */
function declarations(block) {
    const result = {};
    for (const match of block.matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)) {
        result[match[1]] = match[2].trim();
    }
    return result;
}

function px(value, label) {
    const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value ?? '');
    assert.ok(match, `${label}: expected a px length, got ${value}`);
    return Number(match[1]);
}

const base = declarations(blockFor(messagesCss, '.message'));
const baseTop = px(base.padding.split(/\s+/)[0], 'base padding-top');
const compactMode = declarations(
    blockFor(messagesCss, 'body.compact-mode .message:not(.message-compact, .message-system)'),
);

test('the Next layout leaves row padding to the message feature rules', () => {
    const next = declarations(blockFor(nextCss, 'body.theme-next .message'));
    assert.equal(next.padding, undefined, 'next.css must not re-pin the row padding');
    assert.equal(next['padding-top'], undefined, 'no longhand escape either');
    assert.equal(next['padding-bottom'], undefined, 'no longhand escape either');
    assert.equal(next['padding-inline'], undefined, 'no logical-property escape either');
    assert.equal(next.margin, '0', 'margin stays zero so the virtual list measures exact heights');
    assert.equal(next['content-visibility'], 'auto', 'containment remains the theme row rule');
});

test('grouped continuation rows collapse below a full row', () => {
    const first = declarations(blockFor(messagesCss, '.message + .message-compact'));
    const middle = declarations(blockFor(messagesCss, '.message-compact + .message-compact'));
    assert.ok(px(first['padding-top'], 'first compact top') < baseTop,
        'the row after a full row must tighten');
    assert.ok(px(middle['padding-top'], 'middle compact top') < baseTop,
        'a continuation row must tighten');
    assert.ok(px(middle['padding-bottom'], 'middle compact bottom') < baseTop,
        'a continuation row must tighten on both sides');
});

test('compact mode scopes its padding away from grouped and system rows', () => {
    // blockFor() above already proves both :not() arguments are present: the
    // selector is matched exactly, so a bare `body.compact-mode .message`
    // re-inflating the grouped rows would fail to resolve this block.
    const token = /--space-3xs:\s*(-?\d+(?:\.\d+)?px)\s*;/.exec(variablesCss);
    assert.ok(token, '--space-3xs must stay a px token');
    assert.equal(compactMode['padding-top'], 'var(--space-3xs)');
    assert.equal(compactMode['padding-bottom'], 'var(--space-3xs)');
    assert.ok(px(token[1], '--space-3xs') < baseTop,
        'compact mode must actually reduce the row padding');
});
