/**
 * Voice recorder status row - scalar CSS-text assertions only.
 *
 * `showVoiceRecorder()` (src/js/features/voice/index.js) appends a
 * `.voice-recorder-panel` to `#message-input-container` with five classes:
 * `voice-recorder-panel`, `voice-recorder-inner`, `voice-recorder-status`,
 * `voice-rec-dot` and `voice-recorder-actions`. None of them had a CSS rule
 * anywhere in the committed tree, so the recorder dot was an empty inline
 * span (invisible) and the timer / Cancel / Send controls had no alignment or
 * spacing. voice.css now gives the row a token-backed surface and lays it out
 * as one status bar. No other voice or composer surface is touched.
 * Scalar / attribute assertions only (no DOM, no deep diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/voice.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/features/voice/index.js', import.meta.url),
    'utf8',
);
const USER_PANEL = readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
);
const MESSAGES = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);

/** Declaration body of a single-selector rule, ignoring comments. */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

/** Declaration bodies of every `@media (forced-colors: active)` block. */
function forcedColorsBlocks(source) {
    const needle = '@media (forced-colors: active)';
    const bodies = [];
    let from = 0;
    while (true) {
        const start = source.indexOf(needle, from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        assert.notEqual(open, -1, 'forced-colors block has no opening brace');
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors media block');
        bodies.push(source.slice(open + 1, end));
        from = end + 1;
    }
    return bodies;
}

/**
 * The forced-colors block that covers `selector`. Sources can hold several
 * blocks (a search-highlight block precedes the recorder one in voice.css),
 * so matching the first block in the file is not enough.
 */
function forcedColorsBlock(source, selector) {
    const block = forcedColorsBlocks(source).find((body) => body.includes(selector));
    assert.ok(block, `expected a forced-colors rule covering ${selector}`);
    return block;
}

const EMITTED = [
    ['voice-recorder-panel', /className\s*=\s*['"]voice-recorder-panel['"]/],
    ['voice-recorder-inner', /class=["']voice-recorder-inner["']/],
    ['voice-recorder-status', /class=["']voice-recorder-status["']/],
    ['voice-rec-dot', /class=["']voice-rec-dot["']/],
    ['voice-recorder-actions', /class=["']voice-recorder-actions["']/],
];

test('renderer actually emits the recorder status row classes (non-vacuity)', () => {
    for (const [name, pattern] of EMITTED) {
        assert.match(JS, pattern, `showVoiceRecorder must emit ${name}`);
    }
});

test('every emitted recorder class has a CSS rule', () => {
    for (const [name] of EMITTED) {
        assert.doesNotThrow(
            () => blockFor(CSS, `.${name}`),
            `.${name} must have a rule in features/voice.css`,
        );
    }
});

test('recording dot has a visible token-coloured box', () => {
    const rule = blockFor(CSS, '.voice-rec-dot');
    assert.match(rule, /width:\s*10px\s*;/, 'dot needs an explicit width');
    assert.match(rule, /height:\s*10px\s*;/, 'dot needs an explicit height');
    assert.match(rule, /flex:\s*0 0 auto\s*;/, 'dot must not be squeezed by the timer');
    assert.match(rule, /border-radius:\s*var\(--radius-full\)\s*;/, 'dot stays round via a token');
    assert.match(rule, /background:\s*var\(--danger\)\s*;/, 'live state uses the danger theme token');
});

test('recorder row is a token-spaced single line', () => {
    const panel = blockFor(CSS, '.voice-recorder-panel');
    assert.match(panel, /padding:\s*var\(--space-2\)\s+var\(--message-padding-left/, 'composer-gutter token padding');
    assert.match(panel, /border-top:\s*1px\s+solid\s+var\(--border\)\s*;/, 'token hairline separates the row');
    assert.match(panel, /background:\s*var\(--bg-secondary\)\s*;/, 'token surface');

    const inner = blockFor(CSS, '.voice-recorder-inner');
    assert.match(inner, /display:\s*flex\s*;/, 'row is a flex line');
    assert.match(inner, /align-items:\s*center\s*;/, 'status and actions vertically centred');
    assert.match(inner, /gap:\s*var\(--space-xs\)\s+var\(--space-3\)\s*;/, 'token row and column gaps between status and actions');

    const status = blockFor(CSS, '.voice-recorder-status');
    assert.match(status, /display:\s*flex\s*;/, 'dot and timer share a line');
    assert.match(status, /gap:\s*var\(--space-2\)\s*;/, 'token gap between dot and timer');
    assert.match(status, /font-size:\s*var\(--text-sm\)\s*;/, 'timer uses a token type size');

    const actions = blockFor(CSS, '.voice-recorder-actions');
    assert.match(actions, /display:\s*flex\s*;/, 'buttons share a line');
    assert.match(actions, /gap:\s*var\(--space-2\)\s*;/, 'token gap between buttons');
    assert.match(actions, /margin-left:\s*auto\s*;/, 'actions stay at the row end');
});

test('recorder fix introduces no hard-coded colours', () => {
    for (const [name] of EMITTED) {
        const rule = blockFor(CSS, `.${name}`);
        assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
            `.${name} must use theme tokens`);
    }
});

test('dot survives forced-colors like the voice recording dot', () => {
    const block = forcedColorsBlock(CSS, '.voice-rec-dot');
    assert.equal(block.includes('.voice-rec-dot'), true,
        'the recorder dot must be covered by the forced-colors rule');
    assert.match(block, /background:\s*Highlight\s*;/, 'system-colour fill');
    assert.match(block, /border:\s*1px\s+solid\s+CanvasText\s*;/, 'CanvasText edge keeps it visible');
});

test('already-fixed surfaces remain intact', () => {
    assert.match(blockFor(USER_PANEL, '.recording-dot'), /background:\s*var\(--error\)\s*;/,
        'voice-channel recording dot base fix preserved');
    assert.equal(forcedColorsBlock(USER_PANEL, '.recording-dot').includes('.recording-dot'), true,
        'voice-channel recording dot forced-colors fix preserved');
    assert.match(blockFor(MESSAGES, '.typing-indicator'), /display:\s*flex\s*;/,
        'typing indicator row fix preserved');
});
