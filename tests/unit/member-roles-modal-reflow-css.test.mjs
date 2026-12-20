/**
 * WCAG 1.4.10 reflow guard for the Manage Roles dialog at 200% zoom.
 *
 * openMemberRolesModal() (js/members.js) mounts a plain `.modal-content`
 * (max-height 90vh, scrolling as one box) holding the header, the member
 * line, the `.roles-selection-list` picker and the Done action row. The
 * picker is a fixed 300px scroll viewport (max-height: 300px; overflow-y:
 * auto). At 200% browser zoom the CSS viewport is ~640x360, so 90vh is
 * ~324px: the 300px picker plus the modal's 2x --space-lg padding already
 * exceed the frame (348px) before the header, member line and action row,
 * pushing Done below the fold behind a second nested scrollport.
 *
 * The scoped rules make the frame a column, keep the chrome at natural
 * height and turn the picker's 300px cap into a shrinkable flex basis, so
 * Done stays visible and every role row stays reachable in the picker's own
 * scrollport. Desktop is unchanged: the frame is content-sized unless 90vh
 * binds, and the basis is the original 300px.
 *
 * Static CSS/markup text assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)),
    'utf8',
);
const plain = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const CSS = plain(read('src/css/features/members.css'));
const MODALS = plain(read('src/css/components/modals.css'));
const VARIABLES = plain(read('src/css/base/variables.css'));
const MARKUP = read('src/js/members.js');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return source.slice(open + 1, close);
}

/** Resolve one level of var() indirection in the spacing scale. */
function tokenPx(name) {
    const match = VARIABLES.match(new RegExp(`--${name}:\\s*([^;]+);`));
    assert.ok(match, `missing token --${name}`);
    let value = match[1].trim();
    if (value.startsWith('var(')) {
        const inner = value.match(/var\(\s*(--[\w-]+)\s*\)/)[1].slice(2);
        value = tokenPx(inner);
    }
    const px = Number.parseFloat(value);
    assert.ok(Number.isFinite(px), `token --${name} is not a length: ${value}`);
    return px;
}

const frame = () => blockFor(CSS, '#member-roles-modal .modal-content');
const list = () => blockFor(CSS, '#member-roles-modal .roles-selection-list');

test('the live dialog mounts the picker and the Done action in one frame (non-vacuity)', () => {
    assert.match(MARKUP, /modal\.id = 'member-roles-modal';/, 'dialog id is emitted');
    assert.match(MARKUP, /<div class="modal-content">/, 'frame is a plain modal-content');
    assert.match(MARKUP, /class="roles-selection-list" id="member-roles-list"/, 'picker is mounted');
    assert.match(MARKUP, /class="member-info-brief"/, 'member line is mounted');
    assert.match(MARKUP, /<div class="modal-actions">[\s\S]*?Done/, 'Done lives in the action row');
});

test('the frame is 90vh-capped and the picker is a 300px scrollport', () => {
    const base = blockFor(MODALS, '.modal-content');
    assert.match(base, /max-height:\s*90vh\s*;/, 'frame is capped to the viewport');
    assert.match(base, /overflow-y:\s*auto\s*;/, 'frame scrolls as one box');

    const picker = blockFor(CSS, '.roles-selection-list');
    assert.match(picker, /max-height:\s*300px\s*;/, 'picker pins a 300px cap');
    assert.match(picker, /overflow-y:\s*auto\s*;/, 'picker keeps its own scrollport');
});

test('at 200% zoom the 300px picker alone exceeds the 90vh frame', () => {
    // The census viewport for 200% zoom: 1280x720 display -> 640x360 CSS px.
    const viewportHeight = 360;
    const frameCap = viewportHeight * 0.9; // 324px
    const picker = 300; // max-height
    const modalPadding = 2 * tokenPx('space-lg'); // 48px
    assert.equal(tokenPx('space-lg'), 24);
    assert.equal(frameCap, 324);
    assert.ok(
        picker + modalPadding > frameCap,
        `300px picker + ${modalPadding}px padding must exceed the ${frameCap}px frame`,
    );
});

test('the frame lays its children out as a column without changing the cap', () => {
    assert.match(frame(), /display:\s*flex\s*;/, 'frame becomes a flex container');
    assert.match(frame(), /flex-direction:\s*column\s*;/, 'children stack vertically');
    assert.doesNotMatch(frame(), /max-height\s*:/, 'the 90vh cap is inherited, not re-declared');
});

test('header, member line and Done row keep their natural height', () => {
    // The three chrome children share one grouped rule whose selector list
    // ends with the action row; read that rule's prelude and body.
    const marker = '#member-roles-modal .modal-actions {';
    const start = CSS.indexOf(marker);
    assert.notEqual(start, -1, 'missing the grouped chrome rule');
    const prelude = CSS.slice(CSS.lastIndexOf('}', start) + 1, start);
    for (const selector of [
        '#member-roles-modal .modal-header',
        '#member-roles-modal .member-info-brief',
    ]) {
        assert.ok(prelude.includes(selector), `${selector} shares the natural-height rule`);
    }
    const open = CSS.indexOf('{', start);
    const body = CSS.slice(open + 1, CSS.indexOf('}', open));
    assert.match(body, /flex:\s*0 0 auto\s*;/, 'chrome must not shrink');
});

test('the picker shrinks below its old floor and keeps scrolling', () => {
    assert.match(list(), /flex:\s*1 1 300px\s*;/, 'the 300px cap becomes a shrinkable basis');
    assert.match(list(), /min-height:\s*0\s*;/, 'automatic minimum size no longer blocks shrinking');
    assert.doesNotMatch(list(), /max-height\s*:/, 'the reviewed 300px cap is left to the base rule');
    assert.match(blockFor(CSS, '.roles-selection-list'), /overflow-y:\s*auto\s*;/, 'rows stay reachable');
});

test('the fix is geometry-only: no colour declarations', () => {
    for (const selector of [
        '#member-roles-modal .modal-content',
        '#member-roles-modal .roles-selection-list',
    ]) {
        assert.doesNotMatch(
            blockFor(CSS, selector),
            /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i,
            `${selector} must not introduce a colour`,
        );
    }
});
