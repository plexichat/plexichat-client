/**
 * PlexiScript remote collaborator cursor name: long user-controlled names
 * must truncate instead of spilling across the editor.
 *
 * editor.js renders a remote peer's display name as the textContent of an
 * absolutely positioned `.plexiscript-remote-cursor-name` tag over the caret.
 * The base rule had `white-space: nowrap` with no width cap and no ellipsis, so
 * a long name painted out of the tag and over the surrounding code. The tag is
 * now capped and uses the standard single-line ellipsis pattern; its position,
 * offsets, padding, typography and colour are untouched.
 *
 * String/scalar assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/plexiscript/editor.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector (comments stripped). */
function ruleFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the cursor tag is fed the user-controlled remote display name', () => {
    assert.match(JS, /className\s*=\s*'plexiscript-remote-cursor-name'/,
        'editor.js must emit the .plexiscript-remote-cursor-name tag');
    assert.match(JS, /tag\.textContent\s*=\s*this\.name/,
        'the tag text is the collaborator name, not a fixed label');
});

test('the cursor name tag keeps its position but truncates long names', () => {
    const rule = ruleFor('.plexiscript-remote-cursor-name');
    assert.match(rule, /position:\s*absolute\b/,
        'the tag must stay anchored at the caret');
    assert.match(rule, /white-space:\s*nowrap\b/,
        'the name must stay on one line');
    assert.match(rule, /min-width:\s*0\b/,
        'the tag must be allowed to shrink');
    assert.match(rule, /max-width:\s*12rem\b/,
        'the tag must be capped so a long name cannot spill over the code');
    assert.match(rule, /overflow:\s*hidden\b/,
        'the overflowing name must be clipped');
    assert.match(rule, /text-overflow:\s*ellipsis\b/,
        'the clipped name must end in an ellipsis');
});
