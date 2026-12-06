// WCAG 1.3.1 / 4.1.2 regression: the Create/Edit Role form in
// modules/servers/parts/server-roles.js renders a visible hint in
// #role-name-hint (e.g. "Default role name cannot be changed" for default
// roles), but #role-name only referenced #role-error via aria-describedby.
// Assistive tech therefore never announced the visible hint when focus
// landed on the field. Scalar/source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url),
    'utf8',
);

/** The #role-name input rendered by createRoleModal(). */
function roleNameInput() {
    const m = SRC.match(/<input[^>]*\bid="role-name"[^>]*>/);
    return m ? m[0] : '';
}

test('the role-name field links its visible hint via aria-describedby', () => {
    const input = roleNameInput();
    assert.ok(input, 'expected the #role-name input in createRoleModal()');
    const describedBy = (input.match(/\baria-describedby="([^"]*)"/) || [])[1] || '';
    const ids = describedBy.split(/\s+/).filter(Boolean);
    assert.ok(ids.includes('role-name-hint'),
        '#role-name must reference the visible #role-name-hint via aria-describedby');
    assert.ok(ids.includes('role-error'),
        '#role-name must keep its existing #role-error association');
});

test('the referenced hint id exists exactly once (no dangling link)', () => {
    assert.equal((SRC.match(/\bid="role-name-hint"/g) || []).length, 1,
        'the referenced hint id must exist exactly once (no dangling link)');
});

test('the visible hint carries the default-role explanation', () => {
    assert.match(
        SRC,
        /nameHint\.textContent = role\.is_default \? 'Default role name cannot be changed'/,
        'the hint must render the default-role explanation',
    );
});
