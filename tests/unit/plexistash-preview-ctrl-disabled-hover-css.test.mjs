/**
 * UI-196: disabled PlexiStash preview controls must not keep the enabled
 * hover wash. src/js/suite/apps/plexistash/preview-controls.js disables the
 * prev/next buttons at the ends of the file list, and the committed
 * .plexistash-preview-ctrl:disabled rule supplies the muted cue
 * (opacity 0.4 + cursor: not-allowed). The committed hover rule was
 * unguarded, so hovering a disabled control still painted --bg-hover and
 * made an inert control look interactive. The rule is now scoped with
 * :not(:disabled): enabled hover is byte-identical, disabled cue intact.
 *
 * Stylesheets/scripts are read from committed HEAD blobs via git cat-file.
 * Scalar/string assertions only - no happy-dom, no DOM deep-diff.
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

const css = committed('src/css/suite/plexistash.css');
const previewControls = committed('src/js/suite/apps/plexistash/preview-controls.js');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing exact CSS rule: ${selector}`);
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

test('preview nav buttons really are disabled at list boundaries', () => {
    assert.match(previewControls, /prev\.disabled = count === 0 \|\| position <= 1;/,
        'previous control is disabled on an empty/first-page list');
    assert.match(previewControls, /next\.disabled = count === 0 \|\| position >= count;/,
        'next control is disabled on an empty/last-page list');
});

test('disabled preview control keeps its muted, non-interactive cue', () => {
    const disabled = ruleFor(css, '.plexistash-preview-ctrl:disabled');
    assert.match(disabled, /opacity:\s*0\.4\s*;/,
        'disabled control stays visually de-emphasised');
    assert.match(disabled, /cursor:\s*not-allowed\s*;/,
        'disabled control keeps the not-allowed cursor cue');
});

test('hover wash is gated away from disabled preview controls', () => {
    assert.equal(css.includes('.plexistash-preview-ctrl:hover {'), false,
        'an unguarded .plexistash-preview-ctrl:hover rule must not remain');
    const hover = ruleFor(css, '.plexistash-preview-ctrl:hover:not(:disabled)');
    assert.match(hover, /background:\s*var\(--bg-hover,\s*rgb\(127 127 127 \/ 15%\)\)\s*;/,
        'enabled hover keeps the exact themed wash it had before');
    assert.doesNotMatch(hover, /\b(?:cursor|opacity)\s*:/,
        'hover rule does not reintroduce interactive cues on disabled controls');
});
