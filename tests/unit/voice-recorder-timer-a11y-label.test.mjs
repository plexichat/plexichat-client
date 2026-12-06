/**
 * A11y regression: the voice recorder elapsed-time counter is an ARIA timer
 * with aria-live="off", so its once-a-second visual ticks no longer flood a
 * live region -- but it exposed no accessible name carrying the duration at
 * all. The timer now has an aria-label that spells out the elapsed duration,
 * refreshed only at a meaningful transition (minute boundary) rather than on
 * every tick. Scalar/attribute assertions only -- no DOM deep-diff.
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

test('timer span keeps timer role and adds a human-readable duration label', () => {
    const tag = timerTag();
    assert.match(tag, /role="timer"/, 'duration span exposes the ARIA timer role');
    assert.match(tag, /aria-live="off"/, 'per-second ticks are not auto-announced');
    assert.match(tag, /aria-label="Recording duration:/, 'timer has an accessible duration label');
});

test('visible elapsed text still ticks every second', () => {
    assert.match(SRC, /querySelector\('#voice-rec-timer'\)/, 'timer element is read from the panel');
    assert.match(
        SRC,
        /setInterval\(\(\)\s*=>\s*\{[\s\S]*?timerEl\.textContent\s*=/,
        'the visible timer text is updated on an interval',
    );
});

test('the accessible duration label is initialised on open', () => {
    assert.match(
        SRC,
        /timerEl\.setAttribute\('aria-label',\s*'Recording duration: 0 seconds'\)/,
        'the label is reset to zero seconds when a recording starts',
    );
});

test('accessible duration label is refreshed only at minute boundaries', () => {
    assert.match(
        SRC,
        /if\s*\(min\s*!==\s*lastAnnouncedMinute\)\s*\{[\s\S]*?timerEl\.setAttribute\(\s*'aria-label'/,
        'the aria-label update is guarded by a minute-transition check',
    );
    assert.match(
        SRC,
        /lastAnnouncedMinute\s*=\s*min/,
        'the announced minute is tracked so the label does not churn on each tick',
    );
    assert.match(
        SRC,
        /minLabel\s*=\s*min\s*===\s*1\s*\?\s*'minute'\s*:\s*'minutes'/,
        'the label pluralises the minute wording',
    );
    assert.match(
        SRC,
        /Recording duration: \$\{min\} \$\{minLabel\}/,
        'the announced label spells out the elapsed duration',
    );
    // Exactly two label writes: the initial reset and the single guarded
    // minute-boundary refresh -- never a per-tick aria-label write.
    const writes = SRC.match(/timerEl\.setAttribute\(\s*'aria-label'/g) || [];
    assert.equal(writes.length, 2, 'only the initial reset and guarded refresh write the label');
    assert.equal(
        (SRC.match(/Recording duration:/g) || []).length,
        3,
        'markup label, initial reset, and guarded refresh are all present',
    );
});

test('surrounding recording status region is left untouched', () => {
    assert.match(
        SRC,
        /class="voice-recorder-status"\s+role="status"\s+aria-live="polite"/,
        'the previously fixed status region remains a polite live region',
    );
});
