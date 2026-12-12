/**
 * Classic modal scroll region — scalar CSS-text assertions only.
 *
 * The JS-built dialogs (src/js/ui/modal.js and the feature dialogs) emit
 * `.modal-header`, `.modal-body` and `.modal-actions` as direct children of
 * `.modal-content`, but the frame scrolled as one box: `.modal-content`
 * carried `max-height: 90vh; overflow-y: auto`, so at small viewport heights
 * the header (close button included) and the footer actions scrolled out of
 * view with the body copy. modals.css now scopes a flex-column frame to
 * dialogs that have a body region, pins header/actions at their natural
 * height, and makes the body the sole scroll region — the same separation
 * `.pcx-dialog-panel` already had. Body-less cards are untouched.
 * No happy-dom DOM deep diff — plain string and attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const modalJs = read('../../src/js/ui/modal.js');
const bookmarksJs = read('../../src/js/features/bookmarks.js');

/** Declaration block following an exact selector literal. */
function blockFor(selector) {
    const start = css.indexOf(selector);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return css.slice(open + 1, close);
}

// The frame is scoped by the modal-content-has-body stamp (stamped by the
// builders and re-synced by ui/modal.js stampModalChrome on open) instead
// of a descendant :has(.modal-body) scan over every always-loaded frame.
const FRAME = '.modal .modal-content.modal-content-has-body';

test('app JS emits header/body/actions inside modal-content (non-vacuity)', () => {
    for (const [name, js] of [['modal.js', modalJs], ['bookmarks.js', bookmarksJs]]) {
        const hits = js.match(/class="modal-body"/g) || [];
        assert.ok(hits.length >= 1, `${name} must emit a modal-body region`);
        assert.match(js, /class="modal-header[ "]/, `${name} must emit a modal-header`);
        assert.match(js, /class="modal-content/, `${name} must emit a modal-content frame`);
    }
    assert.match(modalJs, /class="modal-actions"/, 'modal.js must emit a modal-actions footer');
});

test('body-bearing modal frame is a non-scrolling flex column', () => {
    const block = blockFor(`${FRAME} {`);
    assert.match(block, /display:\s*flex\s*;/, 'frame must lay header/body/actions out as a column');
    assert.match(block, /flex-direction:\s*column\s*;/);
    assert.match(block, /overflow:\s*hidden\s*;/, 'frame itself must not scroll once the body owns scrolling');
});

test('body is the sole scroll region and can shrink below its content', () => {
    const block = blockFor(`${FRAME} > .modal-body`);
    assert.match(block, /flex:\s*1\s+1\s+auto\s*;/, 'body must absorb the remaining frame height');
    assert.match(block, /min-height:\s*0\s*;/, 'body must be allowed to shrink below content height');
    assert.match(block, /overflow-y:\s*auto\s*;/, 'body must be the scrollable region');
});

test('header and actions stay pinned outside the scroll region', () => {
    const block = blockFor(`${FRAME} > .modal-header,`);
    assert.match(block, /flex:\s*0\s+0\s+auto\s*;/,
        'header/actions must keep their natural height and never scroll away');
});

test('frame rule stays scoped to dialogs that have a modal-body', () => {
    // Body-less shells (profile card, feature editors) carry their own
    // overflow rules; the stamped modal-content-has-body guard must keep
    // them out, with no :has() scan left in the sheet.
    assert.match(css, /\.modal \.modal-content\.modal-content-has-body/,
        'frame rule must be guarded by the stamped modal-body class');
    assert.doesNotMatch(css, /:has\(/,
        'no :has() descendant scan remains in modals.css');
    assert.match(modalJs, /classList\.toggle\(\s*['"]modal-content-has-body['"]/,
        'ui/modal.js stamps the guard class from the modal markup');
    assert.doesNotMatch(blockFor('.modal-content'), /display:\s*flex\s*;/,
        'the unscoped base frame must not become a flex column for every modal');
});

test('base frame fallback and dialog service pattern are unchanged', () => {
    const base = blockFor('.modal-content');
    assert.match(base, /max-height:\s*90vh\s*;/, 'body-less modals keep the whole-box scroll fallback');
    assert.match(base, /overflow-y:\s*auto\s*;/);
    assert.match(base, /box-shadow:\s*var\(--shadow-pop\)\s*;/, 'modal elevation vs the scrim is untouched');
    const panel = blockFor('.pcx-dialog-panel');
    assert.match(panel, /overflow:\s*hidden\s*;/, 'pcx-dialog already separates its scrollable body');
    assert.match(blockFor('.pcx-dialog-body'), /overflow-y:\s*auto\s*;/);
});

test('new rules introduce no hard-coded colours', () => {
    for (const sel of [`${FRAME} {`, `${FRAME} > .modal-body`, `${FRAME} > .modal-header,`]) {
        assert.doesNotMatch(blockFor(sel), /#[0-9a-fA-F]{3,8}\b|\bhsl a?\(|\brgb\(/,
            `no hard-coded colours in rule: ${sel}`);
    }
});
