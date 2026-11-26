/**
 * WCAG 4.1.2 regression for the artifacts type filter.
 *
 * The filter is a `role="tablist"` segmented control, but its generated
 * buttons previously carried only `aria-selected`. A tablist's children must
 * be `role="tab"`, each tab must point at the panel it controls with
 * `aria-controls`, and that panel must be a labelled `tabpanel`. Assistive
 * technology otherwise announced a nameless group of plain buttons with an
 * invalid `aria-selected` attribute and an unlabelled results region.
 *
 * This is a different surface from the already-fixed PlexiScript file tabs,
 * PlexiSum sheet tabs, settings tabs and PlexiScribe ribbon tabs.
 *
 * Scalar/source attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const JS = readFileSync(
    new URL('../../src/js/artifacts.js', import.meta.url),
    'utf8',
);
const HTML = readFileSync(
    new URL('../../src/app.html', import.meta.url),
    'utf8',
);

/** Unique anchored slice of the type-filter render function. */
function renderBlock() {
    const start = JS.indexOf('function renderTypeFilter()');
    assert.notEqual(start, -1, 'renderTypeFilter() not found');
    const end = JS.indexOf('function wireControls()', start);
    assert.notEqual(end, -1, 'renderTypeFilter() end anchor not found');
    return JS.slice(start, end);
}

const block = renderBlock();

test('every type filter control is an id-bearing tab with aria-controls', () => {
    assert.equal(block.includes('all.id = "artifacts-tab-all";'), true,
        'the All tab must have a stable id for the tabpanel label');
    assert.equal(block.includes('all.setAttribute("role", "tab");'), true,
        'the All tab must declare role=tab');
    assert.equal(block.includes('all.setAttribute("aria-controls", "artifacts-list");'), true,
        'the All tab must declare aria-controls to the results panel');

    assert.equal(block.includes('btn.id = `artifacts-tab-${t}`;'), true,
        'each generated type tab must have a stable id');
    assert.equal(block.includes('btn.setAttribute("role", "tab");'), true,
        'each generated type tab must declare role=tab');
    assert.equal(block.includes('btn.setAttribute("aria-controls", "artifacts-list");'), true,
        'each generated type tab must declare aria-controls to the results panel');
});

test('selection stays single and relabels the controlled tabpanel', () => {
    assert.equal((block.match(/setAttribute\("aria-selected"/g) || []).length, 4,
        'one initial write per tab path plus one true/false write on click');
    assert.equal(block.includes('if (panel) panel.setAttribute("aria-labelledby", btn.id);'), true,
        'the selected tab must become the tabpanel label so it never goes stale');
    assert.equal(block.includes('btn.setAttribute("aria-selected", "true");'), true,
        'the clicked tab must be the one reported as selected');
});

test('the artifacts results region is a tabpanel labelled by the active tab', () => {
    assert.equal(
        HTML.includes(
            '<div class="artifacts-list" id="artifacts-list" role="tabpanel" aria-labelledby="artifacts-tab-all" aria-live="polite"></div>',
        ),
        true,
        '#artifacts-list must be role=tabpanel labelled by the initially selected tab',
    );
});
