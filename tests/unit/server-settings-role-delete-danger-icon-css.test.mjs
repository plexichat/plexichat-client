// Accessibility/visual regression: the server-settings Roles list renders a
// destructive Delete trash button next to an ordinary Edit pencil. The markup
// carries `danger` on the trash (`icon-btn delete-role-btn danger`), but no
// `.icon-btn.danger` rule existed anywhere in the cascade, so both icons
// inherited the same --text-secondary ink and the destructive action looked
// like a normal one. buttons.css now mirrors the context-menu / settings-nav
// danger treatment: themed danger-hover ink at rest and an error tint on hover.
//
// Scalar CSS/markup assertions only -- no happy-dom DOM construction or diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const buttons = read('../../src/css/components/buttons.css');
const roles = read('../../src/js/modules/servers/parts/server-roles.js');

const plain = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const css = plain(source);
    const marker = `${selector} {`;
    const at = css.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', at + marker.length - 1);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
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

test('the danger icon modifier paints the themed danger-hover ink', () => {
    const block = blockFor(buttons, '.icon-btn.danger');
    assert.match(block, /color:\s*var\(--danger-hover\)\s*;/, '.icon-btn.danger must use --danger-hover ink');
});

test('danger icon hover keeps danger-hover ink instead of falling back to neutral', () => {
    const block = blockFor(buttons, '.icon-btn.danger:hover');
    assert.match(block, /color:\s*var\(--danger-hover\)\s*;/, 'hover must not reset to --text-primary');
    assert.match(
        block,
        /background:\s*color-mix\(in srgb,\s*var\(--error\)[^;]*\)\s*;/,
        'hover paints an error-tinted surface',
    );
});

test('the neutral icon button stays neutral, so the modifier is the only danger cue', () => {
    const base = blockFor(buttons, '.icon-btn');
    assert.match(base, /color:\s*var\(--text-secondary\)\s*;/, 'base icon ink is --text-secondary');
    assert.doesNotMatch(base, /var\(--error\)/, 'the base icon button carries no error ink');
    const hover = blockFor(buttons, '.icon-btn:hover');
    assert.match(hover, /color:\s*var\(--text-primary\)\s*;/, 'base hover ink is --text-primary');
});

test('the roles list pairs an ordinary Edit icon with a danger Delete icon', () => {
    assert.match(
        roles,
        /class="icon-btn edit-role-btn"[^>]*>\s*<i class="ph ph-pencil-simple"><\/i>/,
        'Edit stays an ordinary icon button',
    );
    assert.match(
        roles,
        /class="icon-btn delete-role-btn danger"[^>]*>\s*<i class="ph ph-trash"><\/i>/,
        'Delete carries the danger modifier',
    );
});
