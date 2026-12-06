/**
 * PlexiStash upload progress bar -- motion-token consistency regression.
 *
 * addQueueRow() in upload.js styled the progress bar with
 * `transition: 'width 120ms linear'`, an exact duplicate of the
 * `--dur-fast: 120ms` token defined in base/variables.css. The literal is
 * replaced by var(--dur-fast); the 120ms timing, the `linear` easing, and the
 * global prefers-reduced-motion clamp in base/reset.css are unchanged.
 *
 * Scalar/string source-text assertions only -- no happy-dom, no DOM diff.
 * Every stylesheet/source is read from the committed HEAD blob via `git cat-file`
 * so a stale or staged working-tree copy cannot mask the change.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = resolve(REPO_ROOT, '.git');

function headBlob(rel) {
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${REPO_ROOT}`,
        'cat-file', 'blob', `HEAD:${rel}`,
    ], { encoding: 'utf8' });
}

const UPLOAD = headBlob('src/js/suite/apps/plexistash/upload.js');
const VARS = headBlob('src/css/base/variables.css');
const RESET = headBlob('src/css/base/reset.css');

test('the audited literal duplicated an existing duration token (non-vacuity)', () => {
    assert.match(VARS, /--dur-fast:\s*120ms\s*;/,
        '--dur-fast is exactly 120ms, the replaced literal');
});

test('the progress-bar width tween binds to --dur-fast, not a literal', () => {
    assert.match(UPLOAD, /transition:\s*'width var\(--dur-fast\) linear'/,
        'the width tween must use var(--dur-fast) with the original linear easing');
    assert.doesNotMatch(UPLOAD, /width\s+120ms\s+linear/,
        'the hard-coded 120ms duplicate must be gone');
});

test('computed timing and easing are preserved', () => {
    const m = /--dur-fast:\s*(\d+)ms\s*;/.exec(VARS);
    assert.ok(m, 'token must resolve to a millisecond value');
    assert.equal(Number(m[1]), 120, 'the computed duration is still 120ms');
    assert.match(UPLOAD, /transition:\s*'width var\(--dur-fast\) linear'/,
        'the linear timing function is unchanged');
});

test('the global reduced-motion duration clamp is intact', () => {
    assert.match(RESET,
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition-duration:\s*0\.01ms\s*!important\s*;/,
        'reduced-motion still clamps the transition duration to 0.01ms');
});
