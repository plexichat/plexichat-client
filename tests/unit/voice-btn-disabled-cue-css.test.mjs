/**
 * Voice-panel button disabled-state regression.
 *
 * `toggleVideo()` in src/js/voice/connection.js disables `#voice-video-btn`
 * (a `.voice-btn`) while getUserMedia is pending and re-enables it in the
 * finally path. buttons.css had no `.voice-btn:disabled` rule, so the busy
 * control kept its enabled pointer cursor and its hover wash and still read
 * as clickable. This reads the CSS/JS as text and asserts the disabled state
 * gained a token-backed dashed outline (a non-colour cue), a not-allowed
 * cursor and a hover companion, while the enabled rules are untouched.
 * Scalar/string assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);
const connectionJs = readFileSync(
    new URL('../../src/js/voice/connection.js', import.meta.url),
    'utf8',
);
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-balanced declaration block that follows `needle` in a prelude. */
function blockContaining(needle) {
    const at = plain.indexOf(needle);
    assert.notEqual(at, -1, `${needle} not found in buttons.css`);
    const open = plain.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block after ${needle}`);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced declaration block after ${needle}`);
}

test('the JS-applied disabled state has a matching CSS rule', () => {
    assert.ok(
        plain.includes('.voice-btn:disabled'),
        'a :disabled rule for .voice-btn must exist',
    );
    assert.ok(
        plain.includes('.voice-btn:disabled:hover'),
        'the :disabled:hover companion must override the enabled hover wash',
    );
});

test('disabled voice button carries a non-colour shape cue and mute tokens', () => {
    const block = blockContaining('.voice-btn:disabled,');
    assert.match(block, /outline:\s*1px dashed var\(--border-strong\)\s*;/, 'dashed outline cue');
    assert.match(block, /outline-offset:\s*-1px\s*;/, 'inset outline stays layout-neutral');
    assert.match(block, /cursor:\s*not-allowed\s*;/, 'not-allowed cursor');
    assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/, 'muted surface token');
    assert.match(block, /color:\s*var\(--text-muted\)\s*;/, 'muted ink token');
    assert.doesNotMatch(block, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i, 'no magic colour value');
});

test('the dashed cue is scoped to :disabled only', () => {
    for (const selector of ['.voice-btn {', '.voice-btn:hover {', '.voice-btn.active {']) {
        const block = blockContaining(selector);
        assert.doesNotMatch(block, /dashed|not-allowed/, `${selector} must stay enabled-looking`);
    }
});

test('the disabled styling is backed by actual JS usage', () => {
    assert.match(
        connectionJs,
        /videoBtn\.disabled = true;/,
        'toggleVideo must disable the video button while it is busy',
    );
    assert.match(
        connectionJs,
        /btn\.disabled = false;/,
        'the finally path must re-enable the control',
    );
});
