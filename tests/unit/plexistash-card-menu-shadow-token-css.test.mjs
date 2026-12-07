/**
 * PlexiStash card-menu elevation token guard.
 *
 * `.plexistash-card-menu` carried a theme-blind box-shadow fallback
 * (`0 8px 24px rgb(0 0 0 / 0.3)`) that exactly duplicated the default
 * --shadow-elevated token (`0 8px 24px var(--shadow-color)` with the root
 * --shadow-color: rgb(0, 0, 0, 0.3)). The fallback is now token-backed with
 * var(--shadow-elevated). Appearance is unchanged because --shadow-md is
 * defined globally, so the fallback never fires; if it ever does, it now
 * follows --shadow-color across themes instead of pinning the dark wash.
 *
 * Stylesheets are read from the committed tree (git show HEAD:path) so the
 * assertions target authoritative content, not a churning worktree.
 * String/scalar assertions only -- no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const gitDir = resolve(repo, '.git');
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function committed(rel) {
    return execFileSync('git', ['--git-dir=' + gitDir, '--work-tree=' + repo, 'show', `HEAD:${rel}`], {
        cwd: repo,
        encoding: 'utf8',
        env,
    });
}

const css = committed('src/css/suite/plexistash.css');
const variables = committed('src/css/base/variables.css');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block of an exact `selector { ... }` rule. */
function ruleBlock(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.ok(open !== -1 && close > open, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('card menu elevation fallback is the shadow token, not a literal', () => {
    const block = ruleBlock(plain, '.plexistash-card-menu');
    assert.match(block, /box-shadow:\s*var\(--shadow-md,\s*var\(--shadow-elevated\)\)\s*;/);
    assert.doesNotMatch(block, /box-shadow:[^;]*rgb\(/);
});

test('the retired hard-coded literal is gone from the committed stylesheet', () => {
    assert.doesNotMatch(plain, /0 8px 24px rgb\(0 0 0 \/ 0\.3\)/);
});

test('the token reproduces the prior elevation, so appearance is preserved', () => {
    assert.match(variables, /--shadow-elevated:\s*0 8px 24px var\(--shadow-color\)\s*;/);
    assert.match(variables, /--shadow-color:\s*rgb\(0, 0, 0, 0\.3\)\s*;/);
    assert.match(variables, /--shadow-md:\s*0 4px 6px rgb\(0, 0, 0, 0\.1\)\s*;/);
});
