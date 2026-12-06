/**
 * WCAG 1.4.1 (Use of Color) regression for the active role-selection card
 * (`.role-selection-item.active` in src/css/features/members.css).
 *
 * The active row was marked only by a `--surface-selected` background wash
 * and a 1px accent border; losing hue erased the selection. The fix pins a
 * small Phosphor check glyph before the role name as a shape cue and leaves
 * every original colour token and the row geometry untouched.
 *
 * Scalar string/attribute assertions only — no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/members.css', import.meta.url),
    'utf8',
);

const selector = '.role-selection-item.active';

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

test('active role row keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--surface-selected\)\s*;/.test(active), true,
        'the selected wash must stay untouched');
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(active), true,
        'the accent border must stay untouched');
    assert.equal(/background:\s*var\(--bg-primary\)\s*;/.test(ruleFor(css, '.role-selection-item')), true,
        'base row fill must stay untouched');
});

test('selection is colour-only without the added cue', () => {
    const active = ruleFor(css, selector);
    assert.equal(/(box-shadow|outline|font-weight|transform)\s*:/.test(active), false,
        'the active rule itself carries no shape/typographic cue');
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(ruleFor(css, '.role-selection-item:hover') || ''), false,
        'hover does not paint the accent edge; the colour cue is the only one');
});

test('active role row exposes a Phosphor check glyph as a non-colour cue', () => {
    const cue = ruleFor(css, `${selector}::before`);
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('color: var(--accent-ink);'), true,
        'reuse the existing themed accent ink token');
    assert.equal(cue.includes('margin-right: 2px;'), true,
        'the glyph sits just before the role name');
});

test('inactive rows carry no glyph cue', () => {
    assert.equal(ruleFor(css, '.role-selection-item').includes('\\f33e'), false,
        'the base row rule must carry no glyph cue');
    assert.equal(ruleFor(css, '.role-selection-item:hover').includes('\\f33e'), false,
        'the hover rule must carry no glyph cue');
});
