// A11y: the PlexiSum offline-operation queue renders its rows into
// `.poff-list`, a height-bounded scroll viewport (`.poff-list {
// max-height:140px; overflow-y:auto }`). The container was created as a bare
// <ul> with no tabindex, no region role and no accessible name: keyboard-only
// users could not focus and scroll it (Arrow/PageDown), and assistive tech
// exposed no named region. Scalar/source attribute assertions only; no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/suite/apps/plexisum/workspace/realtime.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url);

test('offline queue list is a keyboard-focusable named scroll region', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(
        /const list = document\.createElement\('ul'\);\s*list\.className = 'poff-list';[\s\S]*?panel\.appendChild\(list\);/,
    );
    assert.ok(match, 'the .poff-list scroll container must be rendered');
    const block = match[0];
    assert.match(
        block,
        /setAttribute\('tabindex',\s*'0'\)/,
        'scroll container must be in the Tab order',
    );
    assert.match(
        block,
        /setAttribute\('role',\s*'region'\)/,
        'scroll container must expose region semantics',
    );
    assert.match(
        block,
        /setAttribute\('aria-label',\s*'Offline operation queue'\)/,
        'scroll container must have an accessible name',
    );
});

test('offline queue list stays a height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    const rule = css.match(/\.poff-list\s*\{[\s\S]*?overflow-y:\s*auto/);
    assert.ok(rule, '.poff-list must remain a height-bounded scroll viewport');
    assert.match(rule[0], /max-height:\s*140px/, 'viewport height cap must stay intact');
});
