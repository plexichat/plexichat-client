// A11Y regression (WCAG 4.1.2): the artifacts pane's type filter is a
// role="tablist" segmented control. Its buttons carried only the visual
// `.active` class, so screen-reader users could not tell which artifact type
// filter was active. The active tab must expose aria-selected="true" and the
// others "false", on initial render and as clicks move the active tab.
// Scalar/boolean assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.DOMParser = win.DOMParser;
globalThis.AppState = { currentUser: { id: 'u1' } };
win.AppState = globalThis.AppState;
win.hasPermission = () => false;
win.showToast = () => {};

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

const FILTER_HTML =
    '<div id="artifacts-type-filter" class="artifacts-type-filter" role="tablist"></div>';

function render() {
    document.body.innerHTML = FILTER_HTML;
    ArtifactsPane.init();
}
function tabs() {
    return [...document.querySelectorAll('#artifacts-type-filter .artifact-type-btn')];
}
function selected() {
    return tabs().filter((b) => b.getAttribute('aria-selected') === 'true');
}
function tabFor(type) {
    return tabs().find((b) => b.dataset.type === type);
}

test('artifact type tablist renders exactly one aria-selected tab', () => {
    render();
    const all = tabFor('all');
    assert.ok(all, 'All tab rendered');
    assert.equal(all.classList.contains('active'), true, 'All tab is visually active on render');
    assert.equal(
        all.getAttribute('aria-selected'),
        'true',
        'active tab exposes aria-selected=true on render',
    );
    assert.equal(selected().length, 1, 'exactly one tab is selected on render');
    for (const b of tabs()) {
        if (b === all) continue;
        assert.equal(
            b.getAttribute('aria-selected'),
            'false',
            `inactive ${b.dataset.type} tab has aria-selected=false`,
        );
    }
});

test('clicking a type tab moves aria-selected and keeps exactly one selected', () => {
    render();
    const all = tabFor('all');
    const voice = tabFor('voice_call');
    assert.ok(voice, 'Voice tab rendered');

    voice.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.equal(voice.classList.contains('active'), true, 'clicked tab is visually active');
    assert.equal(
        voice.getAttribute('aria-selected'),
        'true',
        'clicked tab exposes aria-selected=true',
    );
    assert.equal(
        all.getAttribute('aria-selected'),
        'false',
        'previously active tab is deselected after click',
    );
    assert.equal(selected().length, 1, 'exactly one tab stays selected after click');
});
