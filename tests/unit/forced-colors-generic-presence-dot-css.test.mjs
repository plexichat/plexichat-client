/**
 * Windows High Contrast / `forced-colors: active` regression for the generic
 * presence dot in components/avatars.css.
 *
 * `.presence-dot.<state>` (user panel, friend/member rows, message headers)
 * marks presence only with an author `background` token. The sibling presence
 * indicators (`.profile-presence-dot`, `.member-status`, `.status-indicator`)
 * already remap those states to system colours, but this dot did not:
 * forced-colors collapses every fill to Canvas and drops the inset box-shadow
 * that drew the offline ring, so all states rendered as the same plain disc.
 * The guard maps each state to a distinct system colour plus a CanvasText edge
 * and leaves the normal-theme tokens untouched.
 *
 * Scalar stylesheet-text assertion only (no DOM). CSS is read from a committed
 * blob (the shared working tree may hold decoys); set UI248_CSS_REF to pin a
 * revision for non-vacuity checks.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(REPO_ROOT, '.git');
const CSS_PATH = 'src/css/components/avatars.css';
const REF = process.env.UI248_CSS_REF || 'HEAD';
const MARKER = '@media (forced-colors: active)';

function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${REPO_ROOT}`,
        'cat-file', 'blob', `${REF}:${relPath}`,
    ], { cwd: REPO_ROOT, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
}

function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

test('forced-colors maps the generic presence dot states to distinct system colours', () => {
    const css = committedBlob(CSS_PATH);
    const start = css.indexOf(MARKER);
    assert.notEqual(start, -1,
        'avatars.css must guard the generic presence dot in forced-colors');

    const block = blockBody(css, start);
    assert.equal(block.includes('var(--'), false,
        'author tokens collapse in forced-colors and must not be relied on');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the dot visible against its halo');
    assert.equal(/background:\s*Canvas\s*;/.test(block), true,
        'the resting fill must be the system canvas colour');
    assert.equal(/\.presence-dot\.online\s*\{\s*background:\s*Highlight\s*;/.test(block), true,
        'online');
    assert.equal(/\.presence-dot\.idle\s*\{\s*background:\s*LinkText\s*;/.test(block), true,
        'idle');
    assert.equal(/\.presence-dot\.dnd\s*\{\s*background:\s*ButtonText\s*;/.test(block), true,
        'dnd');
    assert.equal(/\.presence-dot\.offline,\s*\.presence-dot\.invisible\s*\{\s*background:\s*GrayText\s*;/.test(block), true,
        'offline / invisible');

    const systemColours = ['Highlight', 'LinkText', 'ButtonText', 'GrayText'];
    assert.equal(new Set(systemColours).size, systemColours.length,
        'presence states must map to distinct system colours');

    // The guard is additive: it sits after the normal-theme rules, which keep
    // their original author tokens and ::after shape cues.
    const baseDot = css.indexOf('.presence-dot {');
    assert.equal(start > baseDot, true,
        'the forced-colors block must come after the normal-theme dot rule');
    assert.equal(/\.presence-dot\.online\s*\{\s*background:\s*var\(--success\)\s*;/.test(css.slice(0, start)), true,
        'the normal-theme online colour must stay untouched');
    assert.equal(/\.presence-dot\.offline::after\s*,/.test(css.slice(0, start)), true,
        'the normal-theme shape cue must stay untouched');
});
