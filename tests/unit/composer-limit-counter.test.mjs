/**
 * Composer character-limit feedback regression.
 *
 * The shared #message-input accepted unbounded text and kept Send enabled, so
 * an over-limit message was only rejected after a round trip to the server.
 * composer-limit.js now resolves the account's limit, paints a compact
 * counter as the limit approaches, disables Send while over and blocks the
 * submit event. The counter is refreshed for programmatic value changes too
 * (they emit no `input`): the composer's `composer:resize` event and the
 * send button's aria-busy/disabled flips are followed here.
 *
 * Scalar assertions only; the DOM check reads individual attributes/text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

import {
    COMPOSER_HARD_LIMIT,
    normalizeComposerLimit,
    resolveComposerLimit,
    composerLimitState,
    composerCounterText,
    composerCounterLabel,
    composerLimitError,
    installComposerLimit,
} from '../../src/js/app/composer-limit.js';

// ---- pure helpers ----

test('normalizeComposerLimit falls back to the API bound and clamps above it', () => {
    assert.equal(normalizeComposerLimit(undefined), COMPOSER_HARD_LIMIT);
    assert.equal(normalizeComposerLimit(null), COMPOSER_HARD_LIMIT);
    assert.equal(normalizeComposerLimit('nope'), COMPOSER_HARD_LIMIT);
    assert.equal(normalizeComposerLimit(0), COMPOSER_HARD_LIMIT);
    assert.equal(normalizeComposerLimit(-1), COMPOSER_HARD_LIMIT, 'tier -1 means unlimited, still capped by the API');
    assert.equal(normalizeComposerLimit(2500), 2500);
    assert.equal(normalizeComposerLimit(9000), COMPOSER_HARD_LIMIT);
});

test('resolveComposerLimit takes the smallest applicable limit', () => {
    assert.equal(resolveComposerLimit(), COMPOSER_HARD_LIMIT);
    assert.equal(resolveComposerLimit({ tierLimit: 2000 }), 2000);
    assert.equal(resolveComposerLimit({ tierLimit: 8000 }), COMPOSER_HARD_LIMIT);
    assert.equal(resolveComposerLimit({ tierLimit: 2500, userLimit: 1500 }), 1500);
    assert.equal(resolveComposerLimit({ tierLimit: -1, userLimit: 3000 }), 3000);
});

test('composerLimitState only surfaces as the limit approaches', () => {
    const early = composerLimitState('x'.repeat(400), 4000);
    assert.equal(early.level, 'ok');
    assert.equal(early.visible, false);
    assert.equal(early.remaining, 3600);

    const near = composerLimitState('x'.repeat(3850), 4000);
    assert.equal(near.level, 'near');
    assert.equal(near.visible, true);
    assert.equal(near.remaining, 150);

    const atLimit = composerLimitState('x'.repeat(4000), 4000);
    assert.equal(atLimit.level, 'near');
    assert.equal(atLimit.remaining, 0);

    const over = composerLimitState('x'.repeat(4005), 4000);
    assert.equal(over.level, 'over');
    assert.equal(over.remaining, -5);
    assert.equal(over.visible, true);
});

test('counter text and label mirror each state', () => {
    assert.equal(composerCounterText(composerLimitState('', 4000)), '');
    assert.equal(composerCounterLabel(composerLimitState('', 4000)), '');

    const near = composerLimitState('x'.repeat(3950), 4000);
    assert.equal(composerCounterText(near), '50 left');
    assert.equal(
        composerCounterLabel(near),
        '3950 of 4000 characters used, 50 remaining',
    );

    const over = composerLimitState('x'.repeat(4003), 4000);
    assert.equal(composerCounterText(over), '3 over');
    assert.equal(
        composerCounterLabel(over),
        '4003 of 4000 characters used, 3 over the limit',
    );
    assert.equal(
        composerLimitError(over),
        'Message is 3 characters over the 4000-character limit.',
    );
    assert.equal(composerLimitError(composerLimitState('', 4000)), '');
});

// ---- composer wiring ----

function mountComposer() {
    const win = new Window({ url: 'https://plexichat.example/' });
    win.document.body.innerHTML = `
        <form id="message-form">
            <div class="composer">
                <textarea id="message-input"></textarea>
                <div class="composer-toolbar">
                    <div class="composer-tools-left"></div>
                    <div class="composer-tools-right">
                        <button type="submit" class="icon-btn send-btn">Send</button>
                    </div>
                </div>
            </div>
        </form>`;
    return win;
}

test('installComposerLimit paints, disables Send over the limit and blocks submit', () => {
    const win = mountComposer();
    const doc = win.document;
    const input = doc.getElementById('message-input');
    const form = doc.getElementById('message-form');
    const sendBtn = form.querySelector('.send-btn');
    const counter = () => doc.getElementById('composer-char-count');

    const api = installComposerLimit({ document: doc, tierLimit: 1000 });
    assert.ok(api, 'composer mounted');
    assert.equal(api.getLimit(), 1000);
    assert.ok(counter(), 'counter created');
    assert.equal(counter().parentElement?.className, 'composer-tools-right');
    assert.equal(counter().nextElementSibling?.textContent, 'Send', 'counter sits before Send');
    assert.equal(counter().hidden, true, 'quiet at zero');

    input.value = 'x'.repeat(950);
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(counter().hidden, false);
    assert.equal(counter().textContent, '50 left');
    assert.equal(counter().classList.contains('near'), true);
    assert.equal(sendBtn.disabled, false);

    // Programmatic write with no input event: the composer's resize event is
    // the refresh hook draft restore / edit start rely on.
    input.value = 'x'.repeat(999);
    input.dispatchEvent(new win.Event('composer:resize'));
    assert.equal(counter().textContent, '1 left');

    input.value = 'x'.repeat(1001);
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(counter().textContent, '1 over');
    assert.equal(counter().classList.contains('over'), true);
    assert.equal(sendBtn.disabled, true, 'Send must be disabled past the limit');
    assert.equal(input.getAttribute('data-composer-over-limit'), 'true');
    assert.equal(input.getAttribute('aria-invalid'), 'true');

    let submitted = false;
    form.addEventListener('submit', (event) => {
        submitted = true;
        event.preventDefault();
    });
    const submitEvent = new win.Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(submitEvent);
    assert.equal(submitEvent.defaultPrevented, true, 'over-limit submit is cancelled');
    assert.equal(submitted, false, 'the composer send handler never runs');

    input.value = 'x'.repeat(10);
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(counter().hidden, true);
    assert.equal(sendBtn.disabled, false, 'Send is restored below the limit');
    assert.equal(input.getAttribute('data-composer-over-limit'), 'false');
    assert.equal(input.hasAttribute('aria-invalid'), false);
});

// ---- wiring contracts ----

test('the app installs the composer limit during listener setup', () => {
    const appSrc = readFileSync(
        new URL('../../src/js/app.js', import.meta.url),
        'utf8',
    );
    assert.match(appSrc, /import \{ installComposerLimit \} from '\.\/app\/composer-limit\.js';/);
    assert.match(appSrc, /setupComposerListeners\(\);\s*\n\s*installComposerLimit\(\);/);
});

test('over-limit styling does not rely on colour alone', () => {
    const css = readFileSync(
        new URL('../../src/css/components/inputs.css', import.meta.url),
        'utf8',
    );
    const rule = /\.composer-char-count\.over\s*\{([\s\S]*?)\}/.exec(css);
    assert.ok(rule, 'expected a .composer-char-count.over rule');
    assert.match(rule[1], /text-decoration:\s*underline/);
    assert.match(rule[1], /font-weight:\s*600/);
    assert.match(rule[1], /color:\s*var\(--danger\)/);
});
