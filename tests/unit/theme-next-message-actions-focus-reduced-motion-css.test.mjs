/**
 * Reduced-motion resting state for the Next-theme message-action toolbar.
 *
 * `body.theme-next .message-actions` rests at `opacity: 0` /
 * `transform: translateY(-2px)`; only the `:hover` rule declares visible paint.
 * The keyboard `:focus-within` reveal in features/messages.css has no visible
 * declaration of its own -- it relies entirely on the `actions-pop` entrance,
 * whose `to` frame is the only source of `opacity: 1` / `transform: none`.
 * Reduced motion neutralises that entrance, so a focused toolbar stayed
 * invisible. A scoped guard now restores the keyframes' final paint/geometry
 * values; no layout, display or ink property is touched.
 *
 * Stylesheets are read from committed HEAD blobs with `git cat-file`, so a
 * concurrently staged or stale working-tree copy cannot mask the audited
 * change. String/scalar assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GIT_ENV = { ...process.env };
delete GIT_ENV.GIT_DIR;
delete GIT_ENV.GIT_WORK_TREE;
delete GIT_ENV.GIT_INDEX_FILE;
const readHead = (p) => execFileSync('git', ['cat-file', '-p', `HEAD:${p}`], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: GIT_ENV,
});

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const NEXT = strip(readHead('src/css/themes/next.css'));
const MESSAGES = strip(readHead('src/css/features/messages.css'));
const RESET = strip(readHead('src/css/base/reset.css'));

/** Balanced `{ ... }` body of the block whose opening brace follows `at`. */
function balanced(source, at) {
    const open = source.indexOf('{', at);
    assert.ok(open !== -1, 'expected an opening brace');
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

function blockFrom(source, literal) {
    const at = source.indexOf(literal);
    assert.ok(at !== -1, `expected \`${literal}\``);
    return balanced(source, at);
}

function reducedBlocks(source) {
    const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
    const out = [];
    let match;
    while ((match = re.exec(source))) out.push(balanced(source, match.index));
    return out;
}

const RESTING = 'body.theme-next .message-actions {';
const HOVER = 'body.theme-next .message:hover .message-actions {';
const GUARD_SELECTOR = 'body.theme-next .message:focus-within .message-actions';

test('non-vacuity: Next theme hides the toolbar at rest, only :hover has visible paint', () => {
    const resting = blockFrom(NEXT, RESTING);
    assert.match(resting, /opacity:\s*0\s*;/);
    assert.match(resting, /transform:\s*translateY\(-2px\)\s*;/);
    const hover = blockFrom(NEXT, HOVER);
    assert.match(hover, /opacity:\s*1\s*;/);
    assert.match(hover, /transform:\s*translateY\(0\)\s*;/);
});

test('the focus reveal has no authored visible state outside the reduced-motion guard', () => {
    const guardBodies = reducedBlocks(NEXT).join('\n');
    const focusRules = NEXT.split(GUARD_SELECTOR).length - 1;
    assert.equal(focusRules, 1, 'the focus-within selector must appear only in the new guard');
    assert.match(guardBodies, new RegExp(GUARD_SELECTOR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('actions-pop is the sole visible state for the keyboard reveal', () => {
    const revealAt = MESSAGES.indexOf('.message:hover .message-actions,');
    assert.ok(revealAt !== -1, 'messages.css must carry the hover/focus reveal rule');
    const revealOpen = MESSAGES.indexOf('{', revealAt);
    const revealSelector = MESSAGES.slice(revealAt, revealOpen);
    const reveal = balanced(MESSAGES, revealAt);
    assert.match(revealSelector, /\.message:focus-within \.message-actions/);
    assert.match(reveal, /animation:\s*actions-pop\b/);
    assert.doesNotMatch(reveal, /opacity:\s*1\b/, 'no visible paint in the reveal rule itself');
    const frames = blockFrom(MESSAGES, '@keyframes actions-pop');
    assert.match(blockFrom(frames, 'from'), /opacity:\s*0\b/);
    const to = blockFrom(frames, 'to');
    assert.match(to, /opacity:\s*1\b/);
    assert.match(to, /transform:\s*none\b/);
});

test('reduced-motion guard restores only the final paint/geometry values', () => {
    const guards = reducedBlocks(NEXT).filter((b) => b.includes(GUARD_SELECTOR));
    assert.equal(guards.length, 1, 'exactly one reduced-motion rule for the focus reveal');
    assert.match(guards[0], /opacity:\s*1\s*;/);
    assert.match(guards[0], /transform:\s*none\s*;/);
    assert.doesNotMatch(guards[0],
        /\b(?:display|position|visibility|width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|flex)\s*:/i,
        'the fix must not alter layout or visibility');
    assert.doesNotMatch(guards[0], /\banimation\s*:/, 'the entrance needs no extra animation declaration');
});

test('the global reduced-motion clamp remains intact', () => {
    assert.match(RESET,
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?animation-duration:\s*0\.01ms\s*!important\s*;/);
});
