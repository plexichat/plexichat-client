/**
 * WCAG 1.4.10 reflow guard for the voice recorder status row.
 *
 * `.voice-recorder-inner` was a `display:flex` row with a fixed
 * `gap: var(--space-3)` and no wrapping. showVoiceRecorder() mounts two
 * labelled segments in it: the recording-state group (live dot + timer) and
 * the Cancel / Send action cluster pinned right with `margin-left: auto`.
 * The message composer narrows at 320px / 200% zoom, where the action cluster
 * could not stack beneath the state -- its buttons lost alignment and were
 * pushed out of view. The fix wraps the row onto token-spaced lines
 * (`flex-wrap: wrap`, `column-gap: var(--space-3)` = old 12px,
 * `row-gap: var(--space-xs)`) while each labelled segment stays one line.
 * Geometry only: colours, type, padding and the segment set are untouched.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/voice.css', import.meta.url), 'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/features/voice/index.js', import.meta.url), 'utf8',
);
const TOKENS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8',
);

const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

function blockFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

function blockContaining(needle) {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        if (match[1].includes(needle)) return match[2];
    }
    assert.fail(`missing CSS rule containing: ${needle}`);
}

test('source recorder row stays a token-spaced flex row', () => {
    const row = blockFor('.voice-recorder-inner');
    assert.match(row, /display:\s*flex\b/, 'segments stay a flex row');
    assert.match(row, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(row, /min-width:\s*0\s*;/, 'row may shrink below min-content');
    assert.match(row, /column-gap:\s*var\(--space-3\)\s*;/, 'column gap stays 12px, token-backed');
});

test('recorder row reflows its segments onto token-spaced rows', () => {
    const row = blockFor('.voice-recorder-inner');
    assert.match(row, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow composer');
    assert.doesNotMatch(row, /flex-wrap:\s*nowrap\b/);
    assert.match(row, /row-gap:\s*var\(--space-xs\)\s*;/, 'wrapped rows use a token-backed gap');
    assert.doesNotMatch(row, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('each labelled recorder segment stays a single line when wrapped', () => {
    const seg = blockContaining('.voice-recorder-actions > *');
    assert.match(seg, /white-space:\s*nowrap\b/, 'Cancel / Send buttons stay atomic');
    const state = blockContaining('.voice-recorder-status');
    assert.match(state, /white-space:\s*nowrap\b/, 'dot + timer state stays atomic');
});

test('spacing tokens resolve to the old column gap and the new row gap', () => {
    assert.match(TOKENS, /--space-3:\s*12px\s*;/, '--space-3 must remain 12px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
});

test('live markup mounts the multi-segment recorder row', () => {
    assert.match(JS, /class=["']voice-recorder-inner["']/, 'missing recorder row');
    assert.match(JS, /class=["']voice-recorder-status["']/, 'missing state segment');
    assert.match(JS, /voice-rec-dot/, 'state carries a live dot');
    assert.match(JS, /voice-rec-timer/, 'state carries a timer label');
    assert.match(JS, /class=["']voice-recorder-actions["']/, 'missing action cluster');
    assert.match(JS, /voice-rec-cancel-btn[^<]*>\s*Cancel/, 'Cancel is a labelled button');
    assert.match(JS, /voice-rec-send-btn[^<]*>\s*Send/, 'Send is a labelled button');
});
