/**
 * Reflow guard for the PlexiStash version-compare table cells.
 *
 * renderVersionCompare() (versions.js) puts server-supplied values --
 * `author` and `checksum` among COMPARED_FIELDS -- into the cells of
 * `.plexistash-version-compare-table`, mounted by workspace.js inside
 * `.plexistash-panel-body` of the fixed-width `.plexistash-panel`
 * (`width: min(400px, calc(100vw - var(--space-lg)))`, vertical scroll
 * only). The committed cell rule had no wrap opportunity, so one
 * unbreakable token (e.g. a 64-char checksum) set the column
 * min-content width in auto table layout, widened the table past the
 * panel and pushed the "Newer version" column off-view. Sibling tables
 * (.settings-table td in servers.css, the workspace preview tables)
 * already carry `overflow-wrap: anywhere`; these cells now match them.
 * Wrapping rather than ellipsis-truncation keeps the full
 * checksum/author readable for comparison.
 *
 * Reads sources directly -- scalar/attribute assertions only, no
 * happy-dom DOM construction and no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const versionsJs = read('../../src/js/suite/apps/plexistash/versions.js');
const workspaceJs = read('../../src/js/suite/apps/plexistash/workspace.js');

const CELL_SELECTOR = [
    '.plexistash-version-compare-table th',
    '.plexistash-version-compare-table td',
    '.plexistash-share-matrix th',
    '.plexistash-share-matrix td',
].join(',\n');

/** Declaration block for an exact selector (comments already stripped). */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return css.slice(open + 1, close);
}

test('version compare renders server values into the scoped table inside the panel', () => {
    assert.match(versionsJs, /\['Author', 'author'\]/, 'author is a compared field');
    assert.match(versionsJs, /\['Checksum', 'checksum'\]/, 'checksum is a compared field');
    assert.match(versionsJs, /table\.className = 'plexistash-version-compare-table'/, 'compare table class');
    assert.match(workspaceJs, /appendChild\(renderVersionCompare\(/, 'mounted by the version panel');
});

test('compare cells wrap unbreakable tokens instead of widening past the panel', () => {
    const cell = blockFor(CELL_SELECTOR);
    assert.match(cell, /overflow-wrap:\s*anywhere\s*;/, 'long author/checksum tokens break inside their cell');
    assert.doesNotMatch(cell, /white-space:\s*nowrap/, 'nowrap would defeat the wrap opportunity');
    assert.doesNotMatch(cell, /text-overflow:\s*ellipsis/, 'full values stay readable for comparison');
});

test('the fix stays scoped to the two PlexiStash tables', () => {
    for (const sel of CELL_SELECTOR.split(',\n')) {
        assert.match(sel, /^\.[\w-]+/, `selector is class-scoped: ${sel}`);
    }
    assert.match(blockFor('.plexistash-version-compare-table,\n.plexistash-share-matrix table'), /width:\s*100%\s*;/);
    assert.match(blockFor('.plexistash-panel'), /width:\s*min\(400px,/, 'panel width unchanged');
});

test('the reflow fix is geometry-only', () => {
    const cell = blockFor(CELL_SELECTOR);
    assert.match(cell, /padding:\s*5px 8px\s*;/, 'padding preserved');
    assert.match(cell, /border:\s*1px solid var\(--border\)\s*;/, 'border preserved');
    assert.match(cell, /text-align:\s*left\s*;/, 'alignment preserved');
    assert.doesNotMatch(cell, /\bcolor\s*:/, 'no colour declarations');
    assert.doesNotMatch(cell, /\bbackground\s*:/, 'no fill declarations');
    assert.doesNotMatch(cell, /#[0-9a-fA-F]{3,8}\b/, 'no hard-coded colours');
    assert.match(
        blockFor('.plexistash-version-compare-table tr.is-changed td'),
        /background:\s*var\(--accent-soft\)\s*;/,
        'changed-row highlight preserved',
    );
});
