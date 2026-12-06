/**
 * Live unread-badge refresh must keep the count's non-colour accessible name.
 * updateUnreadUI() builds badges outside the canonical getUnreadBadgeHtml()
 * factory, so a regression there drops the title/aria-label screen-reader users
 * rely on. Source-text scalar assertions only (no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    process.env.UNREAD_BADGE_SOURCE
        || new URL('../../src/js/modules/servers/parts/server-unread-create.js', import.meta.url),
    'utf8',
);

test('live unread badge uses the guarded count normalizer', () => {
    assert.equal(source.includes("import { normalizeUnreadCount } from '../../../unread-badge.js';"), true);
    assert.equal(source.includes('const version = normalizeUnreadCount(count);'), true);
});

test('live unread badge keeps title and aria-label in sync with the count', () => {
    assert.equal(source.includes("const label = `${version} unread message${version === 1 ? '' : 's'}`;"), true);
    assert.equal(source.includes('badge.title = label;'), true);
    assert.equal(source.includes("badge.setAttribute('aria-label', label);"), true);
});

test('live unread badge still caps the visible text at 99+', () => {
    assert.equal(source.includes("badge.textContent = version > 99 ? '99+' : version;"), true);
});
