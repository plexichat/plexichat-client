/**
 * Guards the server-emoji list's empty-state rule.
 *
 * `loadServerEmoji()` (server-settings-data.js) paints its zero-emoji state as
 * `<div class="empty">` inside `#server-emoji-list`, whose `.emoji-list` rule
 * is an `auto-fill minmax(80px, 1fr)` grid. Bare `.empty` had no rule anywhere
 * in the committed cascade, so the message sat in one 80px track in default
 * ink. emoji-picker.css now spans the full row and uses existing tokens.
 *
 * Read the stylesheet and renderer as text — scalar/attribute assertions only,
 * no DOM construction and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const js = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact selector (brace-balanced). */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('the app JS emits the bare .empty state class into the emoji list', () => {
    assert.equal(js.includes('class="empty"'), true,
        'renderer no longer paints the .empty state');
});

test('emoji-picker.css has a rule for the emitted .empty state', () => {
    const block = blockFor('.emoji-list .empty');
    assert.ok(block.length > 0, 'empty-state rule must have declarations');
});

test('the empty message spans the full auto-fill grid row', () => {
    assert.match(blockFor('.emoji-list .empty'), /grid-column:\s*1\s*\/\s*-1\s*;/);
});

test('the empty state uses existing design tokens and centred alignment', () => {
    const block = blockFor('.emoji-list .empty');
    assert.match(block, /padding:\s*var\(--space-lg\)\s+var\(--space-md\)\s*;/);
    assert.match(block, /color:\s*var\(--text-muted\)\s*;/);
    assert.match(block, /text-align:\s*center\s*;/);
});
