// Regression: the ratchet feature-flag path trusted values it should have
// validated. Two independent gaps were exploitable:
//
//  1. `isChannelRatchetEnabled()` read `features.channel_ratchet_encryption`
//     (and `f.name` / `f.key` on array entries) as inherited properties, so a
//     prototype-pollution sink elsewhere in the app could grant a license
//     feature the server never returned.
//  2. The flag cache slots, reachable from `window.PlexiFeatures`, accepted any
//     value: a truthy string/object was returned as an "enabled" flag and an
//     `Infinity`/future timestamp pinned that stale value forever.
//
// Both were trust-boundary holes on a security feature gate. All values are
// now validated at the boundary, and invalid inputs are ignored/refetched.

import test from 'node:test';
import assert from 'node:assert/strict';

// ratchet.js bridges a few helpers onto `window` at call time.
globalThis.window = globalThis;

const {
  getRatchetFeatureCache,
  setRatchetFeatureCache,
  getRatchetFeatureCheckedAt,
  setRatchetFeatureCheckedAt,
} = await import('../../src/js/features/state.js');
const {
  isChannelRatchetEnabled,
  getChannelRatchetSnapshot,
} = await import('../../src/js/features/ratchet.js');

function resetCache() {
  setRatchetFeatureCache(null);
  setRatchetFeatureCheckedAt(0);
}

function withFeatures(features, fn) {
  globalThis.PlexiAPI = {
    async getMyFeatures() {
      return { features };
    },
  };
  return fn().finally(() => {
    delete globalThis.PlexiAPI;
    resetCache();
  });
}

test('an inherited channel_ratchet_encryption cannot grant the feature', async () => {
  Object.prototype.channel_ratchet_encryption = true;
  await withFeatures({ other_feature: true }, async () => {
    assert.equal(
      await isChannelRatchetEnabled(true),
      false,
      'a polluted Object.prototype must not grant a license feature',
    );
  });
  delete Object.prototype.channel_ratchet_encryption;
});

test('an inherited name/key on an array entry cannot grant the feature', async () => {
  Object.prototype.name = 'channel_ratchet_encryption';
  await withFeatures([{ enabled: true }], async () => {
    assert.equal(
      await isChannelRatchetEnabled(true),
      false,
      'only own name/key properties may identify the feature',
    );
  });
  delete Object.prototype.name;
});

test('a genuine feature grant still enables the feature', async () => {
  await withFeatures({ channel_ratchet_encryption: true }, async () => {
    assert.equal(await isChannelRatchetEnabled(true), true);
  });
  await withFeatures(['channel_ratchet_encryption'], async () => {
    assert.equal(await isChannelRatchetEnabled(true), true);
  });
});

test('the public cache-value setter rejects non-boolean values', () => {
  resetCache();
  try {
    setRatchetFeatureCache('poisoned');
    assert.equal(getRatchetFeatureCache(), null, 'truthy string cannot become a flag');
    setRatchetFeatureCache({ truthy: true });
    assert.equal(getRatchetFeatureCache(), null, 'object cannot become a flag');
    setRatchetFeatureCache(1);
    assert.equal(getRatchetFeatureCache(), null, 'number cannot become a flag');

    setRatchetFeatureCache(true);
    assert.equal(getRatchetFeatureCache(), true, 'real booleans still cache');
    setRatchetFeatureCache(false);
    assert.equal(getRatchetFeatureCache(), false);
  } finally {
    resetCache();
  }
});

test('the public timestamp setter rejects poisoned values', () => {
  setRatchetFeatureCheckedAt(0);
  try {
    setRatchetFeatureCheckedAt(Infinity);
    assert.equal(getRatchetFeatureCheckedAt(), 0, 'Infinity would pin a flag forever');
    setRatchetFeatureCheckedAt(-Infinity);
    assert.equal(getRatchetFeatureCheckedAt(), 0);
    setRatchetFeatureCheckedAt(NaN);
    assert.equal(getRatchetFeatureCheckedAt(), 0);
    setRatchetFeatureCheckedAt(-5);
    assert.equal(getRatchetFeatureCheckedAt(), 0);
    setRatchetFeatureCheckedAt(1234);
    assert.equal(getRatchetFeatureCheckedAt(), 1234, 'finite timestamps still cache');
  } finally {
    setRatchetFeatureCheckedAt(0);
  }
});

test('a poisoned timestamp cannot keep a stale flag alive', async () => {
  globalThis.PlexiAPI = {
    async getMyFeatures() {
      return { features: {} };
    },
  };
  try {
    setRatchetFeatureCache(true);
    setRatchetFeatureCheckedAt(Infinity);
    assert.equal(getRatchetFeatureCheckedAt(), 0, 'poisoned timestamp was ignored');
    assert.equal(
      await isChannelRatchetEnabled(),
      false,
      'a fresh check replaces the stale flag instead of trusting it',
    );
  } finally {
    delete globalThis.PlexiAPI;
    resetCache();
  }
});

test('getChannelRatchetSnapshot rejects truthy non-channel identifiers', async () => {
  const seen = [];
  globalThis.PlexiAPI = {
    async getChannelRatchet(id) {
      seen.push(id);
      return { interval: 7 };
    },
  };
  setRatchetFeatureCache(true);
  setRatchetFeatureCheckedAt(Date.now());
  try {
    for (const bad of [[], {}, true, NaN, Infinity, '   ']) {
      assert.equal(await getChannelRatchetSnapshot(bad), null);
    }
    assert.deepEqual(seen, [], 'no upstream call for invalid identifiers');

    // Positive control: a real channel id still goes through.
    assert.equal(await getChannelRatchetSnapshot('good-channel'), 7);
    assert.deepEqual(seen, ['good-channel']);
  } finally {
    delete globalThis.PlexiAPI;
    resetCache();
  }
});
