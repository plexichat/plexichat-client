/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiSum formula autocomplete
 * listbox (`.plexisum-formula-suggest-item`, built in
 * src/js/suite/apps/plexisum/workspace/editing.js).
 *
 * The current/active suggestion is mirrored to `aria-selected="true"` for
 * assistive tech and, for sighted readers, to a background fill -- but that
 * exact fill is also applied on `:hover`. Each option keeps its own function
 * name in either state, so a greyscale or colour-blind reader could not tell
 * which option was highlighted. The fix adds an inset left bar keyed on the
 * aria-selected state only. All original colour tokens and the hover state are
 * untouched. Scalar string/attribute assertions only -- no DOM construction
 * or deep diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum-univer.css', import.meta.url), 'utf8',
);
const editingJs = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url), 'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const at = source.indexOf(marker);
    if (at === -1) throw new Error(`${selector} not found`);
    const open = source.indexOf('{', at);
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

test('aria-selected is the live highlight marker on formula suggestions', () => {
    assert.equal(
        editingJs.includes("option.setAttribute('aria-selected', index === 0 ? 'true' : 'false');"),
        true,
    );
    assert.equal(
        editingJs.includes("option.setAttribute('aria-selected', index === suggestState.active ? 'true' : 'false');"),
        true,
    );
});

test('base suggestion option has no shape or typographic cue', () => {
    const base = blockFor(css, '.plexisum-formula-suggest-item');
    assert.equal(/\b(box-shadow|outline|font-weight|text-decoration|border)\s*:/.test(base), false,
        'the idle option carries no shape/typographic cue');
});

test('selected and hover still share the original background-only fill', () => {
    const shared = `.plexisum-formula-suggest-item[aria-selected='true'],
.plexisum-formula-suggest-item:hover {
    background: color-mix(in srgb, var(--primary, #6c5ce7) 24%, transparent);
}`;
    assert.equal(css.includes(shared), true, 'original shared fill must be preserved');
    const body = blockFor(css, ".plexisum-formula-suggest-item[aria-selected='true'],\n.plexisum-formula-suggest-item:hover");
    assert.equal(/\b(box-shadow|outline|font-weight|border)\s*:/.test(body), false,
        'the shared rule must remain a pure colour cue');
});

test('active suggestion carries an inset left bar as a non-colour cue', () => {
    const active = blockFor(css, ".plexisum-formula-suggest-item[aria-selected='true']");
    // CSS keywords are case-insensitive; stylelint normalises currentColor to
    // currentcolor in the committed stylesheet. The shape assertion is intact.
    assert.equal(/box-shadow:\s*inset 3px 0 0 currentColor\s*;/i.test(active), true,
        'the persistent highlight must be marked by shape, not hue alone');
});

test('the non-colour cue is exclusive to the selected state', () => {
    assert.equal(
        /(^|[^,])\n\.plexisum-formula-suggest-item:hover\s*\{/.test(css), false,
        'there must be no standalone hover-only cue rule',
    );
    assert.equal(css.includes('.plexisum-formula-suggest-item::before'), false,
        'no bare pseudo-element cue on every option');
    assert.equal(blockFor(css, '.plexisum-formula-suggest-item').includes('box-shadow'), false,
        'the cue must not leak into the base option');
});
