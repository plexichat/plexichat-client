/**
 * UI-236: the two "Add a server" choice tiles are role=button, tabindex=0
 * <div>s with real click and Enter/Space handlers in listeners-composer.js.
 * `modals-deferred.css` gave `.template-card` no cursor declaration, and a
 * div gets no pointer from the reset's `button { cursor: pointer }` rule, so
 * the tiles read as static while the sibling `.template-option` controls in
 * the same stylesheet advertise `cursor: pointer`. Add the pointer cue without
 * changing any visual declaration. Stylesheets and sources are read from
 * committed HEAD blobs via `git cat-file`; scalar string assertions only --
 * no happy-dom, no DOM diff. UI236_HEAD may pin a commit for dry-runs.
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

const HEAD = (process.env.UI236_HEAD || git('rev-parse', 'HEAD')).trim();
const committed = (rel) => git('cat-file', 'blob', HEAD + ':' + rel);
const css = committed('src/css/components/modals-deferred.css');
const html = committed('src/app.html');
const composer = committed('src/js/app/listeners-composer.js');

/** Declaration body of one exact `selector { ... }` rule (comments stripped). */
function ruleFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, `missing exact CSS rule: ${selector}`);
    return match[2];
}

test('add-server choice tiles are genuine keyboard-operable buttons', () => {
    for (const id of ['create-server-option', 'join-server-option']) {
        const line = html.split('\n').find((l) => l.includes(`id="${id}"`));
        assert.ok(line, `${id} tile is rendered`);
        assert.match(line, /class="template-card"/, 'tile carries the styled class');
        assert.match(line, /role="button"/, 'tile exposes button semantics');
        assert.match(line, /tabindex="0"/, 'tile is a Tab stop');
    }
    const start = composer.indexOf('const activateServerOption = ');
    assert.ok(start !== -1, 'shared activation helper exists');
    const wiring = composer.slice(start, start + 1400);
    assert.match(wiring, /\["create-server-option", "create-server-modal"\]/, 'create pair wired');
    assert.match(wiring, /\["join-server-option", "join-server-modal"\]/, 'join pair wired');
    assert.match(wiring, /tile\.addEventListener\("click", \(\) => activateServerOption\(tile, modalId\)\)/,
        'pointer click activates the tile');
    assert.match(wiring, /tile\.addEventListener\("keydown"/, 'key handler wired');
    assert.match(wiring, /event\.key !== "Enter" && event\.key !== " "/, 'Enter and Space accepted');
});

test('choice tile advertises the same pointer cue as its interactive siblings', () => {
    const tile = ruleFor(css, '.template-card');
    assert.match(tile, /cursor:\s*pointer\s*;/, 'interactive tile shows the pointer cursor');
    assert.doesNotMatch(tile, /cursor:\s*default\s*;/, 'no default cursor override remains');
    assert.equal((tile.match(/\bcursor\s*:/g) || []).length, 1, 'exactly one cursor declaration');
    assert.match(ruleFor(css, '.template-option'), /cursor:\s*pointer\s*;/,
        'sibling interactive option controls in the same component keep their pointer cue');
});

test('the pointer cue is the only change to the tile appearance', () => {
    const tile = ruleFor(css, '.template-card');
    const withoutCursor = tile.replace(/\s*cursor:\s*pointer\s*;/, '').replace(/\s+/g, ' ').trim();
    assert.equal(withoutCursor,
        'position: relative; display: flex; flex-direction: column; align-items: center; ' +
        'gap: var(--space-xs); padding: var(--space-md); background: var(--bg-tertiary); ' +
        'border: 2px solid var(--border); border-radius: var(--radius); ' +
        'transition: var(--transition);',
        'every original paint/geometry declaration is preserved verbatim');
    assert.doesNotMatch(tile, /#[0-9a-fA-F]{3,8}\b|\brgba?\(/, 'no hard-coded colours introduced');
    assert.match(ruleFor(css, '.template-card:hover'), /border-color:\s*var\(--accent\)\s*;/,
        'hover cue untouched');
    assert.match(ruleFor(css, '.template-option input:checked + .template-card::after'),
        /content:\s*"\\f33e"\s*;/, 'selected-state non-colour cue untouched');
});
