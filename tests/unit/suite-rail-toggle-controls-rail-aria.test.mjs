// The suite topbar rail toggle (#suite-rail-toggle, created by
// shell.js wireResponsiveRail and synced by responsive-rail.js
// applyRailCollapse) collapsed the whole .suite-rail -- CSS hides the
// brand button, the nav and the footer under .suite-rail-collapsed --
// but painted aria-controls="suite-rail-nav". That id belongs to the
// inner <nav>, not the rail: the shipped <aside class="suite-rail">
// carried no id, so `rail?.id || 'suite-rail-nav'` always fell back to
// the nav alone, leaving the brand and footer the toggle also hides
// unnamed. Same multi-part shape as #mobile-menu-btn naming only one
// sidebar. Give the aside id="suite-rail" and have applyRailCollapse
// name (assigning if needed) that rail id instead of the inner nav.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRailCollapse } from '../../src/js/suite/shared/responsive-rail.js';

const html = readFileSync(new URL('../../src/suite.html', import.meta.url), 'utf8');

function makeToggle() {
    const attrs = Object.create(null);
    return {
        setAttribute(name, value) { attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
    };
}

function makeFrame(rail) {
    return {
        classList: {
            toggle() {},
            contains() { return false; },
        },
        querySelector(selector) {
            return selector === '.suite-rail' ? rail : null;
        },
    };
}

test('shipped suite rail carries the stable id the toggle names, distinct from its inner nav', () => {
    const aside = html.match(/<aside\b[^>]*\bclass="[^"]*\bsuite-rail\b[^>]*>/i);
    assert.ok(aside, 'suite-rail aside exists in shipped suite.html');
    assert.match(aside[0], /id="suite-rail"/, 'rail aside ships id="suite-rail"');
    assert.match(aside[0], /aria-label="PlexiSuite apps"/, 'rail keeps its accessible name');
    const nav = html.match(/<nav\b[^>]*\bid="suite-rail-nav"[^>]*>/i);
    assert.ok(nav, 'inner nav keeps its own id="suite-rail-nav"');
    assert.match(nav[0], /class="[^"]*\bsuite-rail-nav\b/, 'named inner nav is the rail nav, not the rail');
});

test('applyRailCollapse names the whole rail, assigning the stable id when missing', () => {
    const rail = { id: '' };
    const toggle = makeToggle();
    assert.equal(applyRailCollapse(makeFrame(rail), true, toggle), true);
    assert.equal(rail.id, 'suite-rail', 'id-less rail gains the stable id');
    assert.equal(toggle.getAttribute('aria-controls'), 'suite-rail',
        'disclosure names the whole rail it collapses, not only its inner nav');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'collapsed state is painted');
    assert.equal(toggle.getAttribute('aria-label'), 'Show app rail', 'existing label sync is preserved');

    const shippedRail = { id: 'suite-rail' };
    const toggle2 = makeToggle();
    applyRailCollapse(makeFrame(shippedRail), false, toggle2);
    assert.equal(toggle2.getAttribute('aria-controls'), 'suite-rail',
        'shipped rail id is named unchanged');
    assert.equal(toggle2.getAttribute('aria-expanded'), 'true', 'expanded state is painted');
});

test('applyRailCollapse preserves a pre-existing rail id', () => {
    const rail = { id: 'custom-rail' };
    const toggle = makeToggle();
    applyRailCollapse(makeFrame(rail), true, toggle);
    assert.equal(rail.id, 'custom-rail', 'existing rail id is not overwritten');
    assert.equal(toggle.getAttribute('aria-controls'), 'custom-rail',
        'disclosure names the rail element that exists');
});
