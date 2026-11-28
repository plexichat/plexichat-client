/**
 * UI-204: the Phosphor icon-font @font-face src used a root-relative url that
 * resolved to `fonts/Phosphor.woff2`, a path with no blob in the committed
 * tree. The real committed asset lives at `public/fonts/Phosphor.woff2`; the
 * src now reaches it relative to the stylesheet's own directory, which both
 * resolves in HEAD and is processed correctly by the bundler.
 *
 * Stylesheets are read from committed HEAD blobs (cat-file) as text only -
 * scalar/string assertions, no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
    return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
        env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const css = git('cat-file', 'blob', `${HEAD}:src/css/phosphor.css`);

function blobExists(rel) {
    try {
        git('cat-file', '-e', `${HEAD}:${rel}`);
        return true;
    } catch {
        return false;
    }
}

test('Phosphor @font-face src resolves to a committed asset', () => {
    assert.equal(css.includes('url("/fonts/Phosphor.woff2")'), false,
        'the broken root-relative url is gone');
    assert.equal(css.includes('url("../../public/fonts/Phosphor.woff2")'), true,
        'src reaches the real committed font from the stylesheet directory');
    assert.equal(blobExists('public/fonts/Phosphor.woff2'), true,
        'the corrected target exists in the committed HEAD tree');
    assert.equal(blobExists('fonts/Phosphor.woff2'), false,
        'the old target was genuinely absent from HEAD');
});

test('the @font-face descriptor is otherwise unchanged', () => {
    assert.match(css, /@font-face\s*\{[^}]*font-family:\s*Phosphor\s*;/);
    assert.match(css, /@font-face\s*\{[^}]*url\("(?:\.\.\/){2}public\/fonts\/Phosphor\.woff2"\)\s+format\("woff2"\)/);
    assert.match(css, /font-weight:\s*normal\s*;/);
    assert.match(css, /font-style:\s*normal\s*;/);
});
