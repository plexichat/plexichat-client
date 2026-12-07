/**
 * The live Quick Open palette (quick-open-palette.js, wired to Ctrl+P in
 * plexiscript.js) puts `.qo-name` and `.qo-recent-badge` spans inside each
 * result row. Neither class had any CSS rule in the committed tree: the
 * "recent" badge text ran straight into the filename and long names widened
 * the row. Assert the token-backed rules now exist. Scalar string assertions
 * only — no DOM construction or deep-diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/quick-open-palette.js', import.meta.url),
    'utf8',
);

/** Every brace-balanced declaration body for an exact selector prelude. */
function bodiesFor(selector) {
    const marker = `${selector} {`;
    const bodies = [];
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        const open = at + marker.length - 1;
        let depth = 0;
        let end = -1;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, `unbalanced block for ${selector}`);
        bodies.push(css.slice(open + 1, end));
        from = end + 1;
    }
    return bodies;
}

test('live quick-open palette still emits both unstyled-by-default row spans', () => {
    assert.match(js, /name\.className = 'qo-name';/);
    assert.match(js, /badge\.className = 'qo-recent-badge';/);
});

test('result row lays out as a flex line so the badge can sit right', () => {
    const rowBodies = bodiesFor('.plexiscript-quick-open-row');
    assert.ok(rowBodies.length >= 1, 'row rule exists');
    assert.ok(
        rowBodies.some((b) => /display:\s*flex\s*;/.test(b) && /gap:\s*8px\s*;/.test(b)),
        'a row rule establishes a gapped flex line',
    );
});

test('file name truncates instead of widening the row', () => {
    const bodies = bodiesFor('.qo-name');
    assert.equal(bodies.length, 1, 'exactly one .qo-name rule');
    const b = bodies[0];
    assert.match(b, /flex:\s*1\s*1\s*auto\s*;/);
    assert.match(b, /min-width:\s*0\s*;/);
    assert.match(b, /overflow:\s*hidden\s*;/);
    assert.match(b, /white-space:\s*nowrap\s*;/);
    assert.match(b, /text-overflow:\s*ellipsis\s*;/);
});

test('recent badge is a token-backed chip separated from the name', () => {
    const bodies = bodiesFor('.qo-recent-badge');
    assert.equal(bodies.length, 1, 'exactly one .qo-recent-badge rule');
    const b = bodies[0];
    assert.match(b, /margin-left:\s*auto\s*;/);
    assert.match(b, /border:\s*1px solid var\(--border\)/);
    assert.match(b, /background:\s*var\(--bg-tertiary\)/);
    assert.match(b, /color:\s*var\(--text-muted\)/);
    assert.match(b, /font-size:\s*var\(--text-2xs\)/);
    assert.match(b, /white-space:\s*nowrap\s*;/);
});
