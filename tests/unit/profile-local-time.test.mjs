// Local time in the profile modal, and the timezone picker options.
//
// The timezone rides on the visibility-projected profile GET. A limited or
// private profile carries no timezone key, so the modal must show an explicit
// fallback instead of guessing from the viewer's zone. The clock refreshes on
// the minute while the modal is open and stops once it closes. Scalar/string
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FALLBACK_TIMEZONE_OPTIONS,
  LOCAL_TIME_FALLBACK,
  MAX_PROFILE_TIMEZONE_LENGTH,
  formatLocalTime,
  isValidTimeZone,
  localTimeText,
  millisecondsUntilNextMinute,
  profileTimezone,
  startProfileLocalTimeRefresh,
  stopProfileLocalTimeRefresh,
  syncProfileLocalTime,
  timezoneOptions,
} from '../../src/js/profile-local-time.js';

// 2026-01-15T12:34:56Z: New York is EST (-5), Tokyo is JST (+9).
const INSTANT = new Date('2026-01-15T12:34:56Z');

test('profileTimezone unwraps envelope and flat payloads', () => {
  assert.equal(profileTimezone({ timezone: 'Europe/London' }), 'Europe/London');
  assert.equal(
    profileTimezone({ profile: { timezone: '  Asia/Tokyo  ' } }),
    'Asia/Tokyo',
  );
});

test('profileTimezone is empty for unset, withheld or malformed payloads', () => {
  assert.equal(profileTimezone(null), '');
  assert.equal(profileTimezone(undefined), '');
  assert.equal(profileTimezone({}), '');
  assert.equal(profileTimezone({ profile: { user_id: '1' } }), '');
  assert.equal(profileTimezone({ timezone: null }), '');
  assert.equal(profileTimezone({ timezone: '' }), '');
  assert.equal(profileTimezone({ timezone: 42 }), '');
  assert.equal(profileTimezone({ timezone: 'Not/AZone' }), '');
  assert.equal(profileTimezone({ error: { message: 'boom' } }), '');
  assert.equal(profileTimezone('Europe/London'), '');
});

test('profileTimezone is capped at the backend length limit', () => {
  const long = `Europe/${'x'.repeat(MAX_PROFILE_TIMEZONE_LENGTH)}`;
  assert.equal(profileTimezone({ timezone: long }), '');
});

test('isValidTimeZone accepts IANA names and rejects offsets and labels', () => {
  assert.equal(isValidTimeZone('UTC'), true);
  assert.equal(isValidTimeZone('Europe/London'), true);
  assert.equal(isValidTimeZone('America/Argentina/Buenos_Aires'), true);
  assert.equal(isValidTimeZone('+02:00'), false);
  assert.equal(isValidTimeZone('Not/AZone'), false);
  assert.equal(isValidTimeZone(''), false);
  assert.equal(isValidTimeZone(null), false);
});

test('formatLocalTime renders 24-hour HH:MM in the stored zone', () => {
  assert.equal(formatLocalTime('UTC', INSTANT), '12:34');
  assert.equal(formatLocalTime('America/New_York', INSTANT), '07:34');
  assert.equal(formatLocalTime('Asia/Tokyo', INSTANT), '21:34');
  assert.equal(formatLocalTime('Not/AZone', INSTANT), '');
  assert.equal(formatLocalTime('', INSTANT), '');
});

test('formatLocalTime pads midnight to 00:00 instead of 24:00', () => {
  assert.equal(formatLocalTime('UTC', new Date('2026-01-15T00:05:00Z')), '00:05');
});

test('localTimeText has a clear fallback when unset or invalid', () => {
  assert.equal(localTimeText('Europe/London', INSTANT), 'Local time: 12:34');
  assert.equal(localTimeText('', INSTANT), LOCAL_TIME_FALLBACK);
  assert.equal(localTimeText('Not/AZone', INSTANT), LOCAL_TIME_FALLBACK);
});

test('syncProfileLocalTime paints the line and reports a missing element', () => {
  const element = { textContent: '' };
  assert.equal(
    syncProfileLocalTime(element, { profile: { timezone: 'UTC' } }, INSTANT),
    true,
  );
  assert.equal(element.textContent, 'Local time: 12:34');
  assert.equal(syncProfileLocalTime(element, {}, INSTANT), true);
  assert.equal(element.textContent, LOCAL_TIME_FALLBACK);
  assert.equal(syncProfileLocalTime(null, {}, INSTANT), false);
});

