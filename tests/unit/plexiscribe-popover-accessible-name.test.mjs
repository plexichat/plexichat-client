// A11Y regression: the PlexiScribe ribbon popover carries role="dialog" but
// showPopover() never gave it an accessible name, so assistive tech announced
// a bare "dialog". It is now named from its own visible heading via
// aria-labelledby, with an aria-label fallback to the trigger's accessible
// name for pickers (the symbol palette) that render no single heading.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showPopover, closePopover } = await import(
    '../../src/js/plexiscribe/toolbar/popovers.js'
);

function trigger(attrs = {}) {
    const btn = document.createElement('button');
    Object.entries(attrs).forEach(([key, value]) => btn.setAttribute(key, value));
    document.body.appendChild(btn);
    return btn;
}

afterEach(() => {
    closePopover();
    document.body.innerHTML = '';
});

test('a popover with a visible heading is named by that heading', () => {
    const content = document.createElement('div');
    const heading = document.createElement('div');
    heading.className = 'plexiscribe-popover-title';
    heading.textContent = 'Thesaurus: cat';
    content.appendChild(heading);

    showPopover(trigger(), content);

    const pop = document.querySelector('.plexiscribe-popover');
    assert.equal(pop.getAttribute('role'), 'dialog');
    const labelledby = pop.getAttribute('aria-labelledby');
    assert.ok(labelledby, 'the dialog points at its visible heading');
    assert.equal(document.getElementById(labelledby)?.textContent, 'Thesaurus: cat',
        'the labelled element is the visible heading');
});

test('a popover without a heading falls back to the trigger accessible name', () => {
    const content = document.createElement('div');
    content.appendChild(document.createElement('button'));

    showPopover(trigger({ 'aria-label': 'Special Character' }), content);

    const pop = document.querySelector('.plexiscribe-popover');
    assert.equal(pop.getAttribute('aria-labelledby'), null,
        'no heading means no dangling labelledby');
    assert.equal(pop.getAttribute('aria-label'), 'Special Character',
        'the trigger name names the picker dialog');
});

test('a popover is never left with an empty accessible name', () => {
    showPopover(trigger(), document.createElement('div'));

    const pop = document.querySelector('.plexiscribe-popover');
    const name = pop.getAttribute('aria-label') || pop.getAttribute('aria-labelledby');
    assert.ok(name && name.trim(), 'the dialog always exposes a non-empty name');
});
