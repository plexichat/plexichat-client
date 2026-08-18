import test from 'node:test';
import assert from 'node:assert/strict';

import {
    completionKeywords,
    completionSnippets,
    shouldAutoComplete,
    suggestCompletions,
    expandSnippet,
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

test('expandSnippet resolves placeholders, stops, and final caret', () => {
    const out = expandSnippet('function ${1:name}(${2}) {\n  ${3}\n}');
    assert.equal(out.text, 'function name() {\n  \n}');
    assert.equal(out.stops.length, 3);
    assert.equal(out.stops[0].index, 1);
    assert.equal(out.stops[1].index, 2);
    assert.equal(out.stops[2].index, 3);
    // Each stop carries its ranges (single occurrence here).
    assert.equal(out.stops[0].ranges.length, 1);
    assert.equal(out.text.slice(out.stops[0].ranges[0].start, out.stops[0].ranges[0].end), 'name');
});

test('expandSnippet links repeated indices into multi-range stops', () => {
    const out = expandSnippet('for (let $1 = 0; $1 < $2; $1++) {\n  $0\n}');
    assert.equal(out.text, 'for (let  = 0;  < ; ++) {\n  \n}');
    // $1 appears three times but is a single linked stop.
    assert.equal(out.stops.length, 2);
    assert.equal(out.stops[0].index, 1);
    assert.equal(out.stops[0].ranges.length, 3);
    assert.equal(out.stops[1].index, 2);
    assert.equal(out.stops[1].ranges.length, 1);
});

test('expandSnippet handles $0 final position', () => {
    const out = expandSnippet('try {\n  $1\n} catch (${2:err}) {\n  $0\n}');
    assert.equal(out.text, 'try {\n  \n} catch (err) {\n  \n}');
    assert.equal(out.stops.length, 2);
    assert.equal(typeof out.final, 'number');
    // final caret lands after the last placeholder.
    assert.ok(out.final > out.stops[1].ranges[0].end);
});

test('expandSnippet passes through text without placeholders', () => {
    assert.deepEqual(expandSnippet('plain keyword'), { text: 'plain keyword', stops: [], final: null });
    assert.deepEqual(expandSnippet(null), { text: '', stops: [], final: null });
});
