import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The sidebar storage card renders a quota usage bar from the quota endpoint.
// It is a progress indicator: it needs progressbar semantics and an
// aria-valuenow that tracks the same clamp used for the visual fill width.
// Scalar/boolean source assertions only — no DOM object deep-diff.
const source = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
    'utf8',
);

test('storage quota bar exposes progressbar role and min/max/now semantics', () => {
    assert.ok(
        /track\.setAttribute\('role', 'progressbar'\)/.test(source),
        'the quota track must expose the progressbar role',
    );
    assert.ok(
        /track\.setAttribute\('aria-valuemin', '0'\)/.test(source),
        'progressbar must declare aria-valuemin',
    );
    assert.ok(
        /track\.setAttribute\('aria-valuemax', '100'\)/.test(source),
        'progressbar must declare aria-valuemax',
    );
    assert.ok(
        /track\.setAttribute\('aria-valuenow', String\(percent\)\)/.test(source),
        'progressbar must declare aria-valuenow',
    );
    assert.ok(
        /track\.setAttribute\('aria-label', 'Storage used'\)/.test(source),
        'the progressbar must have an accessible name',
    );
    assert.ok(
        source.includes("track.setAttribute('aria-valuetext', `${percent}%`);"),
        'the raw percent needs a human-readable aria-valuetext',
    );
});

test('quota aria-valuenow tracks the visual width from the same percent value', () => {
    // One clamped percent drives both the fill width and aria-valuenow so the
    // exposed value can never go stale relative to the rendered bar.
    assert.ok(
        /const percent = Math\.min\(100, Number\(status\.percent_used\) \|\| 0\)/.test(source),
        'derive a single clamped percent from the quota response',
    );
    assert.ok(
        /fill\.style\.width = `\$\{percent\}%`/.test(source),
        'visual fill width must use the derived percent',
    );
    assert.ok(
        /track\.setAttribute\('aria-valuenow', String\(percent\)\)/.test(source),
        'aria-valuenow must be set from that same percent, in the same render',
    );
});
