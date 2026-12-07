// Regression: the PlexiScribe ribbon's data-tooltip hints were inert — no CSS
// rule and no JS consumer rendered them, so icon-only controls had no visible
// tooltip on hover/focus and no role="tooltip"/aria-describedby association.
// Attribute/boolean assertions only; no DOM nodes are deep-diffed.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;
globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;

const a11y = await import('../../src/js/plexiscribe/toolbar/a11y.js');
const tabs = await import('../../src/js/plexiscribe/toolbar/tabs.js');

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function buildRibbon() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    const ribbon = document.createElement('div');
    ribbon.className = 'plexiscribe-ribbon';
    const panels = document.createElement('div');
    panels.className = 'plexiscribe-ribbon-panels';
    ribbon.appendChild(panels);
    document.body.appendChild(ribbon);
    tabs.buildHomeTab(panels, null);
    tabs.buildInsertTab(panels, null);
    return ribbon;
}

function describedTooltip(btn) {
    const ids = (btn.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.ok(ids.length > 0, 'trigger is associated via aria-describedby');
    const tip = document.getElementById(ids[0]);
    assert.ok(tip, 'the described-by tooltip exists in the document');
    return tip;
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

test('ribbon icon-only buttons link a role=tooltip bubble with no native title', async () => {
    const ribbon = buildRibbon();
    a11y.ensureAccessibleNames(ribbon);
    const btn = ribbon.querySelector('.ribbon-btn-icon[data-tooltip]');
    assert.ok(btn, 'icon-only ribbon button carries a data-tooltip hint');
    const tip = describedTooltip(btn);
    assert.equal(tip.getAttribute('role'), 'tooltip');
    assert.equal(tip.textContent, btn.getAttribute('data-tooltip'));
    assert.equal(tip.querySelectorAll('button, a, input, select, textarea').length, 0,
        'a pure tooltip contains no interactive controls');
    assert.equal(btn.hasAttribute('title'), false,
        'native title removed so the label is not announced twice');
    assert.ok(btn.getAttribute('aria-label'), 'trigger keeps its accessible name');
});

test('ribbon tooltip appears on focus and hover; Escape hides it without moving focus', async () => {
    const ribbon = buildRibbon();
    a11y.ensureAccessibleNames(ribbon);
    const btn = ribbon.querySelector('.ribbon-btn-icon[data-tooltip]');
    const tip = describedTooltip(btn);

    btn.focus();
    await flush();
    assert.equal(tip.hidden, false, 'tooltip appears on keyboard focus');
    assert.ok(document.activeElement === btn, 'focus stays on the trigger');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(tip.hidden, true, 'Escape dismisses the tooltip');
    assert.ok(document.activeElement === btn, 'Escape does not steal trigger focus');

    btn.dispatchEvent(new window.MouseEvent('mouseenter'));
    await flush();
    assert.equal(tip.hidden, false, 'tooltip appears on hover as well as focus');
});

test('re-running the a11y pass does not duplicate the tooltip association', async () => {
    const ribbon = buildRibbon();
    a11y.ensureAccessibleNames(ribbon);
    a11y.ensureAccessibleNames(ribbon);
    const btn = ribbon.querySelector('.ribbon-btn-icon[data-tooltip]');
    const ids = (btn.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.length, 1, 'exactly one tooltip id remains linked');
    assert.equal(document.querySelectorAll('[role="tooltip"]').length,
        ribbon.querySelectorAll('.ribbon-btn-icon[data-tooltip]').length,
        'one bubble per icon-only control, not one per pass');
});
