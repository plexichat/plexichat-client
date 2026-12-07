// A11Y regression: the server-settings emoji/sticker "N / 50 slots used"
// counters were retained bare spans whose textContent was rewritten on every
// load with no status role, live region or accessible name. They now carry
// role=status + aria-live=polite, and every update path mirrors the painted
// count into aria-label through one shared helper. Scalar attribute only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const UI = read('src/js/modules/servers/parts/server-settings-ui.js');
const DATA = read('src/js/modules/servers/parts/server-settings-data.js');
const EXTRAS = read('src/js/modules/servers/parts/server-extras.js');

test('limit counters are created with named polite status semantics', () => {
    for (const id of ['emoji-limit-hint', 'sticker-limit-hint']) {
        const re = new RegExp(
            `id="${id}"\\s+role="status"\\s+aria-live="polite"\\s+aria-label="0 / 50 slots used"`
        );
        assert.match(UI, re, `${id} carries status/live/name at creation`);
    }
});

test('every update path routes through the shared sync helper', () => {
    assert.match(DATA, /import \{ setLimitHint \} from '\.\/limit-hint-aria\.js'/);
    assert.match(DATA, /setLimitHint\(limitHint, emoji\.length\)/);
    assert.doesNotMatch(DATA, /limitHint\.textContent\s*=/);
    assert.match(EXTRAS, /import \{ setLimitHint \} from '\.\/limit-hint-aria\.js'/);
    assert.match(EXTRAS, /setLimitHint\(limitHint, stickers\.length\)/);
    assert.doesNotMatch(EXTRAS, /limitHint\.textContent\s*=/);
});

const { limitHintLabel, setLimitHint } = await import(
    '../../src/js/modules/servers/parts/limit-hint-aria.js?limit-hint-a11y'
);

test('helper mirrors the painted count into the accessible name on every write', () => {
    assert.equal(limitHintLabel(0, 50), '0 / 50 slots used');
    assert.equal(limitHintLabel(7, 50), '7 / 50 slots used');

    const win = new Window();
    const el = win.document.createElement('span');
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.textContent = '0 / 50 slots used';
    el.setAttribute('aria-label', '0 / 50 slots used');

    setLimitHint(el, 3, 50);
    assert.equal(el.textContent, '3 / 50 slots used');
    assert.equal(el.getAttribute('aria-label'), el.textContent);

    // The counter node is retained across updates; a later write must re-sync.
    setLimitHint(el, 11, 50);
    assert.equal(el.textContent, '11 / 50 slots used');
    assert.equal(el.getAttribute('aria-label'), el.textContent);
    assert.equal(el.getAttribute('role'), 'status');
    assert.equal(el.getAttribute('aria-live'), 'polite');
});
