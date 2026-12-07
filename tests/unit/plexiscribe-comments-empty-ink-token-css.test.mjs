/**
 * Dead-fallback sweep for the PlexiScribe comments empty state.
 *
 * --text-muted is declared on :root and re-declared by every [data-theme]
 * block; no theme cancels it. The old
 * `color: var(--text-muted, var(--text-muted))` therefore had a
 * self-referential fallback: both branches resolve to the same always-defined
 * token, so the fallback could never change the computed value. Binding the
 * color to the bare token removes dead code with no appearance change.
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

const css = committed('src/css/features/plexiscribe.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = committed('src/css/base/variables.css');
const SELECTOR = '.plexiscribe-comments-empty';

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

const rule = ruleBody(css, SELECTOR);

test('--text-muted is always defined, so the fallback could never fire', () => {
    assert.match(variables, /--text-muted:\s*oklch\(/,
        ':root must define --text-muted so every theme inherits it');
    for (const theme of ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord']) {
        assert.notEqual(
            variables.indexOf(`[data-theme="${theme}"] {`), -1,
            `missing theme block: ${theme}`,
        );
    }
    assert.equal(
        /--text-muted:\s*(?:initial|unset|revert|revert-layer)\b/.test(variables), false,
        'no theme may cancel the inherited --text-muted token',
    );
});

test('empty-state ink binds to the bare --text-muted token', () => {
    assert.match(rule, /color:\s*var\(--text-muted\)\s*;/,
        'color must use the bare token');
    assert.doesNotMatch(rule, /var\(--text-muted\s*,/,
        'no fallback remains on the empty-state color');
    assert.equal((rule.match(/color\s*:/g) || []).length, 1,
        'exactly one color declaration in the rule');
});

test('empty-state layout and the dead fallback removal', () => {
    assert.match(rule, /margin:\s*0\s*;/, 'margin is preserved');
    assert.match(rule, /padding:\s*20px 8px\s*;/, 'padding is preserved');
    assert.match(rule, /text-align:\s*center\s*;/, 'alignment is preserved');
    assert.match(rule, /font-size:\s*0\.8125rem\s*;/, 'font size is preserved');
    assert.doesNotMatch(rule, /var\(--text-muted\s*,\s*var\(--text-muted\s*\)\)/,
        'the self-referential fallback is gone');
});
