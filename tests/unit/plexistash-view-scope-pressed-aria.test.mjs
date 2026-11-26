/**
 * Regression: the PlexiStash dashboard's view-scope and collection buttons
 * carried their selected state only in the visual `.is-active` class. The
 * group contained no aria-pressed/aria-selected, so assistive tech saw a row
 * of identically-announced buttons and the selected value went stale across
 * the re-render that follows a scope/collection change. This is a different
 * control from the already-fixed view-mode toggle (grid/list), which does
 * declare aria-pressed. Scalar/attribute assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
    new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
    'utf8',
);

/** Slice from a unique start anchor to the next unique end anchor. */
function between(startNeedle, endNeedle) {
    const start = src.indexOf(startNeedle);
    assert.notEqual(start, -1, `start anchor missing: ${startNeedle}`);
    const end = src.indexOf(endNeedle, start + startNeedle.length);
    assert.notEqual(end, -1, `end anchor missing: ${endNeedle}`);
    return src.slice(start, end);
}

test('view-scope buttons mirror .is-active into aria-pressed', () => {
    const block = between(
        "button.className = 'plexistash-view-item';",
        'views.appendChild(button);',
    );
    assert.equal(block.includes("button.classList.add('is-active')"), true);
    assert.equal(
        block.includes("button.setAttribute('aria-pressed', String(scopeId === activeScope && !activeCollectionId));"),
        true,
    );
});

test('all-collections button mirrors .is-active into aria-pressed', () => {
    const block = between('allCollections.className =', 'collectionList.appendChild(allCollections);');
    assert.equal(block.includes("allCollections.classList.toggle('is-active', !activeCollectionId);"), true);
    assert.equal(block.includes("allCollections.setAttribute('aria-pressed', String(!activeCollectionId));"), true);
});

test('collection buttons mirror .is-active into aria-pressed', () => {
    const block = between(
        "button.className = 'plexistash-view-item plexistash-collection';",
        'sidebar.appendChild(collectionList);',
    );
    assert.equal(
        block.includes("button.classList.toggle('is-active', String(collection.id) === String(activeCollectionId));"),
        true,
    );
    assert.equal(
        block.includes("button.setAttribute('aria-pressed', String(String(collection.id) === String(activeCollectionId)));"),
        true,
    );
});

test('every selected-state write on these buttons has a matching aria-pressed write', () => {
    // Three is-active writes and three aria-pressed writes, one for each
    // button-creation path; no class-only path remains.
    assert.equal((src.match(/button\.classList\.add\('is-active'\)/g) || []).length, 1);
    assert.equal((src.match(/allCollections\.classList\.toggle\('is-active'/g) || []).length, 1);
    assert.equal((src.match(/button\.classList\.toggle\('is-active', String\(collection\.id\)/g) || []).length, 1);
    assert.equal((src.match(/setAttribute\('aria-pressed', String\(/g) || []).length, 5);
});
