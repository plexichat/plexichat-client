// Scalar regression: fuzzyScore() no longer builds per-character RegExp objects
// on PlexiScript Quick Open keystrokes. The three constant boundary patterns are
// built once lazily and shared; only build counts, object identity, scores and
// ranking order are asserted -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
    fuzzyScore,
    fuzzySearch,
    getBoundaryRegexes,
    clearBoundaryRegexes,
    fuzzyBoundaryRegexStats,
} = await import('../../src/js/plexiscript/fuzzy.js');

// Independent reference: the exact pre-hoist scoring rules with the three
// regex literals inline, so behavioural drift cannot hide behind a shared table.
function refScore(query, text) {
    var q = String(query == null ? '' : query).toLowerCase();
    var t = String(text == null ? '' : text).toLowerCase();
    if (!q) return 0;
    if (!t) return -1;
    if (t === q) return 1000;
    if (t.startsWith(q)) return 800 - (t.length - q.length);
    var substringAt = t.indexOf(q);
    if (substringAt >= 0) return 500 - substringAt - Math.max(0, t.length - q.length - substringAt) / 10;
    var qi = 0;
    var score = 0;
    var prevMatch = -2;
    var bonusAt = [];
    for (var b = 0; b < t.length; b++) {
        if (b === 0 || /[_\-./\\ ]/.test(t[b - 1])) bonusAt.push(b);
        else if (t[b] !== t[b - 1] && /[a-z]/.test(t[b - 1]) && /[A-Z]/.test(String(text)[b])) bonusAt.push(b);
    }
    for (var i = 0; i < t.length && qi < q.length; i++) {
        if (t[i] !== q[qi]) continue;
        var gain = 10;
        if (i === 0) gain += 30;
        if (i === prevMatch + 1) gain += 12;
        if (bonusAt.indexOf(i) !== -1) gain += 18;
        score += gain;
        prevMatch = i;
        qi += 1;
    }
    if (qi < q.length) return -1;
    return Math.max(0, score - (t.length - q.length));
}

const CANDIDATES = [
    'src/js/modules/messages/messageRenderer.js',
    'MyComponent.tsx',
    'server_settings_data.js',
    'api/url-safety.js',
    'PlexiScriptEditor.js',
    'plainfile',
    'a-b_c/d e.js',
];

test('boundary regexes build once across many fuzzy scores', () => {
    clearBoundaryRegexes();
    assert.equal(fuzzyBoundaryRegexStats.builds, 0, 'patterns start unbuilt after reset');

    const first = getBoundaryRegexes();
    assert.equal(fuzzyBoundaryRegexStats.builds, 1, 'first access builds the patterns once');
    assert.equal(Object.is(getBoundaryRegexes(), first), true, 'same table reused');

    const queries = ['mr', 'mcr', 'ssd', 'url', 'pse', 'pf', 'abc'];
    for (let i = 0; i < 2000; i += 1) {
        fuzzyScore(queries[i % queries.length], CANDIDATES[i % CANDIDATES.length]);
    }
    assert.equal(fuzzyBoundaryRegexStats.builds, 1,
        '2000 fuzzyScore calls must not rebuild the boundary patterns');
    assert.equal(Object.is(getBoundaryRegexes(), first), true,
        'the exact same table object is reused');
});

test('scoring is identical to the inline-regex reference', () => {
    const queries = ['mr', 'mcr', 'ssd', 'url', 'pse', 'pf', 'abc', 'xy', ''];
    for (const q of queries) {
        for (const c of CANDIDATES) {
            assert.equal(fuzzyScore(q, c), refScore(q, c), `score identical for ${q} / ${c}`);
        }
    }
});

test('per-keystroke fuzzySearch keeps one build and stable ranking', () => {
    clearBoundaryRegexes();
    const files = CANDIDATES.map((name, i) => ({ id: i, name }));
    const queries = ['mr', 'mcr', 'ssd', 'url', 'pse', 'pf', 'js'];
    const baseline = queries.map((q) => fuzzySearch(q, files, 10).map((f) => f.name));
    for (let i = 0; i < 600; i += 1) {
        fuzzySearch(queries[i % queries.length], files, 10);
    }
    assert.equal(fuzzyBoundaryRegexStats.builds, 1,
        '600 per-keystroke fuzzySearch calls build only one pattern table');
    queries.forEach((q, i) => {
        assert.deepEqual(fuzzySearch(q, files, 10).map((f) => f.name), baseline[i],
            `ranking unchanged for ${q}`);
    });
});
