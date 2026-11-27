// Scalar regression for the extractRefs() regex hoist in the PlexiSum client
// formula bridge. extractRefs runs once per formula cell on every sheet load /
// repaint (DependencyIndex.registerFormula); a global regex literal there
// allocated a fresh RegExp on every call. It is now one lazily built, shared
// global RegExp whose lastIndex is reset at the start of each call. Pure/cache
// assertions only -- no DOM, no deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    extractRefs,
    clearExtractRefsRegex,
    extractRefsRegexStats,
    getExtractRefsRegex,
} from '../../src/js/suite/apps/plexisum/client-formulas.js';

test('extract-refs regex is built once across many extractRefs calls', () => {
    clearExtractRefsRegex();
    assert.equal(extractRefsRegexStats.builds, 0, 'regex starts unbuilt after reset');

    const first = getExtractRefsRegex();
    assert.equal(extractRefsRegexStats.builds, 1, 'first access builds the regex once');
    assert.equal(first.global, true, 'shared regex is global (exec loop)');

    for (let i = 0; i < 2000; i += 1) {
        extractRefs(`A${(i % 100) + 1}+B2`);
    }
    assert.equal(extractRefsRegexStats.builds, 1,
        '2000 extractRefs calls must not rebuild the regex');
    assert.equal(Object.is(getExtractRefsRegex(), first), true,
        'the exact same RegExp object is reused');
});

test('hoisted regex keeps extractRefs semantics identical and stateless across calls', () => {
    clearExtractRefsRegex();
    assert.deepEqual(extractRefs('A1'), ['0:0']);
    assert.deepEqual(extractRefs('$B$2'), ['1:1']);
    assert.deepEqual(extractRefs('Sheet1!C3'), ['2:2']);
    assert.deepEqual(extractRefs('A1:B2'), ['0:0', '0:1', '1:0', '1:1']);
    assert.deepEqual(extractRefs('A1'), ['0:0'], 'a repeat call is unaffected by lastIndex');
    assert.equal(extractRefsRegexStats.builds, 1,
        'a mixed batch of formulas still builds only one regex');
});
