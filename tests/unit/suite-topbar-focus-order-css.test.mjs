// Regression: the tablet rule in suite-shell.css used `order: 3` on
// `.suite-topbar-search` to drop the search onto its own wrapped row. The
// search input is the first keyboard stop in the committed topbar markup,
// ahead of the context-restore chip (shell.js makes it role=button/tabindex=0)
// and the rail toggle injected into `.suite-topbar-actions`. Reordering only
// the visual box made the tab sequence jump backwards from the lower search
// row to the controls above it. Visual order must track DOM order instead.
//
// Plain stubs only: string parsing, no happy-dom / no DOM-node deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../src/suite.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../src/css/layout/suite-shell.css', import.meta.url), 'utf8');

const topbarStart = html.indexOf('<header class="suite-topbar"');
assert.notEqual(topbarStart, -1, 'suite topbar markup must exist');
const topbar = html.slice(topbarStart, html.indexOf('</header>', topbarStart));

// Direct flex children of the topbar that can take keyboard focus.
const STOPS = [
    ['suite-topbar-search', 'class="suite-topbar-search"'],
    ['suite-context-restore', 'id="suite-context-restore"'],
    ['suite-topbar-actions', 'class="suite-topbar-actions"'],
];

function domSequence(markup) {
    return STOPS
        .map(([key, marker]) => ({ key, at: markup.indexOf(marker) }))
        .filter(({ at }) => at >= 0)
        .sort((a, b) => a.at - b.at)
        .map(({ key }) => key);
}

function cssOrder(styles, key) {
    const rule = new RegExp('\\.[^\\s,{]*' + key + '[^\\{]*\\{([^}]*)\\}', 'g');
    let order = 0;
    for (const match of styles.matchAll(rule)) {
        const declared = match[1].match(/(?:^|;)\s*order:\s*(-?\d+)/);
        if (declared) order = Number(declared[1]);
    }
    return order;
}

function visualSequence(styles, dom) {
    return dom
        .map((key, index) => ({ key, order: cssOrder(styles, key), index }))
        .sort((a, b) => a.order - b.order || a.index - b.index)
        .map(({ key }) => key);
}

test('suite topbar keyboard stops keep DOM order in the visual flow', () => {
    const dom = domSequence(topbar);
    assert.deepEqual(dom, [
        'suite-topbar-search',
        'suite-context-restore',
        'suite-topbar-actions',
    ]);
    assert.deepEqual(visualSequence(css, dom), dom);
});
