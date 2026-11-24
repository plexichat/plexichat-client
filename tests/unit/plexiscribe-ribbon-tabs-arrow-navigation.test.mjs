import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;

const { wireRibbonActions } = await import('../../src/js/plexiscribe/toolbar/actions.js');

function buildRibbon() {
    document.body.innerHTML = '';
    const ribbon = document.createElement('div');
    ribbon.className = 'plexiscribe-ribbon';
    const tabBar = document.createElement('div');
    tabBar.className = 'plexiscribe-ribbon-tabs';
    ['home', 'insert', 'layout'].forEach((name) => {
        const tab = document.createElement('button');
        tab.className = 'plexiscribe-ribbon-tab' + (name === 'home' ? ' active' : '');
        tab.setAttribute('data-tab', name);
        tab.textContent = name;
        tabBar.appendChild(tab);
    });
    const panels = document.createElement('div');
    panels.className = 'plexiscribe-ribbon-panels';
    ['home', 'insert', 'layout'].forEach((name) => {
        const panel = document.createElement('div');
        panel.className = 'plexiscribe-ribbon-panel' + (name === 'home' ? ' active' : '');
        panel.setAttribute('data-panel', name);
        panels.appendChild(panel);
    });
    ribbon.append(tabBar, panels);
    document.body.appendChild(ribbon);
    return ribbon;
}

function key(node, value) {
    node.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: value, bubbles: true, cancelable: true,
    }));
}

function activeTab(ribbon) {
    return ribbon.querySelector('.plexiscribe-ribbon-tab.active')?.getAttribute('data-tab');
}

test('wireRibbonActions gives the active tab a single Tab stop (roving tabindex)', () => {
    const ribbon = buildRibbon();
    wireRibbonActions();
    const tabs = [...ribbon.querySelectorAll('.plexiscribe-ribbon-tab')];
    assert.equal(tabs[0].getAttribute('tabindex'), '0', 'active tab is the Tab stop');
    assert.equal(tabs[1].getAttribute('tabindex'), '-1', 'second tab is skipped by Tab');
    assert.equal(tabs[2].getAttribute('tabindex'), '-1', 'third tab is skipped by Tab');
});

test('ArrowRight/ArrowLeft move focus and activate adjacent ribbon tabs', () => {
    const ribbon = buildRibbon();
    wireRibbonActions();
    const tabs = [...ribbon.querySelectorAll('.plexiscribe-ribbon-tab')];
    tabs[0].focus();

    key(tabs[0], 'ArrowRight');
    assert.equal(activeTab(ribbon), 'insert', 'ArrowRight selects the next tab');
    assert.equal(document.activeElement, tabs[1], 'ArrowRight moves focus to the next tab');
    assert.equal(tabs[1].getAttribute('tabindex'), '0', 'new active tab becomes the Tab stop');
    assert.equal(tabs[0].getAttribute('tabindex'), '-1', 'previous tab leaves the Tab order');

    key(tabs[1], 'ArrowLeft');
    assert.equal(activeTab(ribbon), 'home', 'ArrowLeft selects the previous tab');
    assert.equal(document.activeElement, tabs[0], 'ArrowLeft moves focus back');
});

test('ribbon tab arrows wrap around and Home/End jump to the ends', () => {
    const ribbon = buildRibbon();
    wireRibbonActions();
    const tabs = [...ribbon.querySelectorAll('.plexiscribe-ribbon-tab')];

    key(tabs[0], 'ArrowLeft');
    assert.equal(activeTab(ribbon), 'layout', 'ArrowLeft wraps from first to last');
    assert.equal(document.activeElement, tabs[2], 'focus wraps to last tab');

    key(tabs[2], 'ArrowRight');
    assert.equal(activeTab(ribbon), 'home', 'ArrowRight wraps from last to first');

    key(tabs[0], 'End');
    assert.equal(activeTab(ribbon), 'layout', 'End selects the last tab');
    key(tabs[2], 'Home');
    assert.equal(activeTab(ribbon), 'home', 'Home selects the first tab');
});
