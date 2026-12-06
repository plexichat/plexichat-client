/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiScript editor toolbar
 * toggle buttons (`.plexiscript-tb-btn`, markup built in
 * src/js/plexiscript/toolbar.js).
 *
 * The Line Numbers / Word Wrap / Minimap / Split-editor toggles are icon-only
 * buttons. Their on/off state is mirrored to `aria-pressed` (assistive tech)
 * and to the `.active` class (sighted users). The base rule declares
 * `border: none`, and the `.active` rule changed only `background` and
 * `color`: the icon, label and geometry are byte-identical in either state,
 * so a greyscale / colour-blind sighted reader could not tell whether a
 * toggle was on.
 *
 * The fix adds an inset bottom bar (box-shadow) to the active state: a shape
 * cue that carries the state without hue. All original colour tokens and the
 * `aria-pressed` wiring are untouched. Scalar string/attribute assertions
 * only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const toolbarJs = readFileSync(
    new URL('../../src/js/plexiscript/toolbar.js', import.meta.url),
    'utf8',
);
const minimapJs = readFileSync(
    new URL('../../src/js/plexiscript/minimap.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in plexiscript.css`);
}

test('active toggle keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor('.plexiscript-tb-btn.active');
    assert.equal(active.includes('background: rgb(99, 102, 241, 0.2);'), true,
        'the indigo tint must stay untouched');
    assert.equal(active.includes('color: var(--accent);'), true,
        'the accent ink must stay untouched');
});

test('base toggle has no border or shape cue to fall back on', () => {
    const base = ruleFor('.plexiscript-tb-btn');
    assert.equal(base.includes('border: none;'), true,
        'the base button has no border whose colour could carry the state');
    assert.equal(/\b(box-shadow|outline)\s*:/.test(base), false,
        'the idle button carries no shape cue');
});

test('active toggle carries an inset bottom bar as a non-colour cue', () => {
    assert.match(
        ruleFor('.plexiscript-tb-btn.active'),
        /box-shadow:\s*inset 0 -2px 0 var\(--accent/,
        'the persistent on state must be marked by shape, not hue alone',
    );
});

test('the bar is exclusive to the persistent active state', () => {
    assert.equal(/box-shadow/.test(ruleFor('.plexiscript-tb-btn:hover')), false,
        'hover must not reuse the selection cue');
    assert.equal(/box-shadow/.test(ruleFor('.plexiscript-tb-btn:active')), false,
        'the transient press state must not reuse the selection cue');
});

test('JS still toggles .active and mirrors aria-pressed on the toolbar toggles', () => {
    assert.equal(toolbarJs.includes('this.classList.toggle("active", state.showLineNumbers);'), true);
    assert.equal(toolbarJs.includes('this.classList.toggle("active", state.wordWrap);'), true);
    assert.equal(toolbarJs.includes('minimapBtn.classList.toggle("active", state.showMinimap);'), true);
    assert.equal(minimapJs.includes('btn.classList.toggle("active", state.showMinimap);'), true);
    for (const label of ['Line Numbers', 'Word Wrap', 'Minimap']) {
        assert.equal(
            toolbarJs.includes(`aria-label="${label}" aria-pressed="false"`),
            true,
            `${label} still declares aria-pressed`,
        );
    }
});
