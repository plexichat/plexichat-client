/**
 * `.whiteboard-field input[type="range"]` accent-colour guard.
 *
 * --accent is declared on :root and re-declared by several [data-theme]
 * blocks; the remaining themes inherit it. The old
 * `var(--accent, var(--accent))` therefore had a self-referential fallback:
 * both branches resolved to the same token, so it could never change the
 * computed value. Binding accent-color to the bare token removes dead code
 * with no appearance change.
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
const SELECTOR = '.whiteboard-field input[type="range"]';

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

const rangeRule = ruleBody(css, SELECTOR);

test('--accent is always defined, so the fallback could never fire', () => {
    const rootBody = blockBody(variables, ':root {');
    assert.match(rootBody, /--accent:\s*oklch\(/,
        ':root must define --accent so every theme inherits it');
    for (const theme of ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord']) {
        assert.notEqual(
            variables.indexOf(`[data-theme="${theme}"] {`), -1,
            `missing theme block: ${theme}`,
        );
    }
    assert.equal(
        /--accent:\s*(?:initial|unset|revert|revert-layer)\b/.test(variables), false,
        'no theme may cancel the inherited --accent token',
    );
});

test('range accent-color binds to the bare --accent token', () => {
    assert.match(rangeRule, /accent-color:\s*var\(--accent\)\s*;/,
        'accent-color must use the bare token');
    assert.doesNotMatch(rangeRule, /var\(--accent\s*,/,
        'no fallback remains on accent-color');
    assert.equal((rangeRule.match(/accent-color\s*:/g) || []).length, 1,
        'exactly one accent-color declaration');
});

test('slider geometry is unchanged', () => {
    assert.match(rangeRule, /width:\s*80px\s*;/, 'the 80px slider width is preserved');
    assert.doesNotMatch(rangeRule, /var\(--accent\s*,\s*var\(--accent\s*\)\)/,
        'the self-referential fallback is gone');
});
