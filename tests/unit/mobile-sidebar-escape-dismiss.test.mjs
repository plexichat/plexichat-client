/**
 * Escape dismissal for the mobile sidebar overlays and the servers sheet.
 *
 * On mobile the channel/members sidebars and the servers bottom-sheet open
 * as near-full-screen panels with focus moved inside them
 * (focusSidebarOnOpen / the sheet Close button). Touch and mouse users
 * already had swipe and backdrop-tap dismissal, but no keydown anywhere in
 * mobile.js handled Escape, so a keyboard user inside an open panel could
 * not dismiss it with Escape -- the only routes out were finding the
 * trigger button again or activating a nav item. The handler must also
 * yield while a modal is open, because ui/modal.js owns Escape for its
 * topmost modal and one press must not close two layers.
 *
 * Scalar source assertions only: reads mobile.js directly, no happy-dom
 * DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/mobile.js', import.meta.url),
    'utf8',
);

function escapeHandlerBlock() {
    const start = SRC.indexOf('_setupEscapeDismiss() {');
    assert.notEqual(start, -1, '_setupEscapeDismiss is defined');
    const end = SRC.indexOf('// TOUCH HANDLERS', start);
    assert.ok(end > start, 'Escape handler block is bounded by the next section');
    return SRC.slice(start, end);
}

test('init wires the Escape dismissal handler exactly once', () => {
    assert.ok(
        SRC.includes('this._setupEscapeDismiss();'),
        'init() calls _setupEscapeDismiss',
    );
    const block = escapeHandlerBlock();
    assert.match(block, /if \(this\._escapeDismissBound\) return;/, 'rebinding is guarded');
    assert.equal(
        block.split("addEventListener('keydown'").length - 1,
        1,
        'exactly one keydown listener is bound',
    );
});

test('Escape closes the open servers sheet before the sidebars', () => {
    const block = escapeHandlerBlock();
    assert.match(block, /e\.key !== 'Escape'/, 'handler filters on the Escape key');
    assert.match(
        block,
        /sheet\?\.classList\.contains\('open'\)[\s\S]*?this\.closeMobileServersSheet\(\);/,
        'an open sheet is closed via closeMobileServersSheet',
    );
    assert.match(block, /return;/, 'closing the sheet returns instead of also closing sidebars');
});

test('Escape closes open sidebars when no sheet is open', () => {
    const block = escapeHandlerBlock();
    assert.match(block, /isChannelSidebarOpen\(\)/, 'channel sidebar state is checked');
    assert.match(block, /isMembersSidebarOpen\(\)/, 'members sidebar state is checked');
    assert.match(block, /this\.closeAllSidebars\(\{ restoreFocus: true \}\);/,
        'open sidebars close via closeAllSidebars and hand focus back');
});

test('Escape is left to an open modal dialog', () => {
    const block = escapeHandlerBlock();
    assert.match(
        block,
        /document\.querySelector\('\.modal:not\(\.hidden\)'\)/,
        'an open (non-hidden) modal suppresses sidebar/sheet dismissal',
    );
});
