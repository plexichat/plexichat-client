import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;

const a11y = await import('../../src/js/plexiscribe/toolbar/a11y.js');
const tabs = await import('../../src/js/plexiscribe/toolbar/tabs.js');

function buildRibbon() {
    document.body.innerHTML = '';
    const ribbon = document.createElement('div');
    ribbon.className = 'plexiscribe-ribbon';
    const tabBar = document.createElement('div');
    tabBar.className = 'plexiscribe-ribbon-tabs';
    ['home', 'insert', 'layout', 'references', 'review'].forEach((name) => {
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
    tabs.buildHomeTab(panels, null);
    tabs.buildInsertTab(panels, null);
    tabs.buildLayoutTab(panels, null);
    tabs.buildReferencesTab(panels, null);
    tabs.buildReviewTab(panels, null);
    return ribbon;
}

test('every icon-only ribbon button gets an accessible name and tooltip', () => {
    const ribbon = buildRibbon();
    a11y.ensureAccessibleNames(ribbon);
    const controls = ribbon.querySelectorAll('button, select, input');
    assert.ok(controls.length > 40, 'ribbon has a substantial control set');
    controls.forEach((el) => {
        const label = el.getAttribute('aria-label');
        assert.ok(label && label.length > 1, `${el.getAttribute('data-action') || el.tagName} has aria-label`);
        if (el.tagName.toLowerCase() === 'button') {
            assert.equal(el.getAttribute('type'), 'button');
            el.querySelectorAll('i').forEach((icon) => {
                assert.equal(icon.getAttribute('aria-hidden'), 'true');
            });
        }
        if (el.classList.contains('ribbon-btn-icon')) {
            assert.ok(el.getAttribute('data-tooltip'), 'icon-only button has a CSS tooltip');
        }
    });
});

test('toggle actions expose aria-pressed; shortcut actions advertise keys', () => {
    const ribbon = buildRibbon();
    a11y.ensureAccessibleNames(ribbon);
    const ruler = ribbon.querySelector('[data-action="toggle-ruler"]');
    assert.equal(ruler.getAttribute('aria-pressed'), 'false');
    const undo = ribbon.querySelector('[data-action="undo"]');
    assert.equal(undo.getAttribute('aria-keyshortcuts'), 'Control+Z');
    const bold = ribbon.querySelector('[data-action="bold"]');
    assert.equal(bold.getAttribute('aria-pressed'), 'false');
    assert.match(bold.getAttribute('data-tooltip'), /Bold/);
});

test('setToggleActive and syncToggleState keep visual and ARIA state aligned', () => {
    const ribbon = buildRibbon();
    a11y.ensureAccessibleNames(ribbon);
    const track = ribbon.querySelector('[data-action="track-changes"]');
    a11y.setToggleActive(track, true);
    assert.equal(track.getAttribute('aria-pressed'), 'true');
    assert.ok(track.classList.contains('active'));
    a11y.setToggleActive(track, false);
    assert.equal(track.getAttribute('aria-pressed'), 'false');

    const print = ribbon.querySelector('[data-action="print-layout"]');
    const web = ribbon.querySelector('[data-action="web-layout"]');
    a11y.setToggleActive(web, true);
    a11y.setToggleActive(print, false);
    a11y.syncToggleState('web-layout', ribbon);
    assert.equal(web.getAttribute('aria-pressed'), 'true');
    assert.equal(print.getAttribute('aria-pressed'), 'false');
});

test('applying accessibility twice is idempotent and preserves custom labels', () => {
    const ribbon = buildRibbon();
    const undo = ribbon.querySelector('[data-action="undo"]');
    undo.setAttribute('aria-label', 'Undo the last edit');
    a11y.ensureAccessibleNames(ribbon);
    a11y.ensureAccessibleNames(ribbon);
    assert.equal(undo.getAttribute('aria-label'), 'Undo the last edit');
    assert.equal(ribbon.querySelectorAll('[data-tooltip]').length,
        ribbon.querySelectorAll('.ribbon-btn-icon').length);
});
