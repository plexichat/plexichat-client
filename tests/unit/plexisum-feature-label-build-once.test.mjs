/**
 * PERF-ZA88: the saved-features list builds one label table per session, not
 * one per card. Scalar assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const {
    featureLabel,
    featureLabelStats,
    resetFeatureLabelStats,
    FEATURE_LABEL_MEMO_CAP,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-features.js');

test('label table is built exactly once across 240 repeated feature rows', () => {
    resetFeatureLabelStats();
    const expected = new Map([
        ['chart', 'Chart'],
        ['pivot', 'Pivot table'],
        ['sparkline', 'Sparklines'],
        ['named_range', 'Named range'],
        ['scenario', 'Scenario'],
    ]);
    const types = [...expected.keys()];
    for (let i = 0; i < 240; i += 1) {
        const type = types[i % types.length];
        assert.equal(featureLabel(type), expected.get(type));
    }
    assert.equal(featureLabelStats.builds, 1, 'labels object built once for 240 rows');
    assert.equal(featureLabelStats.misses, 0, 'known types never take the fallback path');
});

test('unknown feature type fallback is memoized once across 120 calls', () => {
    resetFeatureLabelStats();
    for (let i = 0; i < 120; i += 1) {
        assert.equal(featureLabel('custom_kind'), 'Custom Kind');
    }
    assert.equal(featureLabelStats.builds, 1);
    assert.equal(featureLabelStats.misses, 1);
    assert.equal(featureLabelStats.hits, 119);
});

test('fallback memo stays bounded under a stream of distinct types', () => {
    resetFeatureLabelStats();
    for (let i = 0; i < FEATURE_LABEL_MEMO_CAP + 50; i += 1) {
        featureLabel(`kind_${i}`);
    }
    assert.ok(featureLabelStats.misses >= FEATURE_LABEL_MEMO_CAP);
    assert.equal(featureLabel('chart'), 'Chart');
});

test('label text and fallback semantics are unchanged', () => {
    resetFeatureLabelStats();
    assert.equal(featureLabel('chart'), 'Chart');
    assert.equal(featureLabel('named_range'), 'Named range');
    assert.equal(featureLabel('mystery_type'), 'Mystery Type');
    assert.equal(featureLabel(undefined), 'Feature');
});
