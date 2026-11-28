/**
 * UI-193: rendered @mentions are plain non-interactive <span>s (no role,
 * tabindex or click handler) but the committed `.mention` CSS declared
 * `cursor: pointer`, advertising clickability that never does anything for
 * mouse or keyboard users. The pointer cue is removed while every visual
 * declaration is preserved. Stylesheets and JS are read from committed HEAD
 * blobs via `git cat-file`; scalar/string assertions only -- no happy-dom, no
 * DOM deep-diff. UI193_HEAD may pin a commit for dry-runs; it defaults to HEAD.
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

const HEAD = (process.env.UI193_HEAD || git('rev-parse', 'HEAD')).trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);
const css = committed('src/css/components/mentions.css');
const js = committed('src/js/mentions.js');

/** Declaration body of the first `selector { ... }` rule (comments stripped). */
function ruleFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = selector + ' {';
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block for ' + selector);
}

test('.mention no longer advertises a false pointer affordance', () => {
    const base = ruleFor(css, '.mention');
    assert.equal(/\bcursor:\s*pointer\s*;/.test(base), false,
        'a rendered @mention is not clickable: no pointer cursor');
    assert.equal(base.includes('cursor:'), false,
        'the non-interactive inline span carries no cursor override at all');
});

test('the mention highlight keeps every visual declaration (non-vacuity)', () => {
    const base = ruleFor(css, '.mention');
    assert.match(base, /display:\s*inline\s*;/, 'inline span layout untouched');
    assert.match(base, /padding:\s*0 4px\s*;/, 'padding untouched');
    assert.match(base, /border-radius:\s*4px\s*;/, 'pill radius untouched');
    assert.match(base, /background:\s*rgb\(var\(--accent-rgb\),\s*0\.3\)\s*;/, 'wash token untouched');
    assert.match(base, /color:\s*var\(--accent-ink\)\s*;/, 'ink token untouched');
    assert.match(base, /font-weight:\s*500\s*;/, 'weight untouched');
    assert.match(base, /transition:\s*var\(--transition\)\s*;/, 'transition untouched');
});

test('committed JS confirms mention pings are inert plain spans', () => {
    const from = js.indexOf('return content.replace(MENTION_RE');
    const to = js.indexOf('window.handleMentionInput');
    assert.ok(from !== -1 && to > from, 'mention render block not found');
    const render = js.slice(from, to);
    assert.match(render, /<span class="mention role-mention" data-role-id=/,
        'role ping renders as a plain span');
    assert.match(render, /<span class="mention \$\{token\.isMe \? 'mention-me' : ''\}" data-user-id=/,
        'user ping renders as a plain span');
    assert.equal(/\brole\s*=/.test(render), false, 'no interactive role on the span');
    assert.equal(/tabindex/i.test(render), false, 'not in the Tab order');
    assert.equal(/addEventListener/.test(render), false, 'no click handler wired');
});

test('genuine interactive mention siblings keep their pointer cue', () => {
    const item = ruleFor(css, '.mention-item');
    assert.match(item, /cursor:\s*pointer\s*;/,
        'the clickable autocomplete row still shows the pointer affordance');
    const from = js.indexOf("querySelectorAll('.mention-item')");
    assert.ok(from !== -1, 'mention-item click wiring not found');
    assert.match(js.slice(from, from + 400), /addEventListener\(['"]click['"]/,
        'the autocomplete row still has a real click handler');
});
