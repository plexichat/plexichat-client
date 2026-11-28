/**
 * UI-195: keyboard focus ring for the media-transcript icon control.
 *
 * src/js/ui/media-transcript.js emits `<button type="button"
 * class="${MEDIA_TRANSCRIPT_BUTTON_CLASS}" aria-label="Show transcript">` for
 * video/audio attachments. Its base CSS rule removes the native boundary with
 * `border: 0`, and its component focus styling was only a colour/background
 * wash shared with `:hover` - no outline and no box-shadow ring - while sibling
 * button-like controls in the same stylesheet use `box-shadow: var(--focus-ring)`.
 * The fix adds a token-backed layered ring with box-shadow (layout-neutral)
 * plus `outline: none` at component specificity; the global forced-colors
 * `:focus-visible` rule (!important, CanvasText) still wins once box-shadows
 * are stripped.
 *
 * Stylesheets and scripts are read from committed HEAD blobs (cat-file) as
 * text only - scalar/string assertions, no happy-dom and no DOM deep-diff.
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

const HEAD = git('rev-parse', 'HEAD').trim();
const committed = (rel) => git('cat-file', 'blob', `${HEAD}:${rel}`);

const css = committed('src/css/features/messages.css');
const reset = committed('src/css/base/reset.css');
const vars = committed('src/css/base/variables.css');
const entry = committed('src/css/entry-main.css');
const transcriptJs = committed('src/js/ui/media-transcript.js');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('transcript control is a real, labelled, focusable button', () => {
    assert.match(transcriptJs, /MEDIA_TRANSCRIPT_BUTTON_CLASS\s*=\s*'attachment-transcript-btn'/);
    assert.equal(transcriptJs.includes('class="${MEDIA_TRANSCRIPT_BUTTON_CLASS}"'), true,
        'the emitted control carries the class');
    assert.equal(transcriptJs.includes('<button type="button"'), true, 'it is a native button');
    assert.equal(transcriptJs.includes('aria-label="Show transcript"'), true, 'it is labelled');
    const base = ruleFor(css, '.attachment-transcript-btn');
    assert.match(base, /border:\s*0\s*;/, 'base rule removes the native boundary');
    assert.match(base, /min-width:\s*24px\s*;/, '24px target kept');
    assert.match(base, /min-height:\s*24px\s*;/, '24px target kept');
});

test('keyboard focus gains a token-backed, layout-neutral ring', () => {
    const focus = ruleFor(css, '.attachment-transcript-btn:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.equal(/outline(?!-offset)\s*:(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('the --focus-ring token is the documented double box-shadow ring', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped');
});

test('messages.css loads after reset.css so the scoped rule can override', () => {
    assert.equal(entry.indexOf('./features/messages.css') > entry.indexOf('./base/reset.css'), true);
});
