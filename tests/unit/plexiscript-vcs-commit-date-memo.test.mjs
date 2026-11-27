// PERF-ZA99: PlexiScript commit-list rows formatted each timestamp with a
// fresh Date#toLocaleString() (one Intl.DateTimeFormat construction per row on
// every panel render). Rows now share ui/format.js's bounded formatter cache.
// Scalar assertions only: count real formatter constructions -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  formatVcsCommitTimestamp,
  VCS_COMMIT_TIME_FORMAT_KIND,
  VCS_COMMIT_TIME_FORMAT_OPTIONS,
} from '../../src/js/plexiscript/vcs-commit-date.js';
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

test('50 commit rows cost one Intl formatter, not 50', () => {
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
  assert.equal(rawCalls, 50, 'baseline: every raw commit row builds a formatter');

  let out;
  const built = countFormatterConstructions(() => {
    for (let i = 0; i < 50; i += 1) out = formatVcsCommitTimestamp(TS);
  });
  assert.equal(built, 1, `50 commit rows reuse a single formatter (got ${built})`);
  assert.equal(out, new Date(TS).toLocaleString(), 'byte-identical to the old row-local call');
});

test('many distinct commit stamps still share one bounded formatter', () => {
  const outputs = [];
  const rows = DATE_FORMATTER_CACHE_CAP + 40;
  const built = countFormatterConstructions(() => {
    for (let i = 0; i < rows; i += 1) outputs.push(formatVcsCommitTimestamp(TS + i * 86400000));
  });
  assert.equal(built, 1, 'formatter keyed by call site + options, not by commit stamp');
  assert.ok(dateFormatterCache.size <= DATE_FORMATTER_CACHE_CAP, 'shared cache stays bounded');
  assert.equal(new Set(outputs).size, outputs.length, 'each distinct stamp emits a distinct label');
});

test('numeric, epoch and invalid stamps keep the legacy rendering', () => {
  assert.equal(formatVcsCommitTimestamp(TS), new Date(TS).toLocaleString());
  assert.equal(formatVcsCommitTimestamp(0), new Date(0).toLocaleString());
  assert.equal(formatVcsCommitTimestamp('not-a-date'), new Date('not-a-date').toLocaleString());
});

test('commit list no longer constructs a formatter per row', () => {
  const src = readFileSync(
    new URL('../../src/js/plexiscript/vcs-panel.js', import.meta.url), 'utf8');
  assert.equal(src.includes('when.toLocaleString()'), false,
    'no per-row toLocaleString() remains in vcs-panel.js');
  assert.ok(src.includes('formatVcsCommitTimestamp('),
    'the commit list calls the shared formatter');
  assert.ok(src.includes('from "./vcs-commit-date.js"'),
    'vcs-panel imports the shared formatter');
});

test('formatter options are the bare toLocaleString fill-in and stable', () => {
  assert.deepEqual({ ...VCS_COMMIT_TIME_FORMAT_OPTIONS }, {
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  assert.equal(Object.isFrozen(VCS_COMMIT_TIME_FORMAT_OPTIONS), true, 'options cannot drift');
  assert.equal(typeof VCS_COMMIT_TIME_FORMAT_KIND, 'string', 'stable cache call-site key');
});

test('clearing the cache forces exactly one fresh construction', () => {
  const first = formatVcsCommitTimestamp(TS);
  clearDateFormatterCache();
  assert.equal(dateFormatterCache.size, 0);
  let second;
  const built = countFormatterConstructions(() => { second = formatVcsCommitTimestamp(TS); });
  assert.equal(second, first, 'label stable across invalidation');
  assert.equal(built, 1, 'the shared formatter is rebuilt exactly once');
});
