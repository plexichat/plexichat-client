/**
 * UI-211: contain overscroll on the PlexiStash command ribbon.
 *
 * `.plexistash-commandbar` is a horizontal scroll container (`overflow-x:
 * auto`) living inside the scrollable PlexiSuite workspace. Its sibling
 * command ribbons (.plexisum-ribbon, .plexiscribe-ribbon-tabs) already set
 * `overscroll-behavior-x: contain`, but the Stash ribbon did not, so reaching
 * its horizontal scroll boundary chained scrolling to the workspace/page.
 * `overscroll-behavior: contain` stops that chain without touching any visual
 * declaration (geometry, colour and type tokens stay unchanged).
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
const stashCss = git('cat-file', 'blob', `${HEAD}:src/css/suite/plexistash.css`);
const sumCss = git('cat-file', 'blob', `${HEAD}:src/css/suite/plexisum.css`);
const scribeCss = git('cat-file', 'blob', `${HEAD}:src/css/features/plexiscribe.css`);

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

const commandbar = ruleBody(stashCss, '.plexistash-commandbar');

test('the Stash command ribbon is still a horizontal scroll container', () => {
    assert.match(commandbar, /overflow-x:\s*auto\s*;/);
});

test('the Stash ribbon contains overscroll like its sibling ribbons', () => {
    assert.match(commandbar, /overscroll-behavior:\s*contain\s*;/, 'Stash ribbon contains');
    assert.equal((commandbar.match(/overscroll-behavior\s*:/g) || []).length, 1,
        'exactly one overscroll declaration');
    // PlexiSum's containment lives in its narrow-viewport rule; PlexiScribe's
    // in the ribbon rule itself. Match the declaration in either case.
    assert.match(sumCss, /\.plexisum-ribbon\s*\{[^}]*overscroll-behavior-x:\s*contain\s*;/,
        'PlexiSum sibling ribbon contains');
    assert.match(scribeCss, /\.plexiscribe-ribbon-tabs\s*\{[^}]*overscroll-behavior-x:\s*contain\s*;/,
        'PlexiScribe sibling ribbon contains');
});

test('the fix is appearance-neutral: visual declarations are unchanged', () => {
    assert.match(commandbar, /display:\s*flex\s*;/);
    assert.match(commandbar, /padding:\s*7px 10px\s*;/);
    assert.match(commandbar, /border-bottom:\s*1px solid var\(--border\)\s*;/);
    const decl = /overscroll-behavior:\s*([^;]+);/.exec(commandbar);
    assert.ok(decl, 'overscroll declaration present');
    assert.equal(decl[1].trim(), 'contain', 'overscroll value is contain');
});
