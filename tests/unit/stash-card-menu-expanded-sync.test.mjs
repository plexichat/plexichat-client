// A11Y regression: PlexiStash card "More actions" buttons are disclosure
// triggers with aria-expanded. Opening one card's menu hides any other open
// menu, but the previously opened trigger kept aria-expanded="true": the
// trigger click handler stops propagation, so the document-level outside-click
// reset never ran. Screen readers announced a menu as open when it was hidden.
// Scalar attribute assertions only (no DOM deep-diff).

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { createStashCardMenu } = await import('../../src/js/suite/launcher/home-view.js');

function setup() {
    document.body.innerHTML = '';
    const first = createStashCardMenu({ id: 'a', title: 'Alpha' }, 'plexistash');
    const second = createStashCardMenu({ id: 'b', title: 'Beta' }, 'plexistash');
    document.body.append(first, second);
    return {
        triggerA: first.querySelector('.plexistash-card-more'),
        triggerB: second.querySelector('.plexistash-card-more'),
        menuA: first.querySelector('.plexistash-card-menu'),
        menuB: second.querySelector('.plexistash-card-menu'),
    };
}

test('switching cards retracts the previously opened trigger aria-expanded', () => {
    const { triggerA, triggerB, menuA, menuB } = setup();

    assert.equal(triggerA.getAttribute('aria-expanded'), 'false');
    assert.equal(triggerB.getAttribute('aria-expanded'), 'false');

    triggerA.click();
    assert.equal(triggerA.getAttribute('aria-expanded'), 'true', 'first trigger announces open');
    assert.equal(menuA.hidden, false, 'first menu is visible');
    assert.equal(triggerB.getAttribute('aria-expanded'), 'false', 'second trigger still closed');

    triggerB.click();
    assert.equal(menuA.hidden, true, 'first menu was hidden by the second click');
    assert.equal(triggerA.getAttribute('aria-expanded'), 'false',
        'hidden menu trigger must not keep announcing expanded');
    assert.equal(menuB.hidden, false, 'second menu is visible');
    assert.equal(triggerB.getAttribute('aria-expanded'), 'true', 'second trigger announces open');
});

test('re-clicking an open trigger keeps every trigger collapsed', () => {
    const { triggerA, triggerB, menuA, menuB } = setup();

    triggerA.click();
    triggerA.click();
    assert.equal(menuA.hidden, true);
    assert.equal(triggerA.getAttribute('aria-expanded'), 'false', 'toggle closed resets its own state');

    triggerB.click();
    assert.equal(menuA.hidden, true);
    assert.equal(triggerA.getAttribute('aria-expanded'), 'false', 'sibling stays collapsed');
    assert.equal(triggerB.getAttribute('aria-expanded'), 'true');
});
