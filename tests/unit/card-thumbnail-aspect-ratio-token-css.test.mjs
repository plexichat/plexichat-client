/**
 * Card thumbnail aspect-ratio token regression.
 *
 * `.plexisuite-card-thumb` sized its reserved media frame with a hard-coded
 * literal ratio. variables.css now defines the shared `--aspect-video` token,
 * so the literal is replaced by that token with no change to the computed
 * ratio. String/scalar assertions only: both stylesheets are read as text and
 * the rule body is asserted as a string. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Exact, brace-balanced declaration body for a selector. */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

const thumb = ruleFor(css, '.plexisuite-card-thumb');

test('the --aspect-video token exists with the video ratio value', () => {
    assert.match(
        tokens,
        /--aspect-video:\s*16\s*\/\s*9\s*;/,
        'variables.css must define --aspect-video: 16 / 9',
    );
});

test('the card thumbnail uses the token instead of a literal ratio', () => {
    assert.match(
        thumb,
        /aspect-ratio:\s*var\(--aspect-video\)\s*;/,
        'card thumbnail must reserve its frame via --aspect-video',
    );
    assert.equal(
        /aspect-ratio:\s*16\s*\/\s*9\s*;/.test(thumb),
        false,
        'the hard-coded 16 / 9 ratio must be gone',
    );
});

test('computed thumbnail ratio is unchanged', () => {
    const m = /--aspect-video:\s*(\d+)\s*\/\s*(\d+)\s*;/.exec(tokens);
    assert.ok(m, 'token must resolve to a two-part ratio');
    assert.equal(Number(m[1]) / Number(m[2]), 16 / 9, 'video ratio still computes to 16 / 9');
});
