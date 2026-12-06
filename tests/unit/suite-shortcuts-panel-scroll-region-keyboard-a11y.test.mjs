// A11y: the PlexiSuite `?` keyboard-shortcuts overlay renders its groups inside
// `.suite-shortcuts-panel`, a height-bounded scroll viewport
// (max-height:80vh; overflow-y:auto) whose <dl> shortcut rows have no focusable
// descendants. Only the Close button could be focused, so off-screen shortcut
// rows were unreachable by keyboard and the scroll region had no role/name.
// Scalar/source attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/suite/shared/shortcuts.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/layout/suite-shell.css', import.meta.url);

test('shortcuts scroll panel is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const anchor = source.indexOf("panel.className = 'suite-shortcuts-panel';");
    assert.ok(anchor >= 0, 'the .suite-shortcuts-panel scroll container must be rendered');
    const end = source.indexOf("const head = doc.createElement('div');", anchor);
    assert.ok(end > anchor, 'panel block must be bounded by the header creation');
    const block = source.slice(anchor, end);
    assert.match(block, /panel\.setAttribute\(\s*['"]tabindex['"]\s*,\s*['"]0['"]\s*\)/, 'scroll container must be in the Tab order');
    assert.match(block, /panel\.setAttribute\(\s*['"]role['"]\s*,\s*['"]region['"]\s*\)/, 'scroll container must expose region semantics');
    assert.match(block, /panel\.setAttribute\(\s*['"]aria-label['"]\s*,\s*['"]Keyboard shortcuts['"]\s*\)/, 'scroll container must have an accessible name');
});

test('shortcuts panel remains a height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(css, /\.suite-shortcuts-panel\s*\{[^}]*max-height:\s*80vh/, 'the panel must keep its 80vh height cap');
    assert.match(css, /\.suite-shortcuts-panel\s*\{[^}]*overflow-y:\s*auto/, 'the panel must keep its overflow-y:auto scroll viewport');
});
