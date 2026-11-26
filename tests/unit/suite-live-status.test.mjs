import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    announceSuiteStatus,
    clearSuiteStatus,
    ensureLiveRegion,
    SUITE_LIVE_REGION_ID,
} from '../../src/js/suite/shared/status.js';

test('ensureLiveRegion creates a single accessible polite region', () => {
    const window = new Window();
    const region = ensureLiveRegion({ doc: window.document });
    assert.ok(region);
    assert.equal(region.id, SUITE_LIVE_REGION_ID);
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.ok(ensureLiveRegion({ doc: window.document }) === region);
    assert.equal(window.document.querySelectorAll(`#${SUITE_LIVE_REGION_ID}`).length, 1);
});

test('announceSuiteStatus writes messages and switches politeness', () => {
    const window = new Window();
    assert.equal(announceSuiteStatus('Opened Scribe', { doc: window.document }), true);
    const region = window.document.getElementById(SUITE_LIVE_REGION_ID);
    assert.equal(region.textContent, 'Opened Scribe');
    assert.equal(region.getAttribute('aria-live'), 'polite');

    announceSuiteStatus('No results', { doc: window.document, politeness: 'assertive' });
    assert.equal(region.textContent, 'No results');
    assert.equal(region.getAttribute('aria-live'), 'assertive');
    assert.equal(region.getAttribute('role'), 'alert');
});

test('announceSuiteStatus targets an existing custom region and clear empties it', () => {
    const window = new Window();
    const custom = window.document.createElement('div');
    window.document.body.appendChild(custom);
    announceSuiteStatus('Ready', { doc: window.document, region: custom });
    assert.equal(custom.textContent, 'Ready');
    assert.equal(window.document.getElementById(SUITE_LIVE_REGION_ID), null);
    clearSuiteStatus({ doc: window.document, region: custom });
    assert.equal(custom.textContent, '');
});

test('a missing document fails closed', () => {
    assert.equal(announceSuiteStatus('x', { doc: null, region: null }), false);
    assert.equal(ensureLiveRegion({ doc: null }), null);
});
