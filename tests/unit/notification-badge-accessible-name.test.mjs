// Regression: the notification unread-count badge was a visual-only chip.
// `#notification-badge` rendered the count ("99+" / "N") with no role and no
// accessible name, while the parent bell button's static aria-label
// "Notifications" never included the count. Assistive tech could not learn
// how many unread notifications existed. The badge now carries role=img plus
// an exact-count aria-label, kept in sync by updateBadge() on every path.
//
// Scalar/boolean source assertions only — no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function source(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

const appHtml = source('../../src/app.html');
const notificationsJs = source('../../src/js/notifications.js');

function badgeMarkup() {
  const at = appHtml.indexOf('id="notification-badge"');
  assert.notEqual(at, -1, 'notification badge markup missing');
  const end = appHtml.indexOf('</span', at);
  assert.notEqual(end, -1, 'notification badge closing tag missing');
  return appHtml.slice(at, end);
}

function updateBadgeBody() {
  const at = notificationsJs.indexOf('updateBadge() {');
  assert.notEqual(at, -1, 'updateBadge() missing');
  const end = notificationsJs.indexOf('\n    },', at);
  assert.notEqual(end, -1, 'updateBadge() end missing');
  return notificationsJs.slice(at, end);
}

test('notification badge exposes role=img and an accessible name in markup', () => {
  const markup = badgeMarkup();
  assert.match(markup, /role="img"/);
  assert.match(markup, /aria-label="0 unread notifications"/);
});

test('updateBadge names the exact count, not the capped visible text', () => {
  const body = updateBadgeBody();
  assert.ok(
    body.includes("badge.setAttribute('aria-label', `${unread} unread notification${unread === 1 ? '' : 's'}`);"),
    'badge accessible name uses the exact count with singular/plural',
  );
  assert.ok(
    body.includes("badge.textContent = unread > 99 ? '99+' : unread;"),
    'visible chip still caps at 99+',
  );
});

test('the badge accessible name is written on both shown and hidden paths', () => {
  const body = updateBadgeBody();
  const setAt = body.indexOf("badge.setAttribute('aria-label'");
  const branchAt = body.indexOf('if (unread > 0)');
  assert.ok(setAt > -1 && branchAt > setAt, 'aria-label is set before the count branch');
  assert.ok(body.includes("badge.classList.remove('hidden')"), 'shown path preserved');
  assert.ok(body.includes("badge.classList.add('hidden')"), 'hidden path preserved');
});
