import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    ensureAccessibleName,
    findUnnamedInteractives,
    nameInteractiveElements,
    setCompositeWidget,
    setDisclosure,
} from '../../src/js/suite/shared/a11y.js';

function doc() {
    return new Window().document;
}

test('ensureAccessibleName keeps author names and only fills genuine gaps', () => {
    const d = doc();
    const named = d.createElement('button');
    named.setAttribute('aria-label', 'Open');
    named.title = 'Tooltip';
    assert.equal(ensureAccessibleName(named, 'Fallback'), false);
    assert.equal(named.getAttribute('aria-label'), 'Open');

    const titled = d.createElement('button');
    titled.title = 'Settings';
    assert.equal(ensureAccessibleName(titled, 'Fallback'), false);

    const blank = d.createElement('button');
    blank.innerHTML = '<i class="ph ph-gear"></i>';
    assert.equal(ensureAccessibleName(blank, 'Open settings'), true);
    assert.equal(blank.getAttribute('aria-label'), 'Open settings');
    assert.equal(ensureAccessibleName(blank, 'Other'), false, 'does not overwrite');
});

test('setDisclosure keeps aria-expanded and aria-controls in sync', () => {
    const d = doc();
    const trigger = d.createElement('button');
    const panel = d.createElement('div');
    panel.id = 'picker';
    assert.equal(setDisclosure(trigger, panel, true, { role: 'dialog' }), true);
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(trigger.getAttribute('aria-controls'), 'picker');
    assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog');
    setDisclosure(trigger, panel, false);
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(setDisclosure(trigger, d.createElement('div'), true), false, 'target needs an id');
});

test('setCompositeWidget assigns role and either label strategy', () => {
    const d = doc();
    const rail = d.createElement('nav');
    setCompositeWidget(rail, { role: 'toolbar', label: 'PlexiSuite apps' });
    assert.equal(rail.getAttribute('role'), 'toolbar');
    assert.equal(rail.getAttribute('aria-label'), 'PlexiSuite apps');

    setCompositeWidget(rail, { role: 'toolbar', label: 'ignored', labelledBy: 'rail-title' });
    assert.equal(rail.getAttribute('aria-labelledby'), 'rail-title');
    assert.equal(rail.getAttribute('aria-label'), 'PlexiSuite apps', 'labelledBy does not erase label');
});

test('findUnnamedInteractives skips decorated and hidden controls', () => {
    const d = doc();
    const root = d.createElement('div');
    root.innerHTML = `
        <button id="bare"></button>
        <button title="Titled"></button>
        <button aria-label="Named"></button>
        <button aria-hidden="true"></button>
        <button disabled></button>
        <a href="/settings">Settings</a>
        <input placeholder="Search" />
    `;
    d.body.appendChild(root);
    const unnamed = findUnnamedInteractives(root);
    assert.deepEqual(unnamed.map((el) => el.id || el.tagName), ['bare', 'INPUT'],
        'placeholder is a hint, not an accessible name');
});

test('nameInteractiveElements promotes placeholders but leaves titled buttons alone', () => {
    const d = doc();
    const root = d.createElement('div');
    root.innerHTML = '<button title="New item"></button><input placeholder="Find" /><button></button>';
    d.body.appendChild(root);
    assert.equal(nameInteractiveElements(root), 1);
    assert.equal(root.querySelector('input').getAttribute('aria-label'), 'Find');
    assert.equal(root.querySelector('button').getAttribute('aria-label'), null,
        'a title is already a valid accessible name');
    assert.equal(findUnnamedInteractives(root).length, 1, 'the truly blank button still needs a name');
});
