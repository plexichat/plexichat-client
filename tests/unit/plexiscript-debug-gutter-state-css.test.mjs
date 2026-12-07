/**
 * PlexiScript debug workbench gutter state cues.
 *
 * debug-workbench.js renderGutter() emits `.has-breakpoint` and `.is-current`
 * on each `.plexiscript-debug-gutter-line`. Neither state had a CSS rule
 * anywhere in the committed tree, so a set breakpoint and the currently
 * paused line looked identical to any other gutter row. Assert the
 * token-backed state rules now exist in plexiscript.css.
 *
 * Reads the stylesheet and JS as text; scalar/string assertions only —
 * no DOM construction, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/debug-workbench.js', import.meta.url),
    'utf8',
);

const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-balanced declaration body for the first match of `selector`. */
function bodyFor(selector) {
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} rule not found in plexiscript.css`);
    const open = plain.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('debug workbench emits both previously unstyled gutter state classes', () => {
    assert.match(js, /' has-breakpoint'/);
    assert.match(js, /' is-current'/);
});

test('breakpoint gutter row gets a token-backed error-ink cue', () => {
    const body = bodyFor('.plexiscript-debug-gutter-line.has-breakpoint');
    assert.match(body, /color:\s*var\(--error\)\s*;/);
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}/);
});

test('paused-line gutter row gets a token-backed accent cue', () => {
    const body = bodyFor('.plexiscript-debug-gutter-line.is-current');
    assert.match(body, /background:\s*var\(--accent-soft,/);
    assert.match(body, /color:\s*var\(--accent\)\s*;/);
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}/);
});

test('state rules are cue-only and do not change gutter layout', () => {
    for (const sel of [
        '.plexiscript-debug-gutter-line.has-breakpoint',
        '.plexiscript-debug-gutter-line.is-current',
    ]) {
        const body = bodyFor(sel);
        assert.doesNotMatch(body, /width:|height:|padding:|margin:|position:/);
    }
});
