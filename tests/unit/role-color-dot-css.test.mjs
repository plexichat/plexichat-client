/**
 * UI-ZA21 scalar guard: the server-settings Roles list emits `.role-dot`
 * (the role colour chip, carrying its #RRGGBB via an inline `color`) and
 * `.role-count`, but neither class had a committed CSS rule -- the chip was a
 * zero-size empty span and the count was undifferentiated inline text.
 * Assert the fix's declarations directly from the stylesheet: scalar/string
 * assertions only, no DOM and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function load(name) {
    const url = fileURLToPath(new URL(`../../src/css/${name}`, import.meta.url));
    return fs.readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const members = load('features/members.css');
const rolesJs = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector in a stylesheet. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('roles list markup still emits the dot and count classes', () => {
    assert.match(rolesJs, /class="role-dot"/);
    assert.match(rolesJs, /class="role-count"/);
});

test('role colour chip has a round box painted by the inline role colour', () => {
    const block = blockFor(members, '.role-dot');
    assert.match(block, /width:\s*16px\b/);
    assert.match(block, /height:\s*16px\b/);
    // `50%` ends in a non-word character: a `\\b` anchor here can never match.
    assert.match(block, /border-radius:\s*50%/);
    assert.match(block, /background:\s*currentcolor\b/i);
    assert.match(block, /flex-shrink:\s*0\b/);
});

test('permission count reads as muted metadata', () => {
    const block = blockFor(members, '.role-count');
    assert.match(block, /font-size:\s*var\(--text-xs\)/);
    assert.match(block, /color:\s*var\(--text-muted\)/);
});
