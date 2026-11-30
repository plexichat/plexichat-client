/**
 * The live slash-command dropdown is appended INSIDE the composer squircle
 * (listeners-composer.js: inputEl.parentElement.appendChild(menu)) and given
 * inline `position: absolute; bottom: 100%`, so it extends above the
 * composer's box. With `overflow: hidden` on `.composer` the popup was cut
 * off at the squircle edge. The composer now anchors the popup
 * (`position: relative`) and leaves paint unclipped (`overflow: visible`),
 * while the textarea keeps its own safe inner clipping/scroll. No colour,
 * size, border or corner token is changed.
 *
 * Reads committed HEAD blobs via git cat-file - string/scalar assertions
 * only; no DOM, no happy-dom, no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GIT_DIR = '/root/code-plexichat/plexichat-client/.git';
const WORK_TREE = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function headBlob(path) {
    return execFileSync(
        'git',
        [`--git-dir=${GIT_DIR}`, `--work-tree=${WORK_TREE}`, 'cat-file', 'blob', `HEAD:${path}`],
        { encoding: 'utf8', env },
    );
}

const css = headBlob('src/css/components/inputs.css');
const js = headBlob('src/js/app/listeners-composer.js');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(stylesheet, selector) {
    const plain = stylesheet.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('non-vacuity: the popup is absolute and mounted inside the composer', () => {
    assert.match(js, /inputEl\.parentElement\.appendChild\(menu\)/);
    assert.match(js, /menu\.style\.position\s*=\s*['"]absolute['"]/);
    assert.match(js, /menu\.style\.bottom\s*=\s*['"]100%['"]/);
});

test('the composer no longer clips the popup and anchors it', () => {
    const composer = blockFor(css, '.composer');
    assert.doesNotMatch(
        composer,
        /overflow:\s*hidden\s*;/,
        'overflow:hidden would clip the absolutely positioned slash menu',
    );
    assert.match(composer, /overflow:\s*visible\s*;/, 'popup must escape the squircle');
    assert.match(
        composer,
        /position:\s*relative\s*;/,
        'anchors bottom:100% to the composer instead of a distant block',
    );
});

test('clipping stays scoped to the safe inner textarea', () => {
    const input = blockFor(css, '.composer-input');

    // stylelint folds the `overflow-x` / `overflow-y` longhands into the
    // equivalent `overflow: <x> <y>` shorthand, x axis first. Validate the
    // exact two-axis value (order and token count both matter) rather than
    // demanding a formatting-specific longhand spelling.
    const shorthand = input.match(/(?:^|[;\s])overflow:\s*([^;]+);/);
    assert.ok(shorthand, '.composer-input must declare an overflow shorthand');
    const axes = shorthand[1].trim().split(/\s+/);
    assert.equal(axes.length, 2, 'overflow must set both axes explicitly (x then y)');
    assert.equal(axes[0], 'hidden', 'inner horizontal clip preserved (overflow-x = hidden)');
    assert.equal(axes[1], 'auto', 'inner vertical scroll preserved (overflow-y = auto)');

    // A longhand after the shorthand would silently override that axis.
    assert.doesNotMatch(input, /overflow-[xy]\s*:/, 'no overflow longhand may override the shorthand axes');
});

test('normal composer appearance tokens are untouched', () => {
    const composer = blockFor(css, '.composer');
    assert.match(composer, /background:\s*var\(--bg-secondary\)\s*;/);
    assert.match(composer, /border:\s*1px solid var\(--text-muted\)\s*;/);
    assert.match(composer, /border-radius:\s*var\(--sq-xl\)\s*;/);
    assert.match(composer, /corner-shape:\s*var\(--corner-smoothing\)\s*;/);
    assert.match(composer, /flex:\s*1\s*;/, 'sizing unchanged');
});
