/**
 * Focused regression tests for per-category lazy function loading.
 *
 * Before: index.js statically imported all 12 function categories and every
 * createFormulaEngine() registered ~500 names, including the large
 * statistical/engineering/financial graphs a simple sheet never uses.
 * After: createFormulaEngineAsync() imports only the requested categories via
 * dynamic import(), and loadCategories() adds more on demand.
 *
 * Run with: node --test tests/unit/formula-lazy-categories.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    createFormulaEngine,
    createFormulaEngineAsync,
} from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

const resolve = () => null;

test('the async factory registers only the core categories initially', async () => {
    const engine = await createFormulaEngineAsync();
    // Core: LOGICAL, AGGREGATE, MATH, TEXT, INFORMATION.
    assert.equal(engine.evaluate('IF(TRUE, 7, 8)', resolve), 7);
    assert.equal(engine.evaluate('SUM(1,2,3)', resolve), 6);
    assert.equal(engine.evaluate('ABS(-4)', resolve), 4);

    // TRIG / STATISTICAL / FINANCIAL are heavy and not loaded yet.
    const before = engine.functionRegistry.size;
    assert.equal(engine.evaluate('SIN(0)', resolve), '#NAME?');
    assert.equal(engine.evaluate('STDEV(1,2,3)', resolve), '#NAME?');
    assert.equal(engine.functionRegistry.size, before);
});

test('loadCategories fetches a category on demand and is idempotent', async () => {
    const engine = await createFormulaEngineAsync();
    assert.equal(engine.evaluate('SIN(0)', resolve), '#NAME?');

    const loaded = await engine.loadCategories(['TRIG']);
    assert.deepEqual(loaded, ['TRIG']);
    assert.equal(engine.evaluate('SIN(0)', resolve), 0);

    const size = engine.functionRegistry.size;
    const again = await engine.loadCategories(['TRIG']);
    assert.deepEqual(again, [], 'an already-loaded category must be skipped');
    assert.equal(engine.functionRegistry.size, size);
});

test('an explicit category list selects exactly what is loaded', async () => {
    const engine = await createFormulaEngineAsync({}, ['DATE']);
    assert.ok(engine.evaluate('DATE(2024,1,1)', resolve) > 40000);
    assert.equal(engine.evaluate('IF(TRUE,1,2)', resolve), '#NAME?');
});

test('the synchronous factory still registers every category', () => {
    const engine = createFormulaEngine();
    assert.equal(engine.evaluate('SIN(0)', resolve), 0);
    assert.equal(engine.evaluate('STDEV(1,2,3)', resolve), 1);
    assert.equal(engine.evaluate('IF(TRUE, 7, 8)', resolve), 7);
});