test('timezoneOptions prefers the engine list and always offers UTC', () => {
  const intl = {
    supportedValuesOf: () => ['Europe/London', 'Asia/Tokyo'],
    DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'Europe/Berlin' }) }),
  };
  const options = timezoneOptions('', intl);
  assert.ok(options.includes('UTC'));
  assert.ok(options.includes('Europe/London'));
  assert.ok(options.includes('Asia/Tokyo'));
  assert.ok(options.includes('Europe/Berlin'));
  assert.deepEqual(options, [...options].sort());
});

test('timezoneOptions falls back to the bundled list without supportedValuesOf', () => {
  const intl = {
    DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'UTC' }) }),
  };
  const options = timezoneOptions('', intl);
  for (const zone of FALLBACK_TIMEZONE_OPTIONS) {
    assert.ok(options.includes(zone), zone);
  }
});

test('timezoneOptions keeps the stored zone selectable unless it is invalid', () => {
  const intl = {
    supportedValuesOf: () => ['UTC'],
    DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'UTC' }) }),
  };
  assert.ok(timezoneOptions('Etc/GMT+5', intl).includes('Etc/GMT+5'));
  assert.ok(!timezoneOptions('+02:00', intl).includes('+02:00'));
});

test('millisecondsUntilNextMinute aligns to the wall-clock boundary', () => {
  assert.equal(
    millisecondsUntilNextMinute(new Date('2026-01-15T12:34:30Z')),
    30_000,
  );
  assert.equal(
    millisecondsUntilNextMinute(new Date('2026-01-15T12:34:00Z')),
    60_000,
  );
});

test('the refresh repaints on the minute and stops once the modal closes', () => {
  const timers = [];
  const cleared = [];
  const modal = {
    hidden: false,
    classList: { contains: (name) => name === 'hidden' && modal.hidden },
  };
  const element = {
    textContent: '',
    closest: () => modal,
  };
  const started = startProfileLocalTimeRefresh(
    element,
    { profile: { timezone: 'UTC' } },
    {
      now: () => new Date('2026-01-15T12:34:30Z'),
      setTimeout: (fn, delay) => {
        timers.push({ fn, delay });
        return timers.length;
      },
      clearTimeout: (id) => cleared.push(id),
    },
  );

  assert.equal(started, true);
  assert.equal(element.textContent, 'Local time: 12:34');
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 30_000);

  // While the modal is open a tick repaints and re-arms.
  timers[0].fn();
  assert.equal(timers.length, 2);

  // Closed: the next tick stops instead of re-arming forever.
  modal.hidden = true;
  timers[1].fn();
  assert.equal(timers.length, 2);
  assert.equal(element._localTimeTimer, null);
  assert.deepEqual(cleared, [2]);
});

test('starting a new refresh stops the previous timer', () => {
  const cleared = [];
  const element = {
    _localTimeTimer: 7,
    _localTimeClearTimeout: (id) => cleared.push(id),
    textContent: '',
    closest: () => null,
  };
  startProfileLocalTimeRefresh(element, {}, {
    setTimeout: () => 8,
    clearTimeout: (id) => cleared.push(id),
    now: () => new Date('2026-01-15T12:34:30Z'),
  });
  assert.deepEqual(cleared, [7]);
  stopProfileLocalTimeRefresh(element);
  assert.deepEqual(cleared, [7, 8]);
});

test('both profile modal paths start the local-time refresh', () => {
  const members = readFileSync(
    new URL('../../src/js/members.js', import.meta.url),
    'utf8',
  );
  assert.match(members, /startProfileLocalTimeRefresh/);
  const friends = readFileSync(
    new URL('../../src/js/friends/profile/index.js', import.meta.url),
    'utf8',
  );
  assert.match(friends, /startProfileLocalTimeRefresh/);
});

test('the modal markup carries the local-time slot', () => {
  const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
  assert.match(html, /id="profile-local-time"/);
});

test('the edit-profile timezone field is a select fed by the zone list', () => {
  const src = readFileSync(
    new URL('../../src/js/features/profile.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /<select id="profile-timezone"/);
  assert.match(src, /timezoneOptions/);
});
