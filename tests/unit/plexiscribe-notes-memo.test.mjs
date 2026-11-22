// PlexiScribe rebuilds the derived notes section on every note edit pass and
// each inline reference while typing. These tests pin the bounded memoization:
// same input -> same output with fewer derivations, every input is in the key
// so an edit never returns stale markup, the entry cap/LRU eviction hold, and
// the HTML/attribute escaping guards still run on misses and still protect the
// cached markup served on hits.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    NOTE_RENDER_CACHE_CAP,
    noteAttrCache,
    noteBodyCache,
    noteRefHtmlCache,
    notesSectionHtmlCache,
    noteRenderComputes,
    buildNotesSectionHtml,
    buildNoteReferenceHtml,
} from '../../src/js/plexiscribe/notes.js';

function clearCaches() {
    noteAttrCache.clear();
    noteBodyCache.clear();
    noteRefHtmlCache.clear();
    notesSectionHtmlCache.clear();
    noteRenderComputes.count = 0;
}

function note(type, id, number, text) {
    return { type, id, number, text };
}

test('notes section memoizes: identical output with fewer derivations', () => {
    clearCaches();
    const notes = [
        note('footnote', 'f1', 1, 'First <body> & "quoted"'),
        note('endnote', 'e1', 2, 'Second\nline'),
    ];
    const first = buildNotesSectionHtml(notes);
    const afterFirst = noteRenderComputes.count;
    assert.ok(afterFirst > 0, 'the initial render performs derivations');

    for (let i = 0; i < 20; i += 1) {
        assert.equal(buildNotesSectionHtml(notes), first, 'identical output on every memo hit');
    }
    assert.equal(
        noteRenderComputes.count, afterFirst,
        'unchanged note list is never re-escaped or re-assembled',
    );

    // collectNotesFromDom() builds fresh objects on every render; identical
    // field values must still hit the same entry.
    const fresh = notes.map((n) => note(n.type, n.id, n.number, n.text));
    assert.equal(buildNotesSectionHtml(fresh), first);
    assert.equal(noteRenderComputes.count, afterFirst, 'fresh objects with the same fields hit');
});

test('section memo key includes every field/order, so edits never go stale', () => {
    clearCaches();
    const base = note('footnote', 'f1', 1, 'body');
    const original = buildNotesSectionHtml([base]);
    assert.match(original, /data-note-id="f1"/);
    assert.match(original, /1\./);

    const cases = [
        ['text', [note('footnote', 'f1', 1, 'CHANGED BODY')]],
        ['id', [note('footnote', 'f2', 1, 'body')]],
        ['number', [note('footnote', 'f1', 2, 'body')]],
        ['type', [note('endnote', 'f1', 1, 'body')]],
        ['addition', [base, note('footnote', 'f2', 2, 'other')]],
        ['removal', []],
        ['order', [note('footnote', 'f2', 2, 'other'), base]],
    ];
    for (const [label, input] of cases) {
        const out = buildNotesSectionHtml(input);
        assert.notEqual(out, original, `${label} change must miss and rebuild`);
    }

    // Returning to the original inputs still resolves to the original markup.
    assert.equal(buildNotesSectionHtml([note('footnote', 'f1', 1, 'body')]), original);
});

test('inline reference memo key includes type, id, number and text', () => {
    clearCaches();
    const original = buildNoteReferenceHtml('footnote', 'id1', 1, 'body');
    const afterFirst = noteRenderComputes.count;
    for (let i = 0; i < 10; i += 1) {
        assert.equal(buildNoteReferenceHtml('footnote', 'id1', 1, 'body'), original);
    }
    assert.equal(noteRenderComputes.count, afterFirst, 'repeated references are memo hits');

    const variants = [
        ['type', () => buildNoteReferenceHtml('endnote', 'id1', 1, 'body')],
        ['id', () => buildNoteReferenceHtml('footnote', 'id2', 1, 'body')],
        ['number', () => buildNoteReferenceHtml('footnote', 'id1', 2, 'body')],
        ['text', () => buildNoteReferenceHtml('footnote', 'id1', 1, 'changed')],
    ];
    for (const [label, build] of variants) {
        const before = noteRenderComputes.count;
        assert.notEqual(build(), original, `${label} change must produce different markup`);
        assert.ok(noteRenderComputes.count > before, `${label} change must be a cache miss`);
    }

    // Delimiter-like characters cannot collide in the length-prefixed key.
    const a = buildNoteReferenceHtml('footnote', 'x|3:y', 1, 'z');
    const b = buildNoteReferenceHtml('footnote', 'x', 1, '3:y|z');
    assert.notEqual(a, b);
});

