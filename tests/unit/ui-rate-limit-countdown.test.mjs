// The rate-limit dialog used to show a frozen "Retry after 5s". It now ticks
// the wait down so the cooldown is visible without dismissing the dialog.
// Ticks are driven manually (no real timers) and only scalar text assertions
// are made — no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const { showRateLimitModal } = await import('../../src/js/ui/modal.js');

// Install a controllable clock plus a captured interval callback so a test can
// simulate a tick that arrives late (background-tab throttling, main-thread
// jank) instead of exactly every second.
function withFakeClock(startMs, fn) {
    const realSetInterval = globalThis.setInterval;
    const realClearInterval = globalThis.clearInterval;
    const realNow = Date.now;
    const clock = { now: startMs };
    let tick = null;
    globalThis.setInterval = (cb) => { tick = cb; return 4242; };
    globalThis.clearInterval = () => { tick = null; };
    Date.now = () => clock.now;
    try {
        fn({
            advance(ms) { clock.now += ms; },
            tick() {
                assert.equal(typeof tick, 'function', 'a ticker must be installed');
                tick();
            },
            get ticker() { return tick; },
        });
    } finally {
        globalThis.setInterval = realSetInterval;
        globalThis.clearInterval = realClearInterval;
        Date.now = realNow;
    }
}

test('the rate-limit dialog counts the cooldown down and stops at zero', () => {
    withFakeClock(1_000_000, (clock) => {
        showRateLimitModal({ endpoint: 'messages', retryAfter: 5 });

        const label = document.getElementById('rate-limit-countdown');
        assert.ok(label, 'dialog exposes a countdown label');
        assert.match(label.textContent, /Try again in 5s/);
        assert.equal(typeof clock.ticker, 'function', 'a single ticker was installed');

        clock.advance(1000);
        clock.tick();
        assert.match(label.textContent, /Try again in 4s/);
        clock.advance(3000);
        clock.tick();
        assert.match(label.textContent, /Try again in 1s/);
        clock.advance(1000);
        clock.tick();
        assert.match(label.textContent, /try again now/i);
        assert.equal(clock.ticker, null, 'ticker stops itself at zero');
    });
});

test('a throttled ticker catches up instead of showing a stale countdown', () => {
    withFakeClock(2_000_000, (clock) => {
        showRateLimitModal({ endpoint: 'messages', retryAfter: 5 });
        const label = document.getElementById('rate-limit-countdown');
        assert.match(label.textContent, /Try again in 5s/);

        // A background tab (or a blocked main thread) can delay the interval
        // far past its nominal 1s cadence. Subtracting one per tick would
        // still claim 4s remain; the deadline has already passed.
        clock.advance(10_000);
        clock.tick();
        assert.match(label.textContent, /try again now/i,
            'a late tick must resync to the real remaining time');
        assert.equal(clock.ticker, null, 'ticker stops once the deadline passed');
    });
});
