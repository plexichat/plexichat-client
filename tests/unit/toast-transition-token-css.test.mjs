/**
 * Toast leave-fade transition -- motion-token consistency regression.
 *
 * `.toast.is-leaving` in components/toast-center.css hard-coded
 * `transition: opacity 0.2s ease, transform 0.2s ease;`, an exact duplicate of
 * the `--transition` motion token (`0.2s ease`) defined in base/variables.css.
 * Both tweens now bind to `var(--transition)`. Computed timing is unchanged
 * and the existing prefers-reduced-motion cancellation is left intact.
 *
 * String/scalar stylesheet assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/components/toast-center.css', import.meta.url), 'utf8');
const TOKENS = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const SELECTOR = '.toast.is-leaving';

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

const leave = ruleBody(CSS, SELECTOR);

test('the audited literal duplicated the --transition token (non-vacuity)', () => {
    assert.match(TOKENS, /--transition:\s*0\.2s ease\s*;/,
        '--transition is exactly 0.2s ease, the replaced literal');
    assert.doesNotMatch(CSS, /transition:\s*opacity 0\.2s ease/,
        'the hard-coded duplicate is gone from the stylesheet');
});

test('.toast.is-leaving binds both tweens to --transition', () => {
    assert.match(leave,
        /transition:\s*opacity\s+var\(--transition\),\s*transform\s+var\(--transition\)\s*;/,
        'opacity and transform use the motion token');
    assert.equal((leave.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(leave, /\b(?:0\.2s|200ms|ease|cubic-bezier)\b/i,
        'no hard-coded duration or timing function remains on the rule');
});

test('computed timing is preserved by the token definition', () => {
    const m = /--transition:\s*([\d.]+)s\s+ease\s*;/.exec(TOKENS);
    assert.ok(m, '--transition must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.2, 'computed duration is still 0.2s');
});

test('leave-state geometry and pointer handling are unchanged', () => {
    assert.match(leave, /opacity:\s*0\s*;/, 'hidden opacity unchanged');
    assert.match(leave, /transform:\s*translateX\(12px\)\s*;/, 'slide offset unchanged');
    assert.match(leave, /pointer-events:\s*none\s*;/, 'pointer-events cue unchanged');
});

test('the existing reduced-motion cancellation is intact', () => {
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
    assert.match(block, /\.toast\.is-leaving\s*\{[^}]*transition:\s*none\s*;/,
        'the leave tween must still be cancelled under reduced motion');
});
