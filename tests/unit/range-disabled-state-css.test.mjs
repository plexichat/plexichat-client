/**
 * Regression for the native range slider in components/inputs.css.
 *
 * `input[type="range"]` is given `-webkit-appearance: none` / `appearance:
 * none` and the UA track + thumb are replaced with token-backed chrome. The
 * replacement styles the resting track, both thumbs and :focus-visible, but
 * has no :disabled rule: stripping the native appearance also strips the UA's
 * disabled dimming, so a disabled slider looks identical to an enabled one.
 * Its sibling custom control (the .toggle switch) styles rest/checked/focus/
 * disabled, so the range was the only native appearance-none control missing
 * a visible state. The fix mutes track + thumb with existing tokens and sets
 * a not-allowed cursor without touching any geometry.
 *
 * Stylesheets are read from committed HEAD blobs with `git cat-file`, so a
 * stale or concurrently staged worktree copy cannot mask the audited change.
 * Scalar/string assertions only -- no DOM, no happy-dom deep-diff.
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
    return execFileSync(
        'git',
        ['--git-dir=' + gitDir, '--work-tree=' + repo, 'cat-file', '-p', `HEAD:${rel}`],
        { cwd: repo, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env },
    );
}

const cssRaw = committed('src/css/components/inputs.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = committed('src/css/base/variables.css');

function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} rule not found in committed inputs.css`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated rule: ${selector}`);
}

const range = ruleBody(css, 'input[type="range"]');
const thumbWebkit = ruleBody(css, 'input[type="range"]::-webkit-slider-thumb');
const thumbMoz = ruleBody(css, 'input[type="range"]::-moz-range-thumb');
const focus = ruleBody(css, 'input[type="range"]:focus-visible');
const disabled = ruleBody(css, 'input[type="range"]:disabled');
const disabledWebkit = ruleBody(css, 'input[type="range"]:disabled::-webkit-slider-thumb');
const disabledMoz = ruleBody(css, 'input[type="range"]:disabled::-moz-range-thumb');

test('range keeps its appearance-none token-backed replacement', () => {
    assert.equal(/appearance:\s*none\s*;/.test(range), true);
    assert.equal(/-webkit-appearance:\s*none\s*;/.test(range), true);
    assert.equal(/background:\s*var\(--bg-tertiary\)\s*;/.test(range), true);
    assert.equal(/height:\s*6px\s*;/.test(range), true, 'track height unchanged');
    assert.equal(/border-radius:\s*3px\s*;/.test(range), true, 'track radius unchanged');
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(thumbWebkit), true);
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(thumbMoz), true);
    assert.equal(/outline:\s*2px solid var\(--ring\)\s*;/.test(focus), true,
        'keyboard focus ring is unchanged');
});

test('disabled range has a token-backed visible state', () => {
    assert.equal(/background:\s*var\(--bg-secondary\)\s*;/.test(disabled), true,
        'disabled track uses an existing surface token');
    assert.equal(/cursor:\s*not-allowed\s*;/.test(disabled), true,
        'disabled slider advertises its state with the cursor');
    assert.equal(/background:\s*var\(--text-muted\)\s*;/.test(disabledWebkit), true,
        'webkit thumb is muted with an existing ink token');
    assert.equal(/background:\s*var\(--text-muted\)\s*;/.test(disabledMoz), true,
        'firefox thumb is muted with the same token');
    assert.equal(/--bg-secondary\s*:/.test(tokens), true,
        '--bg-secondary is an existing token');
    assert.equal(/--text-muted\s*:/.test(tokens), true,
        '--text-muted is an existing token');
});

test('disabled styling preserves layout', () => {
    for (const [name, body] of [
        ['disabled track', disabled],
        ['disabled webkit thumb', disabledWebkit],
        ['disabled firefox thumb', disabledMoz],
    ]) {
        assert.equal(/\b(?:width|height|padding|margin|border|border-radius|top|left)\s*:/.test(body), false,
            `${name} must not change geometry`);
    }
    assert.equal(/width:\s*16px\s*;/.test(thumbWebkit), true, '16px webkit thumb unchanged');
    assert.equal(/width:\s*16px\s*;/.test(thumbMoz), true, '16px firefox thumb unchanged');
});
