/**
 * Regression: the suite app-picker tile's full-label line rendered
 * user-facing text (manifest.fullLabel || manifest.label) at a hard-coded
 * 10px, below the 11px legibility floor, while its sibling short label used
 * --text-sm (14px). At high zoom the full label was effectively illegible.
 * Raise it to --text-xs (12px) and keep the single-line ellipsis layout.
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

const css = headBlob('src/css/layout/suite-shell.css');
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

test('app-picker full label no longer renders below 11px', () => {
    const span = blockFor(css, '.suite-app-picker-copy span');
    assert.match(
        span,
        /font-size:\s*var\(--text-xs\)\s*;/,
        'full label must use the --text-xs token',
    );
    assert.doesNotMatch(
        span,
        /font-size:\s*(?:8|9|10)(?:\.\d+)?px\s*;/,
        'no hard-coded sub-11px font-size remains',
    );

    // --text-xs resolves to 0.75rem (12px), i.e. not below the 11px floor.
    assert.match(variables, /--text-xs:\s*0\.75rem\b/, '--text-xs must resolve to 12px');
});

test('app-picker readable hierarchy and ellipsis layout are preserved', () => {
    const strong = blockFor(css, '.suite-app-picker-copy strong');
    assert.match(
        strong,
        /font-size:\s*var\(--text-sm\)\s*;/,
        'short-label sibling stays readable at --text-sm',
    );

    const span = blockFor(css, '.suite-app-picker-copy span');
    assert.match(span, /overflow:\s*hidden\s*;/, 'span keeps clipping');
    assert.match(span, /text-overflow:\s*ellipsis\s*;/, 'span keeps ellipsis truncation');
    assert.match(span, /white-space:\s*nowrap\s*;/, 'span stays a single line');
});
