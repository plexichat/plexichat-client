import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;

const { buildHomeTab, buildLayoutTab, buildReviewTab } = await import(
    '../../src/js/plexiscribe/toolbar/tabs.js'
);
const { wireRibbonActions } = await import('../../src/js/plexiscribe/toolbar/actions.js');

function buildRibbon() {
    document.body.innerHTML = '';
    const ribbon = document.createElement('div');
    ribbon.className = 'plexiscribe-ribbon';
    const tabBar = document.createElement('div');
    tabBar.className = 'plexiscribe-ribbon-tabs';
    ['home', 'layout', 'review'].forEach((name) => {
        const tab = document.createElement('button');
        tab.className = 'plexiscribe-ribbon-tab' + (name === 'home' ? ' active' : '');
        tab.setAttribute('data-tab', name);
        tab.textContent = name;
        tabBar.appendChild(tab);
    });
    const panels = document.createElement('div');
    panels.className = 'plexiscribe-ribbon-panels';
    ribbon.append(tabBar, panels);
    document.body.appendChild(ribbon);
    buildHomeTab(panels, null);
    buildLayoutTab(panels, null);
    buildReviewTab(panels, null);
    return ribbon;
}

test('wiring applies ARIA roles, names and shortcuts to the live ribbon', () => {
    const ribbon = buildRibbon();
    wireRibbonActions();
    assert.equal(ribbon.querySelector('.plexiscribe-ribbon-tabs').getAttribute('role'), 'tablist');
    assert.equal(ribbon.querySelector('.plexiscribe-ribbon-tab').getAttribute('role'), 'tab');
    assert.equal(ribbon.querySelector('.plexiscribe-ribbon-tab').getAttribute('aria-selected'), 'true');
    assert.ok(ribbon.querySelector('.plexiscribe-ribbon-panel').getAttribute('role'));
    const undo = ribbon.querySelector('[data-action="undo"]');
    assert.equal(undo.getAttribute('aria-label'), 'Undo');
    assert.equal(undo.getAttribute('aria-keyshortcuts'), 'Control+Z');
    const ruler = ribbon.querySelector('[data-action="toggle-ruler"]');
    assert.ok(ruler.getAttribute('aria-pressed'));
});

test('toggling the ruler keeps its pressed state in sync', () => {
    const ribbon = buildRibbon();
    const ruler = document.createElement('div');
    ruler.id = 'plexiscribe-modal-ruler';
    document.body.appendChild(ruler);
    wireRibbonActions();
    const button = ribbon.querySelector('[data-action="toggle-ruler"]');
    assert.equal(button.getAttribute('aria-pressed'), 'false');
    button.click();
    assert.ok(ruler.classList.contains('hidden'));
    // The first click hides it; button state stays unpressed until shown again.
    button.click();
    assert.equal(button.getAttribute('aria-pressed'), 'true');
});
