// Accessibility regression (WCAG 4.1.2 Name, Role, Value / 4.1.3 Status
// Messages): the friend sidebar's request-section headers painted a bare
// visual count ("Incoming Requests — 3") with no accessible name and no live
// region, so a screen-reader user was never told when a new friend request
// arrived or was handled. The count is now built by a pure formatter and the
// request headers are polite status regions whose name/text are rewritten
// from that same count on every rebuild. Scalar/attribute assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    friendSectionCountLabel,
    normalizeSectionCount,
} from '../../src/js/friends/section-count-label.js';

const SOURCE = readFileSync(
    new URL('../../src/js/friends/index.js', import.meta.url),
    'utf8',
);

test('section count label names a finite, non-negative count', () => {
    assert.equal(friendSectionCountLabel('Incoming Requests', 3), 'Incoming Requests — 3');
    assert.equal(friendSectionCountLabel('Outgoing Requests', 1), 'Outgoing Requests — 1');
    assert.equal(friendSectionCountLabel('Incoming Requests', '5'), 'Incoming Requests — 5');
    assert.equal(normalizeSectionCount(-4), 0);
    assert.equal(normalizeSectionCount('not-a-number'), 0);
    assert.equal(friendSectionCountLabel('Incoming Requests', undefined), 'Incoming Requests — 0');
});

test('friend sidebar derives header text and accessible name from the same label', () => {
    assert.ok(SOURCE.includes("import { friendSectionCountLabel } from './section-count-label.js';"));
    assert.ok(SOURCE.includes('const label = friendSectionCountLabel(title, items.length);'));
    assert.ok(SOURCE.includes('headerText.textContent = label;'));
    assert.ok(SOURCE.includes("headerText.setAttribute('aria-label', label);"));
});

test('request-section count headers are polite announced status regions', () => {
    assert.match(SOURCE, /headerText\.setAttribute\('role', 'status'\)/);
    assert.match(SOURCE, /headerText\.setAttribute\('aria-live', 'polite'\)/);
    assert.match(SOURCE, /headerText\.setAttribute\('aria-atomic', 'true'\)/);
});

test('only the request-count sections opt into the announcement', () => {
    assert.match(SOURCE, /appendSection\(\s*'Incoming Requests',\s*pendingIncoming,\s*createFriendRequestItem,\s*true\s*\)/);
    assert.match(SOURCE, /appendSection\(\s*'Outgoing Requests',\s*pendingOutgoing,\s*createOutgoingRequestItem,\s*true\s*\)/);
    assert.ok(SOURCE.includes('const appendSection = (title, items, createFn, announceCount = false) => {'));
});
