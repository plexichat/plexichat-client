// Regression: renderMobileServersGrid() resolved the document-wide --accent
// token with a forced synchronous getComputedStyle() once per server row.
// The helper now resolves it exactly once per grid render, regardless of the
// number of rows. Scalar/string assertions only -- no DOM instantiation/diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMobileServerGridMarkup } from '../../src/js/ui/mobile-server-markup.js';

const SERVERS = Array.from({ length: 120 }, (_, i) => ({ id: `srv-${i}`, name: `Server ${i}` }));

test('resolves the accent token exactly once for any number of rows', () => {
    let builds = 0;
    const markup = buildMobileServerGridMarkup(SERVERS, () => {
        builds += 1;
        return '#54a98c';
    });
    assert.equal(builds, 1, `expected one accent resolution for ${SERVERS.length} rows, got ${builds}`);
    assert.equal((markup.match(/class="mobile-server-item"/g) || []).length, SERVERS.length);
    assert.equal((markup.match(/background: #54a98c;/g) || []).length, SERVERS.length);
});

test('a fresh render re-resolves the token after an accent change (no stale cache)', () => {
    let token = '#111111';
    const resolve = () => token;
    buildMobileServerGridMarkup(SERVERS, resolve);
    token = '#222222';
    const second = buildMobileServerGridMarkup(SERVERS, resolve);
    assert.match(second, /background: #222222;/);
    assert.doesNotMatch(second, /background: #111111;/);
});

test('server names stay escaped in text and title attributes', () => {
    const markup = buildMobileServerGridMarkup(
        [{ id: 'x"y', name: '<img src=x onerror=1>' }],
        () => '#54a98c',
    );
    assert.doesNotMatch(markup, /<img/);
    assert.match(markup, /&lt;img src=x onerror=1&gt;/);
    assert.match(markup, /data-server-id="x&quot;y"/);
});
