// Tooltip A11Y regression: every custom tooltip must be associated with its
// trigger via aria-describedby, be dismissible with Escape without moving the
// pointer or focus, and must not rely on hover alone. Assertions are attribute
// /boolean checks only — no happy-dom DOM nodes are deep-diffed.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;

const { attachFormulaErrorTooltips } = await import(
    '../../src/js/suite/apps/plexisum/formula-engine/error-explain.js'
);
const { attachTooltip } = await import('../../src/js/ui/tooltip.js');

const cleanups = new Set();
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

afterEach(() => {
    cleanups.forEach((fn) => fn());
    cleanups.clear();
    resetDom();
});

function errorGrid() {
    const grid = document.createElement('div');
    const bad = document.createElement('div');
    bad.dataset.cell = '0';
    bad.setAttribute('aria-describedby', 'existing-description');
    grid.appendChild(bad);
    document.body.appendChild(grid);
    const cells = new Map([
        [0, { value_type: 'formula', formula: 'A1/B1', computed: { error: '#DIV/0!' } }],
    ]);
    const dispose = attachFormulaErrorTooltips(grid, { cells });
    cleanups.add(dispose);
    return { bad, dispose };
}

function hover(el) {
    el.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
}
function mouseOut(el) {
    el.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true }));
}
function escapeOn(el) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
}

test('formula error tooltip is linked to its cell via aria-describedby and unlinked on hide', () => {
    resetDom();
    const { bad } = errorGrid();

    hover(bad);
    const tip = document.querySelector('.plexisum-formula-error-tooltip');
    assert.ok(tip, 'tooltip rendered for an error cell');
    assert.equal(tip.getAttribute('role'), 'tooltip', 'tooltip has an explicit role');
    assert.ok(tip.id && tip.id.length > 0, 'tooltip has a unique id for association');

    const ids = bad.getAttribute('aria-describedby').split(/\s+/);
    assert.ok(ids.includes('existing-description'), 'pre-existing description preserved');
    assert.ok(ids.includes(tip.id), 'tooltip id added to aria-describedby');

    mouseOut(bad);
    const remaining = bad.getAttribute('aria-describedby').split(/\s+/);
    assert.equal(remaining.includes(tip.id), false, 'tooltip id removed on hide');
    assert.ok(remaining.includes('existing-description'), 'pre-existing description survives');
    assert.equal(document.querySelector('.plexisum-formula-error-tooltip'), null);
});

test('Escape from the document dismisses a hovered formula error tooltip', () => {
    resetDom();
    const { bad } = errorGrid();

    hover(bad);
    const tip = document.querySelector('.plexisum-formula-error-tooltip');
    assert.ok(tip);

    // The grid is a single tab stop, so focus is not on the cell when hovered;
    // Escape must still dismiss via the document-level listener.
    escapeOn(document);
    assert.equal(document.querySelector('.plexisum-formula-error-tooltip'), null,
        'tooltip dismissed by Escape');
    assert.equal(bad.getAttribute('aria-describedby'), 'existing-description',
        'link cleared without destroying the original description');
});

test('disposing formula error tooltips clears the aria-describedby link', () => {
    resetDom();
    const { bad, dispose } = errorGrid();

    hover(bad);
    const tip = document.querySelector('.plexisum-formula-error-tooltip');
    assert.ok(tip);
    dispose();
    assert.equal(document.querySelector('.plexisum-formula-error-tooltip'), null);
    assert.equal(bad.getAttribute('aria-describedby'), 'existing-description',
        'dispose removes the tooltip link');
});

test('a hover-only shared tooltip is dismissed by Escape from the document', async () => {
    resetDom();
    const button = document.createElement('button');
    document.body.appendChild(button);
    cleanups.add(attachTooltip(button, 'Info'));

    button.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
    await flush();
    const tip = document.querySelector('[role="tooltip"]');
    assert.equal(tip.hidden, false, 'shown on hover without focus');

    escapeOn(document);
    assert.equal(tip.hidden, true, 'document-level Escape dismisses the hover tooltip');
});

test('Escape on a focused trigger keeps its preventDefault behaviour', async () => {
    resetDom();
    const button = document.createElement('button');
    document.body.appendChild(button);
    cleanups.add(attachTooltip(button, 'Save'));

    button.dispatchEvent(new window.Event('focus'));
    await flush();
    const tip = document.querySelector('[role="tooltip"]');
    assert.equal(tip.hidden, false);

    const event = new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    });
    button.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true, 'focus Escape is still consumed');
    assert.equal(tip.hidden, true, 'focus Escape hides the tooltip');
});
