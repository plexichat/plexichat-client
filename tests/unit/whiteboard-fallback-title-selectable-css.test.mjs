/**
 * UI-238: the PlexiBoard modal's no-ArtifactPanel fallback header carried
 * `user-select:none` on the whole flex row, so the visible artifact title —
 * user-authored text the normal header lets you copy — could not be selected.
 * Suppression stays on the header (its drag chrome); the title span opts back
 * into selectable text.
 *
 * CSS/markup strings are read from committed blobs via `git cat-file`; scalar
 * assertions only, no happy-dom and no DOM deep-diff. UI238_HEAD may pin a
 * candidate commit for the pre-land check; it defaults to HEAD.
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

const REF = (process.env.UI238_HEAD || git('rev-parse', 'HEAD')).trim();
const js = git('cat-file', 'blob', `${REF}:src/js/whiteboard/lifecycle.js`);
const css = git('cat-file', 'blob', `${REF}:src/css/features/whiteboard.css`);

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

const headerMatch = /<div style="([^"]*)" id="' \+ MODAL_ID \+ '-header">/.exec(js);
assert.ok(headerMatch, 'fallback header markup is live');
const headerStyle = headerMatch[1];

const titleMatch = /<span style="([^"]*)">' \+ escapeHtmlText\(state\.artifact && state\.artifact\.title/.exec(js);
assert.ok(titleMatch, 'fallback title span is live');
const titleStyle = titleMatch[1];

test('fallback header keeps selection suppression on its drag chrome', () => {
    assert.match(headerStyle, /user-select:\s*none\s*;/, 'header still suppresses selection');
    assert.match(headerStyle, /cursor:\s*grab\s*;/, 'drag cue preserved');
    assert.match(headerStyle, /border-bottom:\s*1px solid #2a2a36\s*;/, 'chrome divider preserved');
});

test('fallback title opts back into selectable text', () => {
    assert.match(titleStyle, /user-select:\s*text\s*;/, 'user-authored title is copyable');
});

test('title keeps every visual declaration', () => {
    assert.match(titleStyle, /font-weight:\s*600\s*;/);
    assert.match(titleStyle, /color:\s*#e6e6f0\s*;/);
});

test('live markup still renders the escaped artifact title', () => {
    assert.match(js, /escapeHtmlText\(state\.artifact && state\.artifact\.title \? state\.artifact\.title : "Whiteboard"\)/);
    assert.match(js, /MODAL_ID \+ '-header'/, 'fallback header remains mounted');
});

test('close control stays chrome with no selection opt-in', () => {
    const btn = /<button id="' \+ MODAL_ID \+ '-close"[^>]*>/.exec(js);
    assert.ok(btn, 'close button markup is live');
    assert.doesNotMatch(btn[0], /user-select/, 'controls are untouched');
});

test('sibling whiteboard header never suppressed selection', () => {
    const rule = ruleBody(css, '.whiteboard-header');
    assert.equal(/\buser-select\s*:/.test(rule), false,
        'the normal header path keeps its text selectable');
});
