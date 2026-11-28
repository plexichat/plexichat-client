/**
 * UI-191: launcher app/recent cards draw their keyboard ring with the shared
 * --focus-ring token instead of the --shadow-xs elevation token used for
 * pointer hover. Stylesheets are read from committed HEAD blobs with
 * `git cat-file` (the committed tree is authoritative). Scalar/string
 * assertions only - no happy-dom, no DOM deep-diff. UI191_HEAD may pin a
 * commit for dry-runs; it defaults to HEAD.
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
        env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = (process.env.UI191_HEAD || git('rev-parse', 'HEAD')).trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);
const css = committed('src/css/suite/launcher.css');
const vars = committed('src/css/base/variables.css');
const reset = committed('src/css/base/reset.css');

const plain = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of the rule whose selector text equals `selector`. */
function ruleFor(source, selector) {
    const text = plain(source);
    const marker = selector + ' {';
    const start = text.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
    const open = text.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return text.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block for ' + selector);
}

const HOVER = '.plexisuite-app-card:hover,\n.plexisuite-recent-card:hover';
const FOCUS = '.plexisuite-app-card:focus-visible,\n.plexisuite-recent-card:focus-visible,\n.plexisuite-recent-card:focus-within';

test('pointer hover keeps its elevation shadow and is focus-free', () => {
    const hover = ruleFor(css, HOVER);
    assert.match(hover, /box-shadow:\s*var\(--shadow-xs\)\s*;/,
        'hover still uses the --shadow-xs elevation token');
    assert.equal(/:focus/.test(hover), false,
        'no keyboard/focus selector shares the hover elevation rule');
    assert.match(hover, /transform:\s*translateY\(-2px\)\s*;/,
        'hover lift is unchanged');
    assert.match(hover, /outline:\s*none\s*;/, 'pointer outline stays suppressed');
});

test('keyboard focus uses --focus-ring and stays layout-neutral', () => {
    const focus = ruleFor(css, FOCUS);
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the dedicated token');
    assert.equal(focus.includes('var(--shadow'), false,
        'no elevation token remains in the focus rule');
    assert.match(focus, /outline:\s*none\s*;/,
        'component specificity still suppresses the normal-theme outline');
    assert.match(focus, /transform:\s*translateY\(-2px\)\s*;/,
        'the card treatment is preserved on keyboard focus');
    assert.equal(
        /\b(?:padding|margin|width|height|min-width|min-height|display|position|top|right|bottom|left|gap|font-size)\s*:/.test(focus),
        false,
        'the focus rule changes no layout property');
});

test('no focus selector in launcher.css still uses a --shadow-* token', () => {
    const text = plain(css);
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let hits = 0;
    let first = '';
    let m;
    while ((m = re.exec(text)) !== null) {
        if (/:focus(-visible|-within)?\b/.test(m[1]) &&
            /box-shadow\s*:[^;]*var\(--shadow/.test(m[2])) {
            hits += 1;
            if (!first) first = m[1].trim().split('\n')[0];
        }
    }
    assert.equal(hits, 0, 'offending focus rule: ' + first);
});

test('the shared token, hover token and forced-colors fallback are intact', () => {
    assert.match(vars,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)\s*;/,
        'shared double ring still resolves through --ring');
    assert.match(vars, /--shadow-xs:\s*0 1px 2px rgb\(0 0 0 \/ 0\.2\)\s*;/,
        'hover elevation token is still defined');
    assert.match(reset,
        /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important\s*;/,
        'forced-colors still supplies the system-colour outline');
});

test('sibling launcher controls use the same focus-ring token', () => {
    const count = (css.match(/box-shadow:\s*var\(--focus-ring\)\s*;/g) || []).length;
    assert.equal(count >= 3, true,
        'expected at least three launcher --focus-ring rules, found ' + count);
});
