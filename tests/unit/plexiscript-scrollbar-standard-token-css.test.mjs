/**
 * UI-198: standard `scrollbar-width` / `scrollbar-color` for the PlexiScript
 * editor.
 *
 * `.plexiscript-editor` is a real scroll container (`overflow: auto`) whose
 * scrollbar was styled only through `::-webkit-scrollbar*` pseudo-elements.
 * Firefox ignores those and paints its own token-unaware scrollbar. Binding
 * the standard properties to the exact tokens the webkit track/thumb use
 * keeps the Firefox scrollbar visually in step with Chromium/Safari.
 *
 * CSS is read from committed HEAD blobs via `git cat-file` - scalar/string
 * assertions only, no happy-dom and no DOM deep-diff.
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

const HEAD = git('rev-parse', 'HEAD').trim();
const css = git('cat-file', 'blob', `${HEAD}:src/css/features/plexiscript.css`);

/** Brace-balanced declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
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

const editor = ruleBody(css, '.plexiscript-editor');
const thumb = ruleBody(css, '.plexiscript-editor::-webkit-scrollbar-thumb');
const track = ruleBody(css, '.plexiscript-editor::-webkit-scrollbar-track');
const bar = ruleBody(css, '.plexiscript-editor::-webkit-scrollbar');
const hover = ruleBody(css, '.plexiscript-editor::-webkit-scrollbar-thumb:hover');

test('the editor scroll container declares standard scrollbar properties', () => {
    assert.match(editor, /overflow:\s*auto\s*;/, 'still a scroll container');
    assert.match(editor, /scrollbar-width:\s*thin\s*;/);
    assert.match(editor, /scrollbar-color:\s*var\(--bg-tertiary\)\s+var\(--bg-primary\)\s*;/);
    assert.equal((editor.match(/scrollbar-width\s*:/g) || []).length, 1, 'one width declaration');
    assert.equal((editor.match(/scrollbar-color\s*:/g) || []).length, 1, 'one colour declaration');
});

test('standard thumb/track tokens mirror the webkit rules exactly', () => {
    const standard = /scrollbar-color:\s*(var\(--[\w-]+\))\s+(var\(--[\w-]+\))\s*;/.exec(editor);
    const webkitThumb = /background:\s*(var\(--[\w-]+\))\s*;/.exec(thumb);
    const webkitTrack = /background:\s*(var\(--[\w-]+\))\s*;/.exec(track);
    assert.ok(standard, 'scrollbar-color is two var() tokens');
    assert.ok(webkitThumb, 'webkit thumb uses a var() token');
    assert.ok(webkitTrack, 'webkit track uses a var() token');
    assert.equal(standard[1], webkitThumb[1], 'thumb ink matches webkit thumb');
    assert.equal(standard[2], webkitTrack[1], 'track ink matches webkit track');
});

test('the webkit appearance is left intact', () => {
    assert.match(bar, /width:\s*8px\s*;/);
    assert.match(bar, /height:\s*8px\s*;/);
    assert.match(thumb, /border-radius:\s*4px\s*;/);
    assert.match(hover, /background:\s*var\(--border-strong\)\s*;/);
});

test('no raw colour literal slipped into scrollbar-color', () => {
    const decl = /scrollbar-color:\s*([^;]+);/.exec(editor);
    assert.ok(decl);
    assert.doesNotMatch(decl[1], /#[\da-f]{3,8}|rgba?\(|hsla?\(|\b(?:white|black|gray|grey|transparent)\b/i);
    assert.match(decl[1], /^var\(--[\w-]+\)\s+var\(--[\w-]+\)$/, 'thumb and track are both tokens');
});
