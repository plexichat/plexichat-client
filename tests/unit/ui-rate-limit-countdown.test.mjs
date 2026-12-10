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

test('the rate-limit dialog counts the cooldown down and stops at zero', () => {
    const realSetInterval = globalThis.setInterval;
    const realClearInterval = globalThis.clearInterval;
    let tick = null;
    globalThis.setInterval = (fn) => { tick = fn; return 4242; };
    globalThis.clearInterval = () => { tick = null; };

    try {
        showRateLimitModal({ endpoint: 'messages', retryAfter: 5 });

        const label = document.getElementById('rate-limit-countdown');
        assert.ok(label, 'dialog exposes a countdown label');
        assert.match(label.textContent, /Try again in 5s/);
        assert.equal(typeof tick, 'function', 'a single ticker was installed');

        tick();
        assert.match(label.textContent, /Try again in 4s/);
        tick(); tick(); tick();
        assert.match(label.textContent, /Try again in 1s/);
        tick();
        assert.match(label.textContent, /try again now/i);
        assert.equal(tick, null, 'ticker stops itself at zero');
    } finally {
        globalThis.setInterval = realSetInterval;
        globalThis.clearInterval = realClearInterval;
    }
});
