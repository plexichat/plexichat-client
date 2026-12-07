/**
 * `.profile-banner` gradient endpoint — token-consistency regression.
 *
 * The banner painted `color-mix(in srgb, var(--accent) 60%, #000)`. That bare
 * `#000` is an exact duplicate of the `--color-primary-contrast` token in
 * base/variables.css: the token is `oklch(0% 0 0deg)`, i.e. pure black
 * (#000000). It is declared once on :root and never redeclared inside a theme
 * block, so no theme override can change the endpoint. Binding the literal to
 * the token leaves the computed gradient identical in every theme.
 *
 * Stylesheets are read from the committed HEAD blobs via `git cat-file`, so a
 * concurrently staged/stale working-tree copy cannot mask the audited change.
 * String/scalar assertions only — no happy-dom, no DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GD = fileURLToPath(new URL('../../.git', import.meta.url));
const GIT_ENV = { ...process.env };
delete GIT_ENV.GIT_DIR;
delete GIT_ENV.GIT_WORK_TREE;
delete GIT_ENV.GIT_INDEX_FILE;
const git = (...args) => execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + ROOT, ...args], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: GIT_ENV,
});
const readHead = (p) => git('cat-file', 'blob', `HEAD:${p}`);

const css = readHead('src/css/features/profile.css').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readHead('src/css/base/variables.css');
const SELECTOR = '.profile-banner';

/** Exact, brace-balanced declaration body for a selector. */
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
    assert.fail('unterminated block');
}

const banner = ruleBody(css, SELECTOR);

test('--color-primary-contrast resolves to exactly the retired #000 literal', () => {
    const m = /--color-primary-contrast:\s*oklch\(\s*(\d+)%\s+([\d.]+)\s+([\d.]+)deg\s*\)\s*;/.exec(tokens);
    assert.ok(m, 'token must be an oklch colour');
    assert.equal(Number(m[1]), 0, 'lightness is zero');
    assert.equal(Number(m[2]), 0, 'chroma is zero');
    // L=0 and C=0 pin every sRGB channel to 0, i.e. #000000 == the old #000.
    assert.equal('#' + [0, 0, 0].map((c) => c.toString(16).padStart(2, '0')).join(''), '#000000');
});

test('.profile-banner binds its gradient endpoint to the contrast token', () => {
    assert.match(
        banner,
        /background:\s*linear-gradient\(135deg,\s*var\(--accent\),\s*color-mix\(in srgb,\s*var\(--accent\)\s+60%,\s*var\(--color-primary-contrast\)\)\)\s*;/,
        'the bare #000 endpoint must be var(--color-primary-contrast)',
    );
    assert.equal(/#0{3,6}\b/i.test(banner), false, 'no hard-coded black literal remains on the banner');
    assert.equal((banner.match(/var\(--color-primary-contrast\)/g) || []).length, 1,
        'exactly one token-backed endpoint');
});

test('banner geometry and the 60% accent mix are preserved', () => {
    assert.match(banner, /width:\s*100%\s*;/);
    assert.match(banner, /height:\s*100px\s*;/);
    assert.match(banner, /position:\s*relative\s*;/);
    assert.match(banner, /color-mix\(in srgb,\s*var\(--accent\)\s+60%,/);
});

test('no theme block overrides the token, so appearance cannot drift', () => {
    const themes = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];
    for (const theme of themes) {
        const at = tokens.indexOf(`[data-theme="${theme}"] {`);
        assert.notEqual(at, -1, `missing theme block: ${theme}`);
        const open = tokens.indexOf('{', at);
        let depth = 0, close = -1;
        for (let i = open; i < tokens.length; i += 1) {
            if (tokens[i] === '{') depth += 1;
            else if (tokens[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.ok(close > open, `unbalanced theme block: ${theme}`);
        assert.doesNotMatch(tokens.slice(open + 1, close), /--color-primary-contrast\s*:/,
            `${theme} must not override --color-primary-contrast`);
    }
});
