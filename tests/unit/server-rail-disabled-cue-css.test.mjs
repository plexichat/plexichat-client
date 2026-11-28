/**
 * Scalar guard for the disabled cue on server-rail tiles during a switch.
 *
 * server-list.js stamps `aria-disabled="true"` on every `.server-item` while
 * a switch is in flight, but sidebar.css had no matching rule: the tiles kept
 * `cursor: pointer`, the active tile kept its accent fill/shadow and every
 * tile kept the squircle hover lift, so the busy rail still read as clickable.
 * The fix gives that state a token-backed muted surface/ink, a dashed edge as
 * a non-colour shape cue, and neutralises the hover affordance at higher
 * specificity without touching the enabled rules or the focus ring.
 *
 * Stylesheets and sources are read from committed HEAD blobs via `git
 * cat-file`; UI244_HEAD may pin an earlier commit to prove non-vacuity.
 * Strings/scalars only -- no DOM, no happy-dom.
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
        env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = (process.env.UI244_HEAD || git('rev-parse', 'HEAD')).trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);
const css = committed('src/css/layout/sidebar.css');
const serverList = committed('src/js/modules/servers/parts/server-list.js');
const vars = committed('src/css/base/variables.css');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of the first `selector { ... }` block at/after `needle`. */
function blockAfter(needle) {
    const at = plain.indexOf(needle);
    assert.notEqual(at, -1, `missing selector: ${needle}`);
    const open = plain.indexOf('{', at);
    assert.notEqual(open, -1, `no block after: ${needle}`);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block after ${needle}`);
}

test('committed JS really marks every rail tile disabled while switching', () => {
    assert.match(serverList, /document\.querySelectorAll\('\.server-item'\)/,
        'all rail tiles are collected for the busy state');
    assert.match(serverList, /switchItems\.forEach\(\(el\) => el\.setAttribute\('aria-disabled', 'true'\)\)/,
        'aria-disabled is written on every tile');
    assert.match(serverList, /switchItems\.forEach\(\(el\) => el\.removeAttribute\('aria-disabled'\)\)/,
        'aria-disabled is cleared when the switch settles');
    // The enabled affordances that made the unstyled disabled state misleading
    // must still exist, so this is a real cue rather than a removed control.
    assert.match(blockAfter('.server-item {'), /cursor:\s*pointer\s*;/,
        'enabled tiles keep the pointer cue');
    assert.match(blockAfter('.server-item:hover {'), /transform:\s*scale\(1\.06\)\s*;/,
        'enabled tiles keep the hover lift');
    assert.match(blockAfter('.server-item.active {'), /background:\s*var\(--accent\)\s*;/,
        'enabled active tile keeps its accent fill');
});

test('aria-disabled rail tiles have a scoped, token-backed visual cue', () => {
    const selector = '.server-item[aria-disabled="true"],';
    assert.ok(plain.includes(selector), 'rail tiles have a matching disabled rule');
    const block = blockAfter(selector);
    assert.match(block, /cursor:\s*not-allowed\s*;/, 'no clickable pointer on a busy tile');
    assert.match(block, /transform:\s*none\s*;/, 'no hover lift on a busy tile');
    assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/, 'muted token surface');
    assert.match(block, /color:\s*var\(--text-muted\)\s*;/, 'muted token ink');
    assert.match(block, /border:\s*1px dashed var\(--border-strong\)\s*;/,
        'dashed edge is a non-colour shape cue');
    assert.match(block, /box-shadow:\s*none\s*;/, 'no active elevation on a busy tile');
    assert.doesNotMatch(block, /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b|rgba?\(|oklch\(/,
        'the rule must not hard-code colours');
    assert.doesNotMatch(block, /\boutline\s*:/,
        'the global :focus-visible ring is left intact on these tab stops');
    assert.match(block, /border-radius:\s*var\(--sq-lg\)\s*;/,
        'resting squircle shape survives the disabled hover');
});

test('the disabled rule outranks both hover rules without changing them', () => {
    const disabledAt = plain.indexOf('.server-item[aria-disabled="true"],');
    const addServerHover = plain.indexOf('.server-item.add-server:hover {');
    assert.ok(disabledAt > addServerHover,
        'disabled rule comes after the most specific hover rule so it wins ties');
    const addHover = blockAfter('.server-item.add-server:hover {');
    assert.match(addHover, /border-color:\s*var\(--accent\)\s*;/,
        'enabled add-server hover border untouched');
    assert.match(addHover, /transform:\s*scale\(1\.06\)\s*;/,
        'enabled add-server hover lift untouched');
    assert.match(blockAfter('.server-item.add-server {'),
        /border:\s*1px dashed var\(--border-strong, var\(--border\)\)\s*;/,
        'enabled add-server resting border untouched');
});

test('all referenced design tokens exist', () => {
    for (const token of ['--bg-tertiary', '--text-muted', '--border-strong', '--sq-lg']) {
        assert.match(vars, new RegExp(`${token}\\s*:`), `${token} is a real token`);
    }
});