test('escaping guards stay intact on misses AND memo hits', () => {
    clearCaches();
    const hostileId = 'n" onmouseover="alert(1)<script>';
    const hostileText = '<img src=x onerror=alert(1)> & "q" \'a\' \n<svg onload=alert(2)>';
    const notes = [note('footnote', hostileId, 1, hostileText)];

    const assertSafe = (html) => {
        assert.doesNotMatch(html, /<script/i, 'no raw script tag');
        assert.doesNotMatch(html, /<img/i, 'no raw img tag');
        assert.doesNotMatch(html, /<svg/i, 'no raw svg tag');
        assert.doesNotMatch(html, /onmouseover="alert/, 'attribute breakout is escaped');
        assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/, 'event handler stays inside escaped text');
        assert.match(html, /&lt;script&gt;/, 'angle brackets escaped on render');
        assert.match(html, /&quot;/, 'double quotes escaped on render');
        assert.match(html, /&#39;/, 'single quotes escaped on render');
        assert.match(html, /<br>/, 'note body still gets its <br> for newlines in text position');
    };

    const first = buildNotesSectionHtml(notes);
    assertSafe(first); // miss path
    assert.equal(buildNotesSectionHtml(notes), first);
    assertSafe(buildNotesSectionHtml(notes)); // hit path returns still-escaped markup

    const ref = buildNoteReferenceHtml('footnote', hostileId, 7, hostileText);
    assertSafeRef(ref);
    assert.equal(buildNoteReferenceHtml('footnote', hostileId, 7, hostileText), ref);
    assertSafeRef(ref);

    function assertSafeRef(html) {
        assert.doesNotMatch(html, /<script|<img|<svg/i);
        assert.doesNotMatch(html, /onmouseover="alert/);
        assert.match(html, /data-note-id="n&quot; onmouseover=&quot;alert\(1\)&lt;script&gt;"/);
        assert.match(html, /data-note-text="&lt;img src=x onerror=alert\(1\)&gt;/);
        assert.match(html, /&#10;/, 'attribute newline escaped');
    }
});

test('every cache is bounded and evicts least-recently-used entries', () => {
    clearCaches();
    const overflow = NOTE_RENDER_CACHE_CAP + 5;

    // Section cache: one distinct note list per render.
    for (let i = 0; i < overflow; i += 1) {
        buildNotesSectionHtml([note('footnote', `id-${i}`, i + 1, `body-${i}`)]);
    }
    assert.equal(notesSectionHtmlCache.size, NOTE_RENDER_CACHE_CAP, 'section cache entry cap');
    assert.ok(noteBodyCache.size <= NOTE_RENDER_CACHE_CAP, 'body cache entry cap');
    assert.ok(noteAttrCache.size <= NOTE_RENDER_CACHE_CAP, 'attribute cache entry cap');

    const oldest = [note('footnote', 'id-0', 1, 'body-0')];
    const newest = [note('footnote', `id-${overflow - 1}`, overflow, `body-${overflow - 1}`)];
    const sectionKey = (list) => JSON.stringify(list.map((n) => [n.type, n.id, n.number, n.text]));
    assert.equal(notesSectionHtmlCache.has(sectionKey(oldest)), false, 'oldest section was evicted');
    assert.equal(notesSectionHtmlCache.has(sectionKey(newest)), true, 'newest section was retained');
    const beforeOldest = noteRenderComputes.count;
    buildNotesSectionHtml(oldest);
    assert.ok(noteRenderComputes.count > beforeOldest, 'evicted section is recomputed, not served stale');
    const beforeNewest = noteRenderComputes.count;
    buildNotesSectionHtml(newest);
    assert.equal(noteRenderComputes.count, beforeNewest, 'newest section is still a hit');

    // Reference cache: one distinct inline reference per render.
    clearCaches();
    for (let i = 0; i < overflow; i += 1) {
        buildNoteReferenceHtml('footnote', `ref-${i}`, i + 1, `text-${i}`);
    }
    assert.equal(noteRefHtmlCache.size, NOTE_RENDER_CACHE_CAP, 'reference cache entry cap');
    assert.equal(noteAttrCache.size, NOTE_RENDER_CACHE_CAP, 'attribute cache entry cap');
    const refKeys = [...noteRefHtmlCache.keys()];
    assert.ok(!refKeys.some((k) => k.includes('ref-0|')), 'oldest reference was evicted');
    assert.ok(refKeys.some((k) => k.includes(`ref-${overflow - 1}`)), 'newest reference was retained');
    const beforeRefOldest = noteRenderComputes.count;
    buildNoteReferenceHtml('footnote', 'ref-0', 1, 'text-0');
    assert.ok(noteRenderComputes.count > beforeRefOldest, 'oldest reference was evicted and recomputed');
    const beforeRefNewest = noteRenderComputes.count;
    buildNoteReferenceHtml('footnote', `ref-${overflow - 1}`, overflow, `text-${overflow - 1}`);
    assert.equal(noteRenderComputes.count, beforeRefNewest, 'newest reference is still a hit');

    // Recomputing an evicted value is deterministic (no corruption on eviction).
    clearCaches();
    const value = buildNotesSectionHtml([note('footnote', 'f1', 1, 'stable <body>')]);
    for (let i = 0; i < overflow; i += 1) {
        buildNotesSectionHtml([note('footnote', `x-${i}`, i + 1, `filler-${i}`)]);
    }
    assert.equal(buildNotesSectionHtml([note('footnote', 'f1', 1, 'stable <body>')]), value);
});
