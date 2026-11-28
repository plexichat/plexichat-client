/**
 * UI-184: the settings help-tooltip trigger draws its keyboard ring with the
 * shared --focus-ring token instead of a hard-coded colour literal.
 *
 * The old rule was `outline: 2px solid var(--accent-ink, #60a5fa)`. In the
 * default theme both --accent-ink and --ring alias --accent; in the light theme
 * --ring is var(--accent-ink). The ring colour is therefore identical in every
 * theme, so swapping the outline for `box-shadow: var(--focus-ring)` preserves
 * appearance across themes. The shadow is layout neutral, and forced-colors
 * strips it while the global `:focus-visible { outline: 2px solid CanvasText
 * !important }` still supplies the system-colour ring.
 *
 * Stylesheets are read from committed HEAD blobs with `git cat-file` (the
 * committed tree is authoritative). Scalar/string assertions only - no
 * happy-dom, no DOM deep-diff. UI184_HEAD may pin a specific commit for
 * dry-runs; it defaults to HEAD.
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

const HEAD = (process.env.UI184_HEAD || git('rev-parse', 'HEAD')).trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);
const css = committed('src/css/features/settings.css');
const vars = committed('src/css/base/variables.css');
const reset = committed('src/css/base/reset.css');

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

test('settings tooltip keyboard focus uses the shared --focus-ring token', () => {
    const focus = ruleFor(css, '.setting-tooltip:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'the normal-theme global outline is suppressed at component specificity');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.equal(/outline:\s*2px\s+solid/.test(focus), false,
        'the hard-coded outline ring literal is gone');
    assert.equal(focus.includes('#60a5fa'), false,
        'no hard-coded fallback colour remains in the focus rule');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'the focus ring stays layout-neutral');
});

test('--ring matches the old ring colour in every theme', () => {
    assert.match(vars, /--ring:\s*var\(--accent\)\s*;/,
        'default theme aliases --ring to --accent');
    assert.match(vars, /--accent-ink:\s*var\(--accent\)\s*;/,
        'default theme aliases --accent-ink to --accent');
    const lightStart = vars.indexOf('[data-theme="light"]');
    assert.ok(lightStart !== -1, 'missing light theme block');
    const lightEnd = vars.indexOf('\n[data-theme=', lightStart + 2);
    const light = vars.slice(lightStart, lightEnd === -1 ? undefined : lightEnd);
    assert.match(light, /--accent-ink\s*:/, 'light theme still defines --accent-ink');
    assert.match(light, /--ring:\s*var\(--accent-ink\)\s*;/,
        'light theme points --ring at --accent-ink, so the token ring keeps its colour');
});

test('--focus-ring token and the forced-colors fallback are intact', () => {
    assert.match(vars,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)\s*;/,
        'the shared double ring still resolves its outer colour through --ring');
    assert.match(reset,
        /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important\s*;/,
        'the global forced-colors outline still wins once shadows are stripped');
});

test('the tooltip bubble behaviour is unchanged', () => {
    const after = ruleFor(css, '.setting-tooltip:focus-visible::after');
    assert.match(after, /content:\s*attr\(title\)/, 'title still shown on keyboard focus');
    assert.match(after, /pointer-events:\s*none\s*;/, 'bubble stays pointer-transparent');
});
