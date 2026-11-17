/**
 * Regression tests: chart/sparkline SVG builders must not emit attacker-
 * controlled attribute values. Both helpers return an SVG string that the
 * PlexiSum panels assign with `innerHTML`, so a colour or size that breaks out
 * of a `fill="..."`/`width="..."` attribute is a stored-XSS sink.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { ChartEngine } from '../../src/js/suite/apps/plexisum/charts.js';
import { createSparkline } from '../../src/js/suite/apps/plexisum/sparklines.js';

const DATA = [
    ['Month', 'Sales'],
    ['Jan', 10],
    ['Feb', 20],
    ['Mar', 15],
];

const COLOR_PAYLOAD = 'red" onload="globalThis.__pwned=1';
const WIDTH_PAYLOAD = '1" onload="globalThis.__pwned=2';
const TITLE_PAYLOAD = '</svg><img src=x onerror="globalThis.__pwned=3">';

// An attribute breakout would leave a real `onload="..."` / `onerror="..."`
// attribute in the markup. The escaped form contains `onload=&quot;` instead,
// which is inert text and must NOT trip these checks.
function assertNoBreakout(svg) {
    assert.ok(svg.startsWith('<svg'), 'still renders an SVG');
    assert.doesNotMatch(svg, /onload="/i, 'no onload attribute');
    assert.doesNotMatch(svg, /onerror="/i, 'no onerror attribute');
    assert.doesNotMatch(svg, /<img\s/i, 'no injected element');
    assert.doesNotMatch(svg, /<script[\s>]/i, 'no injected script element');
}

for (const type of ['column', 'bar', 'line', 'area', 'pie', 'donut']) {
    test(`chart engine neutralises injected attributes (${type})`, () => {
        const svg = new ChartEngine().create(DATA, {
            type,
            color: COLOR_PAYLOAD,
            width: WIDTH_PAYLOAD,
            height: '200" onload="globalThis.__pwned=4',
            title: TITLE_PAYLOAD,
        });

        assertNoBreakout(svg);
        // The hostile title is present only in escaped form.
        assert.match(svg, /&lt;img/, 'title is escaped');
        // Hostile colour/dimensions fell back to safe defaults.
        assert.match(svg, /width="400"/);
        assert.match(svg, /height="250"/);
        assert.doesNotMatch(svg, /fill="red"/);
    });
}

test('chart engine still accepts legitimate colours and dimensions', () => {
    const svg = new ChartEngine().create(DATA, {
        type: 'line',
        color: '#4a90d9',
        title: 'Report',
        width: 360,
        height: 220,
    });
    assert.match(svg, /stroke="#4a90d9"/);
    assert.match(svg, /width="360"/);
    assert.match(svg, /height="220"/);
    assert.match(svg, /<text[^>]*>Report<\/text>/);
});

for (const type of ['line', 'column', 'winloss']) {
    test(`sparkline neutralises injected colour/size attributes (${type})`, () => {
        const svg = createSparkline([1, 2, 3, 4], {
            type,
            color: COLOR_PAYLOAD,
            width: WIDTH_PAYLOAD,
            height: '20" onload="globalThis.__pwned=5',
        });

        assertNoBreakout(svg);
        assert.match(svg, /width="60"/);
        assert.match(svg, /height="20"/);
    });
}

test('sparkline still accepts legitimate colours and dimensions', () => {
    const svg = createSparkline([1, 2, 3], {
        type: 'line',
        color: '#34d399',
        width: 60,
        height: 20,
    });
    assert.match(svg, /stroke="#34d399"/);
    assert.match(svg, /width="60"/);
    assert.match(svg, /height="20"/);
});
