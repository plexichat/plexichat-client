/**
 * Regression: `.form-group textarea` (the generic field for variable-length
 * user content — notes, descriptions, profile bio, report details) was
 * `resize: none` with only an 84px min-height: no max-height/overflow cap and
 * no auto-grow handler, while sibling dialog textareas already allow
 * `resize: vertical`. Let users expand these fields vertically; keep the
 * min-height so the resting layout is unchanged.
 *
 * Reads the stylesheets from the committed HEAD blobs via git cat-file —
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

const css = headBlob('src/css/components/inputs.css');
const modalCss = headBlob('src/css/components/modals-deferred.css');

test('form-group textarea allows vertical resize', () => {
    const block = blockFor(css, '.form-group textarea');
    assert.match(block, /resize:\s*vertical\s*;/, 'form textarea must allow vertical resize');
    assert.doesNotMatch(block, /resize:\s*none\s*;/, 'no resize:none remains on the form textarea');
});

test('form-group textarea resting layout is preserved', () => {
    const block = blockFor(css, '.form-group textarea');
    assert.match(block, /min-height:\s*84px\s*;/, 'keep the 84px min-height');
    assert.doesNotMatch(block, /max-height\s*:/, 'no max-height cap added');
});

test('sibling dialog textareas also allow vertical resize', () => {
    // The sibling rule is a comma-separated selector list, so locate the
    // selector then read from the following brace to the closing brace.
    const plain = modalCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const idx = plain.indexOf('#report-message-modal textarea.form-input');
    assert.notEqual(idx, -1, 'sibling report textarea rule must exist');
    const open = plain.indexOf('{', idx);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, 'unbalanced sibling CSS block');
    const block = plain.slice(open, close);
    assert.match(block, /resize:\s*vertical\s*;/, 'sibling report textarea stays vertically resizable');
});
