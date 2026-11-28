/**
 * UI-245: reflow guard for the PlexiStash link viewer.
 *
 * `linkNode()` in src/js/suite/apps/plexistash/viewer.js writes the full,
 * unbreakable href verbatim into an <a> inside the flex
 * `.plexistash-viewer-link` row, which is capped at `max-width: 90%`. The
 * anchor already had the overflow / ellipsis / nowrap trio but no
 * `min-width: 0`, so its automatic minimum size stayed the whole URL: the row
 * grew past the cap and painted out of the viewer instead of truncating.
 * Sibling truncating text in this same stylesheet (`.plexistash-upload-name`)
 * already shrinks with `min-width: 0`; the `.plexistash-file-copy` column uses
 * the same zero floor on its wrapper.
 *
 * Stylesheets are read from committed blobs, never from a concurrently edited
 * working-tree copy. Scalar/string assertions only -- no DOM, no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const REF = process.env.UI245_CSS_REF || 'HEAD';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function committedBlob(relPath) {
    return execFileSync('git', [
        `--git-dir=${GD}`,
        `--work-tree=${WT}`,
        'cat-file', 'blob', `${REF}:${relPath}`,
    ], { cwd: WT, encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 });
}

const css = committedBlob('src/css/suite/plexistash.css');
const viewer = committedBlob('src/js/suite/apps/plexistash/viewer.js');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-balanced declaration block for an exact selector prelude. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

const row = blockFor('.plexistash-viewer-link');
const link = blockFor('.plexistash-viewer-link a');

test('the viewer renders the raw href as one unbreakable flex-child string', () => {
    assert.match(viewer, /wrap\.className = 'plexistash-viewer-link'/);
    assert.match(viewer, /anchor\.textContent = href/,
        'the whole href becomes the anchor text');
    assert.match(row, /display:\s*flex\s*;/, 'link row is a flex row');
    assert.match(row, /max-width:\s*90%\s*;/, 'link row keeps its width cap');
});

test('the href shrinks below its min-content width and ellipsizes', () => {
    assert.match(link, /min-width:\s*0\s*;/,
        'without a zero floor the unbroken URL pins the flex row open');
    assert.match(link, /overflow:\s*hidden\s*;/, 'clipped tail stays clipped');
    assert.match(link, /text-overflow:\s*ellipsis\s*;/, 'mark the clipped tail');
    assert.match(link, /white-space:\s*nowrap\s*;/, 'keep the single line');
});

test('sibling shrink guards stay intact and row geometry is untouched', () => {
    assert.match(blockFor('.plexistash-file-copy'), /min-width:\s*0\s*;/);
    assert.match(blockFor('.plexistash-upload-name'), /min-width:\s*0\s*;/);
    assert.match(blockFor('.plexistash-upload-name'), /text-overflow:\s*ellipsis\s*;/);
    assert.doesNotMatch(link, /width:\s*\d+px/, 'no magic pixel width on the link');
    assert.match(row, /gap:\s*8px\s*;/, 'row gap is unchanged');
});
