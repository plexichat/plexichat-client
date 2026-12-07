// A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.3): the PlexiSum Find & replace
// form reported validation failures only in the polite results status region.
// The offending Find control was never flagged aria-invalid, never referenced
// the visible reason through aria-describedby, and kept focus on the button.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;

const { renderSearchReplacePanel, buildMatcher } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/search-replace.js?za144'
);

function mount(onFind) {
    document.body.innerHTML = '';
    const panel = renderSearchReplacePanel({ sheets: [], onFind, onReplace: () => 0 });
    document.body.appendChild(panel);
    return panel;
}

function click(el) {
    el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
}

function state(panel) {
    const find = panel.querySelector('.psch-find');
    const error = document.getElementById('psch-find-error');
    const ids = (find.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    return {
        invalid: find.getAttribute('aria-invalid') === 'true',
        linked: Boolean(error) && ids.includes(error.id),
        announced: error?.getAttribute('role') === 'alert',
        assertive: error?.getAttribute('aria-live') === 'assertive',
        text: error?.textContent || '',
        focused: document.activeElement === find,
    };
}

test('an empty query is flagged, linked, announced and focused', () => {
    const panel = mount((options) => ({ error: buildMatcher(options).error }));
    const find = panel.querySelector('.psch-find');
    find.value = '';
    click(panel.querySelector('.psch-find-btn'));

    const s = state(panel);
    assert.match(s.text, /enter text/i, 'the specific reason is visible');
    assert.equal(s.invalid, true, 'Find field must be flagged aria-invalid=true');
    assert.equal(s.linked, true, 'aria-describedby must link the inline error');
    assert.equal(s.announced, true, 'error must be role=alert');
    assert.equal(s.assertive, true, 'error must be assertive, not a polite status');
    assert.equal(s.focused, true, 'focus must move to the offending Find field');
});

test('an invalid regular expression gets the same linked error treatment', () => {
    const panel = mount((options) => ({ error: buildMatcher(options).error }));
    const find = panel.querySelector('.psch-find');
    find.value = '(';
    panel.querySelector('.psch-regex').checked = true;
    click(panel.querySelector('.psch-find-btn'));

    const s = state(panel);
    assert.match(s.text, /invalid regular expression/i, 'the reason is specific');
    assert.equal(s.invalid, true, 'Find field flagged invalid');
    assert.equal(s.linked, true, 'error linked via aria-describedby');
    assert.equal(s.announced, true, 'error announced as alert');
    assert.equal(s.focused, true, 'focus moved to Find field');
});

test('correcting the query clears the flag, the link and the message', () => {
    const panel = mount((options) => ({ error: buildMatcher(options).error }));
    const find = panel.querySelector('.psch-find');
    click(panel.querySelector('.psch-find-btn'));
    assert.equal(state(panel).invalid, true, 'precondition: error was flagged');

    find.value = 'beta';
    find.dispatchEvent(new win.Event('input', { bubbles: true }));

    const s = state(panel);
    assert.equal(s.text, '', 'inline message cleared');
    assert.equal(s.invalid, false, 'aria-invalid removed');
    assert.equal(s.linked, false, 'aria-describedby link removed');
});

test('a successful find clears a stale linked error', () => {
    let fail = true;
    const panel = mount(() => (fail ? { error: buildMatcher({ text: '' }).error } : { count: 0 }));
    const find = panel.querySelector('.psch-find');
    click(panel.querySelector('.psch-find-btn'));
    assert.equal(state(panel).invalid, true, 'precondition: error was flagged');

    fail = false;
    panel.setMatches([], {});
    const s = state(panel);
    assert.equal(s.text, '', 'stale message cleared on success');
    assert.equal(s.invalid, false, 'stale aria-invalid removed');
    assert.equal(s.linked, false, 'stale aria-describedby removed');
});
