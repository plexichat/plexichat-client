/**
 * A11y regression: the voice recorder elapsed-time counter ticked once a
 * second inside a `role="status" aria-live="polite"` region, so assistive tech
 * re-announced "0:01", "0:02", ... on every tick and drowned out other status
 * messages. A ticking duration is an ARIA `timer` whose live value is opt-in,
 * so the span now carries role="timer" aria-live="off" while the surrounding
 * status region stays polite. Scalar/attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/features/voice/index.js', import.meta.url), 'utf8');

function timerTag() {
    const match = SRC.match(/<span\s+id="voice-rec-timer"[^>]*>/);
    assert.ok(match, 'the recorder timer span is present');
    return match[0];
}

test('elapsed counter still ticks', () => {
    assert.match(SRC, /querySelector\('#voice-rec-timer'\)/, 'timer element is read from the panel');
    assert.match(
        SRC,
        /setInterval\(\(\)\s*=>\s*\{[\s\S]*?timerEl\.textContent\s*=/,
        'the visible timer text is updated on an interval',
    );
});

test('elapsed counter is a timer, not a live region', () => {
    const tag = timerTag();
    assert.match(tag, /role="timer"/, 'duration span exposes the ARIA timer role');
    assert.match(tag, /aria-live="off"/, 'per-second ticks are not auto-announced');
});

test('surrounding status region still announces recording state politely', () => {
    assert.match(
        SRC,
        /class="voice-recorder-status"\s+role="status"\s+aria-live="polite"/,
        'the status region remains a polite live region',
    );
});
