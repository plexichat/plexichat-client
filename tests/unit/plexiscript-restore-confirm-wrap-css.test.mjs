/**
 * Wrap guard for the PlexiScript commit-history restore confirmation.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the PlexiScribe history-actions cap (b4369f5a): the inline
 * restore confirmation appended to the commit-history panel
 * (`.plexiscript-restore-confirm`, src/js/plexiscript/vcs-panel.js)
 * carried the same shape. It is a flex row holding a `flex: 1` span
 * (no `min-width: 0`, so floored at its longest word, "replaced.")
 * plus Restore + Cancel nowrap `.btn-sm` buttons, inside the commit
 * panel capped at `calc(100vw - 40px)`. At a 320px viewport the
 * confirm's content box is ~206px (280px panel minus overlay and
 * confirm padding/borders and its 12px side margins) against a
 * ~210px floor measured with DejaVu Sans advances, the widest common
 * `system-ui` face (~197px in Liberation Sans), so Cancel painted
 * past the confirm's border instead of dropping to a second line.
 * `flex-wrap: wrap` is a no-op whenever that floor fits.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscript.css')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscript/vcs-panel.js');

/** Declaration body of an exact standalone selector (comments stripped). */
function ruleBody(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return source.slice(open + 1, close);
}

test('the restore confirmation still pairs its prompt span with Restore and Cancel', () => {
    assert.match(js, /confirm\.className = "plexiscript-restore-confirm"/);
    assert.ok(
        js.includes('label.textContent = "Restore this commit? Current files will be replaced."'),
        'the prompt span keeps its fixed copy',
    );
    assert.match(js, /yes\.className = "btn btn-primary btn-sm"/, 'Restore keeps the nowrap .btn-sm styling');
    assert.match(js, /no\.className = "btn btn-secondary btn-sm"/, 'Cancel keeps the nowrap .btn-sm styling');
    assert.ok(js.includes('yes.textContent = "Restore"'), 'the confirm row still emits Restore');
    assert.ok(js.includes('no.textContent = "Cancel"'), 'the confirm row still emits Cancel');
});

test('the commit panel is the narrow container the confirm must fit', () => {
    const panel = ruleBody(css, '.plexiscript-commit-panel');
    assert.match(panel, /width:\s*360px\s*;/);
    assert.match(panel, /max-width:\s*calc\(100vw - 40px\)\s*;/);
    assert.match(
        ruleBody(css, '.plexiscript-restore-confirm span'),
        /flex:\s*1\s*;/,
        'the prompt span can grow but, with no min-width: 0, is floored at its longest word',
    );
});

test('narrower panels wrap the confirm buttons inside the row', () => {
    const confirm = ruleBody(css, '.plexiscript-restore-confirm');
    assert.match(confirm, /display:\s*flex\s*;/);
    assert.match(confirm, /flex-wrap:\s*wrap\s*;/, 'the confirm row wraps its buttons under the cap');
    assert.match(confirm, /margin:\s*8px 12px 12px\s*;/, 'the confirm keeps its inset placement in the panel');
});
