/**
 * UI-205: reduced-motion resting state for the toggle knob's decorative slide.
 *
 * `.toggle-slider::after` (components/inputs.css) tweens `transform` via
 * `transition: transform var(--dur) var(--ease-spring)` when the switch flips.
 * The tween is decoration only: the checked state and its accessible state are
 * unchanged, so the knob simply rests at its authored on/off position when the
 * motion is cancelled. inputs.css already carries a local reduced-motion guard
 * for `.server-status-dot.checking`, and a comparable transform tween
 * (`.clickable-avatar` in avatars.css) is guarded too, but this pseudo-element
 * was in none of them. A scoped local guard cancels only the knob's tween;
 * no layout, ink, or geometry property is touched.
 *
 * Stylesheets are read from the committed HEAD blob (cat-file) as text only -
 * scalar/string assertions, no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(REPO_ROOT, '.git');
const CSS_PATH = 'src/css/components/inputs.css';
const ANIM_PATH = 'src/css/utilities/animations.css';
const AVATAR_PATH = 'src/css/components/avatars.css';
const SELECTOR = '.toggle-slider::after';

function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${REPO_ROOT}`,
        'cat-file', 'blob', `HEAD:${relPath}`,
    ], { cwd: REPO_ROOT, encoding: 'utf8', env });
}

const CSS = committedBlob(CSS_PATH);
const ANIMATIONS = committedBlob(ANIM_PATH);
const AVATARS = committedBlob(AVATAR_PATH);

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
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

function ruleBody(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    return blockBody(source, at);
}

function reducedMotionBlocks(source) {
    const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
    const blocks = [];
    let match;
    while ((match = re.exec(source))) blocks.push(blockBody(source, match.index));
    return blocks;
}

const LAYOUT_OR_INK = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex|opacity|transform|background|color|border|box-shadow)\s*:/i;

test('the knob slide is a decorative transform tween on the ::after pseudo-element', () => {
    const base = ruleBody(CSS, SELECTOR);
    assert.match(base, /transition:\s*transform\s+var\(--dur\)\s+var\(--ease-spring\)\s*;/);
    assert.doesNotMatch(base, /\banimation\s*:/);
    const checked = ruleBody(CSS, '.toggle input:checked + .toggle-slider::after');
    assert.match(checked, /transform:\s*translateX\(18px\)\s*;/);
});

test('the shared animations cancellation list does not cover this pseudo-element', () => {
    const blocks = reducedMotionBlocks(ANIMATIONS);
    assert.ok(blocks.length > 0, 'animations.css must carry a reduced-motion block');
    for (const block of blocks) {
        assert.equal(block.includes(SELECTOR), false,
            'this must stay a local cancellation, not a shared-list entry');
    }
});

test('comparable local decorations are already guarded', () => {
    assert.match(reducedMotionBlocks(AVATARS).join('\n'),
        /\.clickable-avatar\s*\{[^}]*transition:\s*none\s*;/);
    assert.match(reducedMotionBlocks(CSS).join('\n'),
        /\.server-status-dot\.checking\s*\{[^}]*animation:\s*none/);
});

test('a scoped local reduced-motion guard cancels only the ::after tween', () => {
    const guards = reducedMotionBlocks(CSS).filter((block) => block.includes(SELECTOR));
    assert.equal(guards.length, 1,
        'exactly one reduced-motion rule must target .toggle-slider::after');
    assert.match(guards[0], /\.toggle-slider::after\s*\{[^}]*transition:\s*none\s*;/);
});

test('the guard changes no layout, ink, or geometry property', () => {
    for (const block of reducedMotionBlocks(CSS)) {
        if (!block.includes(SELECTOR)) continue;
        assert.doesNotMatch(block, LAYOUT_OR_INK,
            'the guard must cancel motion without changing layout, ink, or geometry');
    }
});

test('normal-motion authored declarations are untouched', () => {
    const base = ruleBody(CSS, SELECTOR);
    assert.match(base, /content:\s*""\s*;/);
    assert.match(base, /width:\s*18px\s*;/);
    assert.match(base, /height:\s*18px\s*;/);
});
