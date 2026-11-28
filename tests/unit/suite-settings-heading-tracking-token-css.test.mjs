/**
 * Focused CSS guard: the small uppercase suite-settings section label takes
 * its tracking from the shared --tracking-caps token instead of a hard-coded
 * 0.08em. The token resolves to the same 0.08em at :root and no theme
 * overrides it, so this substitution is appearance-preserving.
 *
 * String/scalar assertions only — no happy-dom DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in suite-shell.css`);
    const open = source.indexOf('{', at);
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

test('--tracking-caps is the existing 0.08em caps-tracking token', () => {
    assert.match(tokens, /--tracking-caps:\s*0\.08em\s*;/);
    assert.doesNotMatch(tokens, /--tracking-caps:\s*var\(/);
});

test('.suite-settings-heading takes caps tracking from the token', () => {
    const body = ruleBody(css, '.suite-settings-heading');
    assert.match(body, /letter-spacing:\s*var\(--tracking-caps\)\s*;/);
    assert.doesNotMatch(body, /letter-spacing:\s*0\.08em\s*;/);
    assert.match(body, /text-transform:\s*uppercase\s*;/);
    assert.match(body, /font-size:\s*10px\s*;/);
});
