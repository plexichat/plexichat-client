// Regression: #sticker-trigger-btn declared aria-controls="sticker-picker", but
// the controlled region was only created lazily inside the real picker's
// init(), which the startup lazy-stub no-ops. At first paint the reference was
// dangling while the sibling #emoji-trigger-btn pointed at the static
// #emoji-picker. Assertions are scalar/attribute only: plain stubs + markup
// string checks, no happy-dom and no DOM deep-diffing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

globalThis.window = { CSS: undefined, innerWidth: 1024, innerHeight: 768 };
globalThis.document = {
    getElementById() { return null; },
    createElement() { return {}; },
    body: { appendChild() {} },
    addEventListener() {},
};
globalThis.requestAnimationFrame = (fn) => fn();

const { setPickerTriggerExpanded } = await import('../../src/js/ui/pickers.js');

const html = readFileSync(fileURLToPath(new URL('../../src/app.html', import.meta.url)), 'utf8');
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

test('sticker disclosure region has a stable id in initial markup', () => {
    assert.equal(ids.filter((id) => id === 'emoji-picker').length, 1,
        'sibling emoji region has one stable id');
    assert.equal(ids.filter((id) => id === 'sticker-picker').length, 1,
        'sticker region has exactly one stable id from first paint');
    const emojiBtn = html.match(/<button[^>]*id="emoji-trigger-btn"[^>]*>/)?.[0] || '';
    const stickerBtn = html.match(/<button[^>]*id="sticker-trigger-btn"[^>]*>/)?.[0] || '';
    assert.match(emojiBtn, /aria-controls="emoji-picker"/);
    assert.match(stickerBtn, /aria-controls="sticker-picker"/);
});

test('every declared aria-controls target resolves to a real id', () => {
    // aria-controls takes a space-separated IDREF list, so a value like
    // "server-sidebar channel-sidebar" is two targets, not one id.
    const values = [...html.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(values.some((value) => /\s/.test(value)), true,
        'the markup exercises a multi-target aria-controls');
    for (const value of values) {
        for (const target of value.split(/\s+/).filter(Boolean)) {
            assert.equal(ids.includes(target), true, `aria-controls target "${target}" exists in markup`);
        }
    }
});

function openerStub() {
    const seen = {};
    return {
        seen,
        setAttribute(name, value) { seen[name] = String(value); },
        getAttribute(name) { return seen[name] ?? null; },
    };
}

test('open paint keeps trigger aria-controls in sync with the region id', () => {
    const opener = openerStub();
    setPickerTriggerExpanded(opener, true, 'sticker-picker');
    assert.equal(opener.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(opener.getAttribute('aria-expanded'), 'true');
    assert.equal(opener.getAttribute('aria-controls'), 'sticker-picker');
});

test('close paint keeps trigger aria-controls in sync with the region id', () => {
    const opener = openerStub();
    setPickerTriggerExpanded(opener, false, 'emoji-picker');
    assert.equal(opener.getAttribute('aria-expanded'), 'false');
    assert.equal(opener.getAttribute('aria-controls'), 'emoji-picker');
});

test('absent controls id leaves aria-controls untouched', () => {
    const opener = openerStub();
    setPickerTriggerExpanded(opener, true, '');
    assert.equal(opener.getAttribute('aria-controls'), null);
});
