// A11Y regression: PlexiScribe's status bar retained visual-only "N words" /
// "N chars" spans with no role, accessible name or live region, and the strip
// is rebuilt with innerHTML on every painted change, so any inline aria would
// be destroyed before assistive tech could observe it. The count spans now
// carry role=status (aria-live=off avoids per-keystroke spam) plus an
// aria-label rewritten from the same formatter as their visible text on every
// update path, and the counts are mirrored into a persistent polite region.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

import {
    wordCountLabel,
    charCountLabel,
    countAnnouncement,
    COUNT_LIVE_REGION_ID,
} from '../../src/js/plexiscribe/count-live-status.js';

const PERSIST_SRC = readFileSync(
    new URL('../../src/js/plexiscribe/persist.js', import.meta.url),
    'utf8',
);

test('count labels and announcement are pure, normalized scalars', () => {
    assert.equal(wordCountLabel(42), '42 words');
    assert.equal(charCountLabel(256), '256 chars');
    assert.equal(wordCountLabel('7'), '7 words');
    assert.equal(wordCountLabel(-3), '0 words');
    assert.equal(charCountLabel('not-a-number'), '0 chars');
    assert.equal(countAnnouncement(42, 256), '42 words, 256 characters');
});

test('status bar paints named, non-spamming status spans from the formatters', () => {
    assert.match(PERSIST_SRC, /from "\.\/count-live-status\.js";/);
    assert.match(PERSIST_SRC, /const wordLabel = wordCountLabel\(state\.wordCount\);/);
    assert.match(PERSIST_SRC, /const charLabel = charCountLabel\(state\.charCount\);/);
    assert.match(PERSIST_SRC, /announceCount\(state\.wordCount, state\.charCount/);
    assert.match(
        PERSIST_SRC,
        /data-status="words" role="status" aria-live="off" aria-label="'\s*\+\s*wordLabel/,
        'word span name is painted from the formatter',
    );
    assert.match(
        PERSIST_SRC,
        /data-status="chars" role="status" aria-live="off" aria-label="'\s*\+\s*charLabel/,
        'char span name is painted from the formatter',
    );
});

// ---- functional checks against the real status-bar renderer ----
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const { createPersistUi } = await import(
    '../../src/js/plexiscribe/persist.js?word-count-a11y'
);

function harness() {
    document.body.innerHTML = '<div id="plexiscribe-modal-status"></div>';
    const state = {
        wordCount: 42,
        charCount: 256,
        currentPage: 2,
        pageCount: 5,
        zoom: 125,
        language: 'de-DE',
        dirty: false,
        saving: false,
        saveFailed: false,
    };
    const ui = createPersistUi({
        MODAL_ID: 'plexiscribe-modal',
        SNAPSHOT_INTERVAL_MS: 10000,
        state,
        $: (id) => document.getElementById(id),
        ensureOtClient() {},
    });
    return { state, ui, el: document.getElementById('plexiscribe-modal-status') };
}

test('counted spans keep an accessible name in sync on every update path', () => {
    const h = harness();
    h.ui.updateStatusBar();
    let words = h.el.querySelector('[data-status="words"]');
    let chars = h.el.querySelector('[data-status="chars"]');
    assert.equal(words.getAttribute('role'), 'status');
    assert.equal(words.getAttribute('aria-live'), 'off', 'no per-keystroke live spam');
    assert.equal(words.textContent.trim(), '42 words');
    assert.equal(words.getAttribute('aria-label'), '42 words');
    assert.equal(chars.getAttribute('role'), 'status');
    assert.equal(chars.getAttribute('aria-live'), 'off');
    assert.equal(chars.textContent.trim(), '256 chars');
    assert.equal(chars.getAttribute('aria-label'), '256 chars');

    // A count change rebuilds the strip; the name must be rewritten too.
    h.state.wordCount = 99;
    h.state.charCount = 501;
    h.ui.updateStatusBar();
    words = h.el.querySelector('[data-status="words"]');
    chars = h.el.querySelector('[data-status="chars"]');
    assert.equal(words.textContent.trim(), '99 words');
    assert.equal(words.getAttribute('aria-label'), '99 words', 'name synced on update');
    assert.equal(chars.textContent.trim(), '501 chars');
    assert.equal(chars.getAttribute('aria-label'), '501 chars', 'name synced on update');
});

test('a stable polite region mirrors count changes without per-tick spam', () => {
    const h = harness();
    h.ui.updateStatusBar();
    const region = document.getElementById(COUNT_LIVE_REGION_ID);
    assert.ok(region, 'persistent count region created');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.className, 'pcx-sr-only');
    assert.equal(region.textContent, '42 words, 256 characters');

    // Identical model ticks must not re-announce, and must not replace the node.
    h.ui.updateStatusBar();
    h.ui.updateStatusBar();
    assert.equal(document.getElementById(COUNT_LIVE_REGION_ID) === region, true, 'region survives rebuilds');
    assert.equal(region.textContent, '42 words, 256 characters', 'unchanged counts are not re-announced');

    // Changing counts updates the very same persistent region.
    h.state.wordCount = 99;
    h.ui.updateStatusBar();
    assert.equal(document.getElementById(COUNT_LIVE_REGION_ID) === region, true, 'same node after count change');
    assert.equal(region.textContent, '99 words, 256 characters', 'mirror updated on count change');
});
