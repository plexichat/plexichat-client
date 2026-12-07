/**
 * UI-169: keyboard focus ring for the tier-limit `.profile-badge` control.
 *
 * members.js renders badges that carry tier limits as role="button",
 * tabindex="0" elements; profile.css gave them a pointer-only :hover cue
 * (background / shadow / lift) and no component-level :focus-visible rule,
 * so keyboard focus had no control-specific token ring. The fix draws the
 * shared --focus-ring token as a layout-neutral box-shadow with outline:none
 * at component specificity; the forced-colors global :focus-visible rule
 * (!important, CanvasText) still wins once box-shadows are stripped.
 *
 * Stylesheets are read from the committed tree (git show HEAD:path), so a
 * stale or decoy worktree copy cannot mask the audited change. String/scalar
 * assertions only - no DOM, no happy-dom, no deep-diff.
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
        ['--git-dir=' + gitDir, '--work-tree=' + repo, 'show', `HEAD:${rel}`],
        { cwd: repo, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env },
    );
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = stripComments(committed('src/css/features/profile.css'));
const js = committed('src/js/members.js');
const reset = committed('src/css/base/reset.css');
const vars = committed('src/css/base/variables.css');
const entry = committed('src/css/entry-main.css');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} rule not found`);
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

test('tier-limit badges are keyboard-focusable custom controls with a hover cue', () => {
    assert.equal(js.includes('tabindex="0" role="button"'), true,
        'members.js declares role=button / tabindex=0 for tier-limit badges');
    assert.equal(js.includes('class="profile-badge"'), true,
        'the control carries the .profile-badge class');
    assert.match(ruleBody(css, '.profile-badge:hover'), /background:\s*var\(--bg-hover\)\s*;/,
        'pointer hover cue is retained');
});

test('badges gain a token-backed, layout-neutral keyboard focus ring', () => {
    const focus = ruleBody(css, '.profile-badge:focus-visible');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('--focus-ring is the documented box-shadow token', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors CanvasText outline survives and profile.css loads after reset', () => {
    const fcAt = reset.indexOf('@media (forced-colors: active)');
    assert.notEqual(fcAt, -1, 'reset.css forced-colors block missing');
    const focusAt = reset.indexOf(':focus-visible', fcAt);
    const close = reset.indexOf('}', focusAt);
    assert.match(reset.slice(focusAt, close), /outline:\s*2px solid CanvasText\s*!important\s*;/,
        'global forced-colors outline beats the component box-shadow');
    assert.equal(entry.indexOf('./features/profile.css') > entry.indexOf('./base/reset.css'), true,
        'component rule can override the normal-theme global outline');
});
