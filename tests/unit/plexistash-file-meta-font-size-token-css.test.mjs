/**
 * Regression: the stash file card's metadata line rendered real content text
 * (type / size / modified date from stashItemMetaLine) at a hard-coded 10px,
 * below the 11px legibility floor, while its sibling title used --text-sm
 * (14px). At high zoom the metadata was effectively illegible. Raise it to
 * --text-xs (12px) and keep the single-line ellipsis layout.
 *
 * Reads the stylesheet from the committed HEAD blob via git cat-file —
 * string/scalar assertions only, no DOM / happy-dom deep-diff.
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

const css = headBlob('src/css/suite/plexistash.css');
const variables = headBlob('src/css/base/variables.css');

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

test('stash file metadata no longer renders below 11px', () => {
    const span = blockFor(css, '.plexistash-file-copy span');
    assert.match(
        span,
        /font-size:\s*var\(--text-xs\)\s*;/,
        'metadata line must use the --text-xs token',
    );
    assert.doesNotMatch(
        span,
        /font-size:\s*(?:8|9|10)(?:\.\d+)?px\s*;/,
        'no hard-coded sub-11px font-size remains',
    );

    assert.match(variables, /--text-xs:\s*0\.75rem\b/, '--text-xs must resolve to 12px');
});

test('stash file card readable hierarchy and ellipsis layout are preserved', () => {
    const strong = blockFor(css, '.plexistash-file-copy strong');
    assert.match(
        strong,
        /font-size:\s*var\(--text-sm\)\s*;/,
        'title sibling stays readable at --text-sm',
    );

    const span = blockFor(css, '.plexistash-file-copy span');
    assert.match(span, /overflow:\s*hidden\s*;/, 'span keeps clipping');
    assert.match(span, /text-overflow:\s*ellipsis\s*;/, 'span keeps ellipsis truncation');
    assert.match(span, /white-space:\s*nowrap\s*;/, 'span stays a single line');
});
