/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiScript editor file tabs.
 *
 * src/js/plexiscript/project-files.js builds each tab as
 *   "plexiscript-file-tab" + (file.id === state.activeFileId ? " active" : "")
 * so `.plexiscript-file-tab.active` is the live marker for the open file. The
 * committed rule changed only `background` (#0f172a) and `color`; the base
 * `.plexiscript-file-tab` keeps the same neutral 1px border on every tab, so a
 * greyscale / colour-blind reader could not tell which file was active.
 *
 * The fix inks a 2px top edge on the active tab -- a shape cue that survives
 * without colour perception -- and leaves every original colour token intact.
 * This test reads the stylesheet as text only (scalar/boolean, no DOM diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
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

test('active file tab keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor('.plexiscript-file-tab.active');
    assert.equal(active.includes('background: #0f172a;'), true,
        'the active fill must stay untouched');
    assert.equal(active.includes('color: var(--border);'), true,
        'the active text colour must stay untouched');
});

test('base tab and active tab share the same neutral border (colour alone)', () => {
    const base = ruleFor('.plexiscript-file-tab');
    const active = ruleFor('.plexiscript-file-tab.active');
    assert.equal(base.includes('border: 1px solid var(--bg-tertiary);'), true,
        'the base border is identical for every tab');
    assert.equal(/\bborder(-color)?\s*:/.test(active), false,
        'the active rule must not change the border: no shape cue yet');
    assert.equal(base.includes('box-shadow'), false,
        'the base tab must carry no inset edge');
});

test('active file tab exposes a 2px top edge as a non-colour cue', () => {
    const active = ruleFor('.plexiscript-file-tab.active');
    assert.equal(active.includes('box-shadow: inset 0 2px 0 var(--accent);'), true,
        'an inset top edge must mark the active tab without relying on hue');
});

test('the non-colour cue is exclusive to the active state', () => {
    const base = ruleFor('.plexiscript-file-tab');
    assert.equal(base.includes('inset 0 2px 0'), false,
        'an inactive tab must not carry the top-edge cue');
    assert.equal(
        ruleFor('.plexiscript-file-tab.drop-target').includes('inset 3px 0 0 var(--accent)'),
        true,
        'the existing drag drop-indicator rule must stay intact',
    );
});
