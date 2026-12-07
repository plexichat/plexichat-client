/**
 * Accessibility regression: the launcher's owner filter is an <input
 * type="search"> built in JS. It sat inside a wrapping <label>, but carried
 * none of the explicit programmatic name mechanisms (aria-label,
 * aria-labelledby, or a for/id association), so it was not exposed with a
 * dependable accessible name of its own.
 *
 * Assertions are scalar/attribute-only (getAttribute / .type / textContent
 * containment). No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const { renderFilterBar } = await import(
    '../../src/js/suite/launcher/filter-bar.js'
);

function render() {
    const window = new Window({ url: 'https://plexichat.example' });
    globalThis.document = window.document;
    return { window, bar: renderFilterBar({ onChange: () => {} }) };
}

test('owner search input exposes an explicit non-empty aria-label', () => {
    const { bar } = render();
    const owner = [...bar.querySelectorAll('input')]
        .find((input) => input.type === 'search');
    assert.equal(Boolean(owner), true, 'the owner search input is rendered');
    const name = owner.getAttribute('aria-label');
    assert.equal(typeof name, 'string', 'aria-label attribute is present');
    assert.equal(name.trim().length > 0, true, 'aria-label is non-empty');
    assert.equal(/owner/i.test(name), true,
        'the accessible name identifies the owner field');
});

test('owner search input keeps its type, placeholder and label semantics', () => {
    const { bar } = render();
    const owner = [...bar.querySelectorAll('input')]
        .find((input) => input.type === 'search');
    assert.equal(owner.type, 'search', 'input stays a search input');
    assert.equal(owner.getAttribute('placeholder'), 'Any owner',
        'the placeholder hint is unchanged');
    assert.equal(
        owner.parentElement.tagName.toLowerCase() === 'label', true,
        'the visible wrapping label association is retained'
    );
    assert.equal(owner.getAttribute('aria-labelledby'), null,
        'name is self-contained, not a dangling aria-labelledby');
});
