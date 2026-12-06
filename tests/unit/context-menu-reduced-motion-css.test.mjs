/**
 * Reduced-motion resting state for the decorative context-menu entrance.
 *
 * `.context-menu` (components/context-menu.css) runs a one-shot
 * `context-menu-in` slide/fade for a transient, non-essential popover. The
 * comparable dialog and palette entrances (`.pcx-dialog-panel` in modals.css
 * and `.pcx-palette-panel` in command-palette.css / palette-core.css) already
 * carry local prefers-reduced-motion guards, but this popover did not. A
 * scoped local guard cancels only that entrance; the keyframe `to` frame is
 * the authored resting style, so paint and geometry are unchanged.
 *
 * Scalar stylesheet text assertions only - no happy-dom DOM deep diffs.
 * CSS is read from the committed HEAD blob (the working tree may hold decoys).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(REPO_ROOT, '.git');
const REF = process.env.UI144_CSS_REF || 'HEAD';
const CSS_PATH = 'src/css/components/context-menu.css';
const ANIM_PATH = 'src/css/utilities/animations.css';
const SELECTOR = '.context-menu';

function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${REPO_ROOT}`,
        'cat-file', 'blob', `${REF}:${relPath}`,
    ], { cwd: REPO_ROOT, encoding: 'utf8', env });
}

const CSS = committedBlob(CSS_PATH);
const ANIMATIONS = committedBlob(ANIM_PATH);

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

function ruleBody(source, literal) {
    const at = source.indexOf(literal);
    assert.ok(at !== -1, `expected a rule starting with \`${literal}\``);
    return blockBody(source, at);
}

function keyframeBody(source, name) {
    const at = source.indexOf(`@keyframes ${name}`);
    assert.ok(at !== -1, `expected @keyframes ${name}`);
    return blockBody(source, at);
}

function reducedMotionBlocks(source) {
    const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
    const blocks = [];
    let match;
    while ((match = re.exec(source))) blocks.push(blockBody(source, match.index));
    return blocks;
}

const LAYOUT_OR_INK = /\b(?:width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|display|position|flex|opacity|transform|background|color|border)\s*:/i;

test('context-menu entrance is a one-shot decorative slide/fade', () => {
    const base = ruleBody(CSS, `${SELECTOR} {`);
    assert.match(base, /animation:\s*context-menu-in\b/);
    assert.doesNotMatch(base, /\binfinite\b/);
    const frames = keyframeBody(CSS, 'context-menu-in');
    assert.match(frames, /opacity:\s*0\b/);
    assert.match(frames, /opacity:\s*1\b/);
    assert.match(frames, /transform:\s*none\b/);
    assert.match(frames, /transform:\s*scale\(0\.96\)/);
});

test('the shared animations cancellation list does not cover the context menu', () => {
    const blocks = reducedMotionBlocks(ANIMATIONS);
    assert.ok(blocks.length > 0, 'animations.css must carry a reduced-motion block');
    for (const block of blocks) {
        assert.doesNotMatch(block, /\.context-menu\b/,
            'this must stay a local cancellation, not a shared-list entry');
    }
});

test('comparable popover entrances are guarded in the committed tree', () => {
    const palette = committedBlob('src/css/components/palette-core.css');
    const modals = committedBlob('src/css/components/modals.css');
    assert.match(palette, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.pcx-palette-panel[\s\S]*?animation:\s*none/);
    assert.match(modals, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.pcx-dialog-panel[\s\S]*?animation:\s*none/);
});

test('a local reduced-motion guard cancels only the context-menu entrance', () => {
    const blocks = reducedMotionBlocks(CSS);
    const guards = blocks.filter((block) => /\.context-menu\b/.test(block));
    assert.equal(guards.length, 1,
        'exactly one reduced-motion rule must target .context-menu');
    assert.match(guards[0], /\.context-menu\s*\{/);
    assert.match(guards[0], /animation:\s*none\s*;/);
});

test('the guard touches no layout or ink property', () => {
    for (const block of reducedMotionBlocks(CSS)) {
        if (!/\.context-menu\b/.test(block)) continue;
        assert.doesNotMatch(block, LAYOUT_OR_INK, 'the fix must only cancel the animation');
    }
});
