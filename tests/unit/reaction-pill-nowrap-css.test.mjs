/**
 * Reaction-pill wrap regression - scalar CSS-text assertions only.
 *
 * `message-renderer.js` emits each reaction as an inline-flex
 * `<button class="reaction">` holding a `.reaction-emoji` and a
 * `.reaction-count`. The `.message-reactions` container already wraps whole
 * chips (`flex-wrap: wrap`), but the chips themselves had no
 * `white-space: nowrap`: a squeezed group (narrow viewport, or a long
 * custom-emoji fallback name rendered as `:name:`) could shrink a chip below
 * its content width and break the emoji + count onto two lines, deforming the
 * pill. `white-space: nowrap` keeps each chip single-line while the container
 * still moves whole chips; no colour, sizing or spacing token changes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    let prev = start - 1;
    while (prev >= 0 && /\s/.test(plain[prev])) prev -= 1;
    assert.notEqual(plain[prev], ',', `${selector} must be an exact selector, not a group member`);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('reaction chips keep their label on one line', () => {
    assert.match(
        blockFor('.reaction'),
        /white-space:\s*nowrap\s*;/,
        'each reaction chip must not wrap its emoji + count onto a second line',
    );
});

test('whole chips still wrap in the reaction group', () => {
    assert.match(
        blockFor('.message-reactions'),
        /flex-wrap:\s*wrap\s*;/,
        'the container must still wrap whole chips, not the text inside them',
    );
});

test('base chip layout is otherwise unchanged', () => {
    const chip = blockFor('.reaction');
    assert.match(chip, /display:\s*inline-flex\s*;/);
    assert.match(chip, /align-items:\s*center\s*;/);
    assert.match(chip, /gap:\s*6px\s*;/);
    assert.match(chip, /min-height:\s*24px\s*;/);
    assert.match(chip, /padding:\s*2px\s*9px\s*;/);
});
