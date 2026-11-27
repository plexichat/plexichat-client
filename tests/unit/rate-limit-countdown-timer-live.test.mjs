/**
 * A11y regression: the rate-limit dialog's "Try again in Ns" label is a
 * per-second ticking countdown. Its value must not be treated as an
 * announcement -- mark the ticking value as role=timer / aria-live=off so
 * assistive tech does not re-announce every tick, while the surrounding dialog
 * keeps its own semantics and the visible countdown keeps ticking.
 * Scalar / attribute assertions on raw source bytes only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const JS = readFileSync(
    new URL('../../src/js/ui/modal.js', import.meta.url),
    'utf8',
);

function countdownTag() {
    const line = JS.split('\n').find((l) => l.includes('id="rate-limit-countdown"'));
    assert.ok(line, 'the rate-limit countdown label must exist');
    return line;
}

test('ticking countdown is a timer, not a live announcement', () => {
    const tag = countdownTag();
    assert.match(tag, /class="rate-limit-countdown" id="rate-limit-countdown"/,
        'non-vacuity: the styled countdown label is still emitted');
    assert.match(tag, /\brole="timer"/, 'the per-second value is exposed as a timer');
    assert.match(tag, /\baria-live="off"/, 'ticks cannot re-announce');
    assert.doesNotMatch(tag, /aria-live="(polite|assertive)"/,
        'the ticking value is not a live announcement');
});

test('dialog semantics and the visible ticker are unchanged', () => {
    assert.match(JS, /modal\.setAttribute\('role', 'dialog'\)/,
        'the dialog still has role=dialog');
    assert.match(JS, /modal\.setAttribute\('aria-modal', 'true'\)/,
        'the dialog still has aria-modal=true');
    assert.match(JS, /label\.textContent = countdownLeft === 0/,
        'the visible countdown still ticks down');
    assert.match(JS, /_rateLimitCountdownTimer = setInterval\(/,
        'the ticker is still installed');
});
