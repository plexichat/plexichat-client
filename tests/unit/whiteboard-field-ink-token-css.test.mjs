/**
 * `.whiteboard-field` ink-token guard.
 *
 * --text-secondary is declared on :root and re-declared by every [data-theme]
 * block; no theme cancels it. The old
 * `color: var(--text-secondary, var(--text-secondary))` had a self-referential
 * fallback: both branches resolved to the same token, so it could never
 * change the computed value. Binding the colour to the bare token removes dead
 * code with no appearance change.
 *
 * Stylesheets are read from the committed tree (git show HEAD:path), so a
 * concurrently staged or stale worktree copy cannot mask the audited change.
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
    return execFileSync(
        'git',
        ['--git-dir=' + gitDir, '--work-tree=' + repo, 'show', `HEAD:${rel}`],
        { cwd: repo, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env },
    );
}

const cssRaw = committed('src/css/features/whiteboard.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const variables = committed('src/css/base/variables.css');
const SELECTOR = '.whiteboard-field';

function blockBody(source, marker) {
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `missing block: ${marker}`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated block: ${marker}`);
}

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

const fieldRule = ruleBody(css, SELECTOR);

test('--text-secondary is always defined, so the fallback could never fire', () => {
    const rootBody = blockBody(variables, ':root {');
    assert.match(rootBody, /--text-secondary:\s*oklch\(/,
        ':root must define --text-secondary so every theme inherits it');
    for (const theme of ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord']) {
        const body = blockBody(variables, `[data-theme="${theme}"] {`);
        assert.match(body, /--text-secondary:\s*oklch\(/,
            `theme ${theme} must define --text-secondary`);
    }
    assert.equal(
        /--text-secondary:\s*(?:initial|unset|revert|revert-layer)\b/.test(variables), false,
        'no theme may cancel the inherited --text-secondary token',
    );
});

test('field ink binds to the bare --text-secondary token', () => {
    assert.match(fieldRule, /color:\s*var\(--text-secondary\)\s*;/,
        'colour must use the bare token');
    assert.doesNotMatch(fieldRule, /var\(--text-secondary\s*,/,
        'no fallback remains on the field colour');
    assert.equal((fieldRule.match(/color\s*:/g) || []).length, 1,
        'exactly one colour declaration in the field rule');
});

test('field geometry and type are unchanged', () => {
    assert.match(fieldRule, /display:\s*inline-flex\s*;/, 'display unchanged');
    assert.match(fieldRule, /align-items:\s*center\s*;/, 'align-items unchanged');
    assert.match(fieldRule, /gap:\s*6px\s*;/, 'gap unchanged');
    assert.match(fieldRule, /font-size:\s*var\(--text-xs,\s*12px\)\s*;/, 'font-size unchanged');
    assert.doesNotMatch(fieldRule, /var\(--text-secondary\s*,\s*var\(--text-secondary\s*\)\)/,
        'the self-referential fallback is gone');
});
