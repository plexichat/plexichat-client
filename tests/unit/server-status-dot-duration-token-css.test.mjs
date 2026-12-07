/**
 * Duration-token regression for the inline server-reachability dot.
 *
 * `.server-status-dot` (components/inputs.css) tweened `background` with the
 * hard-coded literal `0.3s ease`, which duplicates the
 * `--transition-slow: 0.3s ease` token defined in base/variables.css. The
 * literal is replaced by that token; the duration (0.3s) and the `ease`
 * timing function are unchanged, and the file's existing
 * prefers-reduced-motion cancellation for `.server-status-dot.checking` is
 * left intact.
 *
 * String/scalar stylesheet assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8');
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const SELECTOR = '.server-status-dot';

/** Exact, brace-balanced declaration body for a selector. */
function ruleBody(source, selector) {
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
    assert.fail('unterminated block');
}

const dot = ruleBody(CSS, SELECTOR);

test('variables.css defines the slow transition token at 0.3s ease', () => {
    assert.match(TOKENS, /--transition-slow:\s*0\.3s\s+ease\s*;/,
        '--transition-slow must be 0.3s ease');
});

test('the server-status dot uses the token, not a hard-coded literal', () => {
    assert.match(dot, /transition:\s*background\s+var\(--transition-slow\)\s*;/,
        'the dot must tween background with var(--transition-slow)');
    assert.equal(/\b0\.3s\s+ease\b/.test(dot), false,
        'the hard-coded 0.3s ease literal must be gone');
});

test('computed timing is preserved', () => {
    assert.match(TOKENS, /--transition-slow:\s*0\.3s\s+ease\s*;/,
        'token must resolve to 0.3s ease');
    assert.match(dot, /var\(--transition-slow\)/, 'the timing token is referenced');
});

test('the reduced-motion cancellation is intact', () => {
    const at = CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(at !== -1, 'a reduced-motion block must remain');
    const start = CSS.indexOf('{', at);
    let depth = 0;
    let end = -1;
    for (let i = start; i < CSS.length; i += 1) {
        if (CSS[i] === '{') depth += 1;
        else if (CSS[i] === '}') {
            depth -= 1;
            if (depth === 0) { end = i; break; }
        }
    }
    assert.ok(end !== -1, 'reduced-motion block must be balanced');
    const block = CSS.slice(start, end + 1);
    assert.match(block,
        /\.server-status-dot\.checking\s*\{[^}]*animation:\s*none\s*!important\s*;/,
        'the checking dot must still cancel its loop under reduced motion');
});
