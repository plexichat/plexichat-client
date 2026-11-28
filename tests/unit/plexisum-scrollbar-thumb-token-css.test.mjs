/**
 * Univer scrollbar-thumb token guard.
 *
 * suite/plexisum-univer.css declared its scrollbar thumb colour with a
 * theme-blind hex fallback (`#3a3f4b`). variables.css already defines
 * --border-color as an alias of the themed --border token, with the same
 * intent and an override in every theme. The fallback is now token-backed
 * (var(--border)), which resolves to the same colour in every theme while
 * keeping the cascade theme-aware if the alias is ever absent.
 *
 * Stylesheets are read from the committed tree (git show HEAD:path) so
 * assertions target authoritative content rather than a churning worktree.
 * String/scalar assertions only -- no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const gitDir = resolve(repo, '.git');

function committed(rel) {
    return execFileSync('git', ['--git-dir=' + gitDir, 'show', `HEAD:${rel}`], {
        cwd: repo,
        encoding: 'utf8',
    });
}

const univerCss = committed('src/css/suite/plexisum-univer.css');
const variablesCss = committed('src/css/base/variables.css');
const plain = univerCss.replace(/\/\*[\s\S]*?\*\//g, '');

test('the Univer scrollbar thumb fallback is token-backed, not a literal', () => {
    const m = plain.match(/--univer-scrollbar-thumb-color:\s*([^;]+);/);
    assert.ok(m, 'missing --univer-scrollbar-thumb-color declaration');
    const value = m[1].trim();
    assert.equal(value, 'var(--border-color, var(--border))',
        'the old #3a3f4b literal must be replaced by the theme border token');
    assert.doesNotMatch(value, /#[0-9a-f]{3,8}\b|rgba?\(|oklch\(/i,
        'no theme-blind colour literal in the scrollbar thumb fallback');
});

test('the border tokens backing the thumb resolve in every theme', () => {
    assert.match(variablesCss, /--border-color:\s*var\(--border\)\s*;/,
        'variables.css must define --border-color as an alias of --border');
    assert.match(variablesCss, /--border:\s*oklch\(/,
        'variables.css must define a themed --border');
    for (const theme of ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord']) {
        const start = variablesCss.indexOf(`[data-theme="${theme}"]`);
        assert.notEqual(start, -1, `missing theme: ${theme}`);
        const rest = variablesCss.slice(start);
        const next = rest.indexOf('\n[data-theme=', 2);
        const section = next > 0 ? rest.slice(0, next) : rest;
        assert.match(section, /--border:\s*oklch\(/, `${theme} must override --border`);
    }
});

test('the hover thumb keeps the themed muted-ink token', () => {
    const m = plain.match(/--univer-scrollbar-thumb-hover-color:\s*([^;]+);/);
    assert.ok(m, 'missing --univer-scrollbar-thumb-hover-color declaration');
    assert.match(m[1], /var\(--text-muted[,)]/, 'hover colour must come from --text-muted');
});
