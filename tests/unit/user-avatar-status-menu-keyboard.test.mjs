// A11y regression: #user-avatar is a bare <div> in app.html whose only
// interaction was a click handler opening the status ContextMenu. Keyboard and
// screen-reader users could not reach the presence/status menu at all. The
// trigger is now a labelled button tab stop; Enter/Space/ContextMenu/Shift+F10
// run through the same openStatusMenu path as a pointer click, anchoring the
// menu to the focused avatar. The shared ContextMenu restores focus to its
// opener on dismissal. Scalar source assertions only - no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SHELL = new URL('../../src/js/app/listeners-shell.js', import.meta.url);
const CMENU = new URL('../../src/js/ui/context-menu.js', import.meta.url);

test('user avatar status trigger exposes labelled keyboard button', async () => {
    const source = await readFile(SHELL, 'utf8');
    const start = source.indexOf('const userAvatar = document.getElementById("user-avatar");');
    assert.ok(start >= 0, 'avatar trigger wiring block is present');
    const end = source.indexOf('// Search and pinned messages', start);
    assert.ok(end > start, 'avatar trigger wiring block is bounded');
    const block = source.slice(start, end);
    assert.match(block, /setAttribute\(\s*["']role["']\s*,\s*["']button["']\s*\)/, 'button semantics');
    assert.match(block, /setAttribute\(\s*["']tabindex["']\s*,\s*["']0["']\s*\)/, 'keyboard tab stop');
    assert.match(block, /setAttribute\(\s*["']aria-label["']/, 'accessible name');
    assert.match(block, /setAttribute\(\s*["']aria-haspopup["']\s*,\s*["']menu["']\s*\)/, 'menu popup advertised');
    assert.match(block, /addEventListener\(\s*["']keydown["']/, 'keydown handled');
    assert.match(block, /e\.key\s*!==\s*["']Enter["']/, 'Enter accepted');
    assert.match(block, /e\.key\s*!==\s*["'] ["']/, 'Space accepted');
    assert.match(block, /e\.key\s*!==\s*["']ContextMenu["']/, 'ContextMenu key accepted');
    assert.match(block, /e\.shiftKey/, 'Shift+F10 accepted');
    assert.match(block, /const openStatusMenu = \(e\) => \{/, 'one shared activation path');
    assert.match(block, /addEventListener\(\s*["']click["']\s*,\s*openStatusMenu\)/, 'click uses shared path');
    assert.match(block, /openStatusMenu\(\{\s*clientX:/, 'key path uses shared path');
    assert.match(block, /getBoundingClientRect\(\)/, 'keyboard menu anchored to focused trigger');
});

test('shared ContextMenu restores focus to the opener on dismiss', async () => {
    const source = await readFile(CMENU, 'utf8');
    assert.match(source, /const active\s*=\s*document\.activeElement/, 'active element captured on show');
    assert.match(source, /_previouslyFocused\s*=\s*active/, 'opener recorded on show');
    assert.match(source, /previous\.focus\(\)/, 'opener focus restored on hide');
});
