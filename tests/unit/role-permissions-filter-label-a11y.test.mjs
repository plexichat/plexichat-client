// Accessibility regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the "Filter
// permissions" text box in the Manage Roles modal had only a placeholder as
// its accessible name. A placeholder disappears as soon as the user types and
// is ignored by several screen readers, leaving the field effectively
// unlabelled. The input now declares an explicit aria-label. Scalar/source
// assertions only -- no happy-dom DOM deep-diff (see scripts/run-node-test.mjs
// for why that is unsafe here). These fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url),
    'utf8',
);

function permFilterTag() {
    const m = SRC.match(/<input\b[^>]*\bid="role-perm-filter"[^>]*>/i);
    assert.ok(m, 'expected #role-perm-filter in server-roles.js');
    return m[0];
}

test('permissions filter keeps its placeholder hint', () => {
    assert.match(permFilterTag(), /placeholder="Filter permissions"/,
        'the placeholder hint must remain');
});

test('permissions filter declares an explicit accessible name', () => {
    assert.match(permFilterTag(), /aria-label="Filter permissions"/,
        'input must be named, not placeholder-only');
});

test('no placeholder-only permissions filter remains', () => {
    assert.doesNotMatch(
        SRC,
        /<input type="text" id="role-perm-filter" placeholder="Filter permissions">/,
        'the bare input without aria-label must not remain',
    );
});
