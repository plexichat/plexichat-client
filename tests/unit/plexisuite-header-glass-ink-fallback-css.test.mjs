/**
 * Plexisuite header glass fallback — scalar CSS-text assertions only.
 *
 * The sticky `.plexisuite-header` paints token ink (--text-secondary subtitle
 * etc.) over `background: color-mix(in srgb, var(--bg-secondary) 88%,
 * transparent)` plus `backdrop-filter: blur(16px)`. With an 88% wash there is
 * no stable opaque surface: content bleeding through the 12% transparency, or
 * a browser that drops the blur (including forced-colors), can push that ink
 * under its contrast target. Its sibling blurred surface `.suite-topbar`
 * already keeps an opaque token fill before the glass; do the same here so the
 * ink stays legible while the normal-mode glass still wins where supported.
 * No happy-dom DOM diff; only string/scalar checks on committed CSS text.
 * Marker: plexisuite-header-glass-ink-fallback.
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

/** Read a committed blob from HEAD (authoritative, not the dirty worktree). */
function committedCss(rel) {
    return execFileSync('git', [
        `--git-dir=${gitDir}`, `--work-tree=${repo}`,
        'cat-file', '-p', `HEAD:${rel}`,
    ], {
        cwd: repo,
        env,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
    });
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const launcher = stripComments(committedCss('src/css/suite/launcher.css'));
const shell = stripComments(committedCss('src/css/layout/suite-shell.css'));
const variables = committedCss('src/css/base/variables.css');

/** Brace-balanced declaration body for an exact selector prelude. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('header is a blurred glass surface carrying token ink', () => {
    const body = ruleBody(launcher, '.plexisuite-header');
    assert.equal(/backdrop-filter:\s*blur\(16px\)\s*;/.test(body), true,
        'the glass blur must be preserved');
    assert.equal(
        /background:\s*color-mix\(in srgb,\s*var\(--bg-secondary\)\s+88%,\s*transparent\)\s*;/.test(body),
        true,
        'the 88% token-backed wash must be preserved (normal-mode unchanged)');

    // Non-vacuity: the surface really carries token ink, not decoration.
    const subtitle = ruleBody(launcher, '.plexisuite-subtitle');
    assert.equal(/color:\s*var\(--text-secondary\)\s*;/.test(subtitle), true,
        'the sticky header carries muted token ink that needs a stable surface');
    assert.equal(/--text-secondary:/.test(variables), true,
        'the ink must reference a real design token');
});

test('opaque token fallback precedes the glass declaration', () => {
    const body = ruleBody(launcher, '.plexisuite-header');
    const fallbackAt = body.indexOf('background: var(--bg-secondary);');
    const glassAt = body.indexOf('background: color-mix(');
    assert.notEqual(fallbackAt, -1, 'missing opaque token-backed fallback');
    assert.notEqual(glassAt, -1, 'missing glass declaration');
    assert.equal(fallbackAt < glassAt, true,
        'opaque fallback must come first so the glass wins where supported');
    assert.equal(glassAt - fallbackAt < 120, true,
        'fallback must stay adjacent to the glass declaration');
    assert.equal(/--bg-secondary:/.test(variables), true,
        'the fallback must reference a real design token');
    const snippet = body.slice(fallbackAt, glassAt);
    assert.doesNotMatch(snippet, /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(/,
        'the fallback must not introduce a hard-coded colour literal');
    assert.doesNotMatch(snippet, /transparent/,
        'the fallback itself must be opaque');
});

test('sibling blurred surface already declares the same fallback', () => {
    const body = ruleBody(shell, '.suite-topbar');
    const fallbackAt = body.indexOf('background: var(--bg-secondary);');
    const glassAt = body.indexOf('background: color-mix(');
    assert.notEqual(fallbackAt, -1, 'sibling topbar fallback not found');
    assert.equal(fallbackAt < glassAt, true,
        'sibling topbar fallback must precede its glass declaration');
});
