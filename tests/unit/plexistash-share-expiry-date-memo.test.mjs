// PERF-ZA122: PlexiStash share-grant rows formatted each expiry with a fresh
// Date#toLocaleString() (one Intl.DateTimeFormat construction per grant on
// every share-panel render). Rows now share ui/format.js's bounded formatter
// cache. Scalar assertions only: count real formatter constructions -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  formatStashGrantExpiry,
  STASH_SHARE_EXPIRY_FORMAT_KIND,
  STASH_SHARE_EXPIRY_FORMAT_OPTIONS,
} from '../../src/js/suite/apps/plexistash/share-expiry-date.js';
import {
  DATE_FORMATTER_CACHE_CAP,
  clearDateFormatterCache,
  dateFormatterCache,
} from '../../src/js/ui/format.js';

const OriginalDateTimeFormat = Intl.DateTimeFormat;

/** Count `new Intl.DateTimeFormat` constructions made by a synchronous fn. */
function countFormatterConstructions(fn) {
  let constructions = 0;
  let counting = false;
  class CountingDateTimeFormat extends OriginalDateTimeFormat {
    constructor(...args) {
      super(...args);
      if (counting) constructions += 1;
    }
  }
  Object.defineProperty(Intl, 'DateTimeFormat', {
    value: CountingDateTimeFormat, configurable: true, writable: true,
  });
  try {
    counting = true;
    fn();
    counting = false;
  } finally {
    counting = false;
    Object.defineProperty(Intl, 'DateTimeFormat', {
      value: OriginalDateTimeFormat, configurable: true, writable: true,
    });
  }
  return constructions;
}

const TS = 1718452800000; // 2024-06-15T12:00:00Z

test.beforeEach(() => clearDateFormatterCache());

test('50 share-grant rows cost one Intl formatter, not 50', () => {
  const rawOriginal = Date.prototype.toLocaleString;
  let rawCalls = 0;
  Date.prototype.toLocaleString = function counted(...args) {
    rawCalls += 1;
    return rawOriginal.apply(this, args);
  };
  try {
    for (let i = 0; i < 50; i += 1) new Date(TS).toLocaleString();
  } finally {
    Date.prototype.toLocaleString = rawOriginal;
  }
  assert.equal(rawCalls, 50, 'baseline: every raw grant row builds a formatter');

  let out;
  const built = countFormatterConstructions(() => {
    for (let i = 0; i < 50; i += 1) out = formatStashGrantExpiry(TS);
  });
  assert.equal(built, 1, `50 grant rows reuse a single formatter (got ${built})`);
  assert.equal(out, new Date(TS).toLocaleString(), 'byte-identical to the old row-local call');
});

test('many distinct expiry stamps still share one bounded formatter', () => {
  const outputs = [];
  const rows = DATE_FORMATTER_CACHE_CAP + 40;
  const built = countFormatterConstructions(() => {
    for (let i = 0; i < rows; i += 1) outputs.push(formatStashGrantExpiry(TS + i * 86400000));
  });
  assert.equal(built, 1, 'formatter keyed by call site + options, not by expiry stamp');
  assert.ok(dateFormatterCache.size <= DATE_FORMATTER_CACHE_CAP, 'shared cache stays bounded');
  assert.equal(new Set(outputs).size, outputs.length, 'each distinct stamp emits a distinct label');
});

test('numeric string, epoch and invalid stamps keep the legacy rendering', () => {
  assert.equal(formatStashGrantExpiry(TS), new Date(TS).toLocaleString());
  assert.equal(formatStashGrantExpiry(String(TS)), new Date(TS).toLocaleString());
  assert.equal(formatStashGrantExpiry(0), new Date(0).toLocaleString());
  assert.equal(formatStashGrantExpiry('not-a-date'), 'Invalid Date');
});

test('share panel no longer constructs a formatter per grant row', () => {
  const src = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url), 'utf8');
  assert.equal(src.includes('new Date(Number(grant.expires_at)).toLocaleString()'), false,
    'no per-row toLocaleString() remains in workspace.js');
  assert.ok(src.includes('formatStashGrantExpiry(grant.expires_at)'),
    'the share grant rows call the shared formatter');
  assert.ok(src.includes("from './share-expiry-date.js'"),
    'workspace.js imports the shared formatter');
});

test('formatter options are the bare toLocaleString fill-in and stable', () => {
  assert.deepEqual({ ...STASH_SHARE_EXPIRY_FORMAT_OPTIONS }, {
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  assert.equal(Object.isFrozen(STASH_SHARE_EXPIRY_FORMAT_OPTIONS), true, 'options cannot drift');
  assert.equal(typeof STASH_SHARE_EXPIRY_FORMAT_KIND, 'string', 'stable cache call-site key');
});

test('clearing the cache forces exactly one fresh construction', () => {
  const first = formatStashGrantExpiry(TS);
  clearDateFormatterCache();
  assert.equal(dateFormatterCache.size, 0);
  let second;
  const built = countFormatterConstructions(() => { second = formatStashGrantExpiry(TS); });
  assert.equal(second, first, 'label stable across invalidation');
  assert.equal(built, 1, 'the shared formatter is rebuilt exactly once');
});
