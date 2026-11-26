import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    aggregateStatuses,
    createAggregatedStatusRegion,
    normalizeStatus,
    statusRank,
} from '../../src/js/suite/shared/status-aggregate.js';

test('statusRank orders error above offline above saving above saved', () => {
    assert.ok(statusRank('error') > statusRank('offline'));
    assert.ok(statusRank('offline') > statusRank('syncing'));
    assert.ok(statusRank('syncing') > statusRank('saved'));
    assert.equal(statusRank('unknown'), 0);
    assert.equal(statusRank(null), 0);
});

test('normalizeStatus clamps unknown kinds and trims messages', () => {
    assert.deepEqual(normalizeStatus({ kind: 'SAVING', message: '  Saving  ' }), {
        kind: 'saving', message: 'Saving', rank: 2, at: 0,
    });
    assert.equal(normalizeStatus({ kind: 'nonsense' }).kind, 'idle');
});

test('aggregateStatuses picks the highest priority and counts ties', () => {
    const result = aggregateStatuses({
        scribe: { kind: 'saved', message: 'Scribe saved' },
        board: { kind: 'syncing', message: 'Board syncing' },
        stash: { kind: 'saving', message: 'Stash saving' },
    });
    assert.equal(result.kind, 'syncing');
    assert.match(result.message, /Board syncing/);

    const error = aggregateStatuses({
        one: { kind: 'error', message: 'Write failed' },
        two: { kind: 'offline', message: 'Offline' },
    });
    assert.equal(error.kind, 'error');
    assert.equal(error.message, 'Write failed');

    const empty = aggregateStatuses({});
    assert.equal(empty.kind, 'idle');
    assert.equal(empty.message, 'All apps up to date');
});

test('createAggregatedStatusRegion routes polite and assertive announcements', () => {
    const window = new Window();
    const region = createAggregatedStatusRegion({ doc: window.document });

    region.set('scribe', { kind: 'saving', message: 'Saving Scribe' });
    assert.equal(window.document.getElementById('suite-status-polite').textContent, 'Saving Scribe');
    assert.equal(window.document.getElementById('suite-status-assertive').textContent, '');

    region.set('stash', { kind: 'offline', message: 'Stash offline' });
    // An escalation owns the assertive region alone; leaving the message in
    // the polite region too made screen readers announce it twice.
    assert.equal(window.document.getElementById('suite-status-polite').textContent, '');
    assert.equal(window.document.getElementById('suite-status-assertive').textContent, 'Stash offline');

    region.clear('scribe');
    region.set('stash', { kind: 'saved', message: 'Stash saved' });
    assert.equal(region.snapshot().kind, 'saved');
    assert.equal(window.document.getElementById('suite-status-polite').textContent, 'Stash saved');
    assert.equal(window.document.getElementById('suite-status-assertive').textContent, '');

    region.clear('stash');
    assert.equal(region.snapshot().kind, 'idle');
    region.destroy();
});

test('connectivity events and suitestatus events feed the same aggregate', () => {
    const window = new Window();
    const chip = window.document.createElement('span');
    window.document.body.appendChild(chip);
    const region = createAggregatedStatusRegion({ doc: window.document, chip });

    window.dispatchEvent(new window.Event('offline'));
    assert.equal(region.snapshot().kind, 'offline');
    assert.match(chip.textContent, /offline/i);
    assert.equal(chip.classList.contains('hidden'), false);

    window.dispatchEvent(new window.Event('online'));
    assert.equal(region.snapshot().kind, 'online');

    window.dispatchEvent(new window.CustomEvent('suitestatus', {
        detail: { id: 'board', kind: 'error', message: 'Sync conflict' },
    }));
    assert.equal(region.snapshot().kind, 'error');
    assert.equal(window.document.getElementById('suite-status-assertive').textContent, 'Sync conflict');

    region.destroy();
    window.dispatchEvent(new window.CustomEvent('suitestatus', {
        detail: { id: 'later', kind: 'error', message: 'After destroy' },
    }));
    assert.equal(region.snapshot().kind, 'idle', 'listeners removed on destroy');
});

test('the visible chip is not a live region, so escalations speak only once', () => {
    const window = new Window();
    const chip = window.document.createElement('span');
    chip.setAttribute('role', 'status');
    chip.setAttribute('aria-live', 'polite');
    chip.setAttribute('aria-atomic', 'true');
    window.document.body.appendChild(chip);
    const region = createAggregatedStatusRegion({ doc: window.document, chip });

    // Scalar attribute checks only: no happy-dom node deep-diff.
    assert.equal(chip.getAttribute('role'), null);
    assert.equal(chip.getAttribute('aria-live'), null);
    assert.equal(chip.getAttribute('aria-atomic'), null);

    region.set('scribe', { kind: 'saving', message: 'Saving Scribe' });
    assert.equal(window.document.getElementById('suite-status-polite').textContent, 'Saving Scribe');
    assert.equal(window.document.getElementById('suite-status-assertive').textContent, '');
    assert.equal(chip.textContent, 'Saving Scribe');

    region.set('stash', { kind: 'offline', message: 'Stash offline' });
    assert.equal(window.document.getElementById('suite-status-polite').textContent, '');
    assert.equal(window.document.getElementById('suite-status-assertive').textContent, 'Stash offline');
    assert.equal(chip.getAttribute('aria-live'), null, 'no polite chip echo during escalation');

    region.destroy();
});
