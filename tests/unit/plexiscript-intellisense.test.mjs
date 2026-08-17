import test from 'node:test';
import assert from 'node:assert/strict';

import {
    completionKeywords,
    completionSnippets,
    shouldAutoComplete,
    suggestCompletions,
} from '../../src/js/plexiscript/intellisense.js';

test('completionKeywords returns known language keywords', () => {
    assert.ok(completionKeywords('python').includes('def'));
    assert.ok(completionKeywords('javascript').includes('const'));
    assert.deepEqual(completionKeywords('unknown-lang'), []);
});

test('completionSnippets returns snippets with insert text', () => {
    const py = completionSnippets('python');
    assert.ok(py.some((s) => s.label === 'def' && s.insert.includes('def ')));
    assert.deepEqual(completionSnippets('json'), []);
});

test('suggestCompletions filters by prefix and dedupes', () => {
    const out = suggestCompletions('python', 'd');
    assert.ok(out.some((c) => c.label === 'def'));
    assert.ok(out.some((c) => c.label === 'del'));
    assert.ok(!out.some((c) => c.label === 'if'));
    // No duplicate labels.
    const labels = out.map((c) => c.label);
    assert.equal(new Set(labels).size, labels.length);
});

test('suggestCompletions respects the limit and empty prefix', () => {
    assert.equal(suggestCompletions('javascript', '', 3).length, 3);
    const all = suggestCompletions('python', '');
    assert.ok(all.length > 5);
});

test('shouldAutoComplete triggers only after word characters', () => {
    assert.equal(shouldAutoComplete('co', 'n'), true);
    assert.equal(shouldAutoComplete('c', 'o'), false);
    assert.equal(shouldAutoComplete('co', '('), false);
    assert.equal(shouldAutoComplete('co', ''), false);
});
