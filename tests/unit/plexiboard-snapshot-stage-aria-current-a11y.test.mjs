/**
 * A11y regression: the PlexiBoard snapshot save pipeline highlighted its active
 * stage only through the is-current CSS class, so assistive tech could not tell
 * which stage was in progress. The active stage now carries aria-current="step".
 * Scalar attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;

const {
    SNAPSHOT_STAGES,
    advanceSnapshotProgress,
    createSnapshotProgress,
    renderSnapshotProgress,
    updateSnapshotProgress,
} = await import('../../src/js/suite/apps/plexiboard/operation-panel.js');

const stages = (root) => Array.from(root.querySelectorAll('.plexiboard-snapshot-stage'));

test('snapshot stage indicator exposes the current stage as an ARIA state', () => {
    assert.equal(SNAPSHOT_STAGES.length, 5);
    let progress = createSnapshotProgress();
    for (let i = 0; i < 2; i += 1) progress = advanceSnapshotProgress(progress);
    const root = renderSnapshotProgress(progress);

    assert.deepEqual(stages(root).map((li) => li.dataset.stage), [...SNAPSHOT_STAGES]);
    const current = stages(root).filter((li) => li.getAttribute('aria-current') === 'step');
    assert.equal(current.length, 1, 'exactly one stage is current');
    assert.equal(current[0].dataset.stage, 'upload');
    assert.equal(current[0].classList.contains('is-current'), true);
});

test('in-place updates move aria-current without changing list semantics', () => {
    const root = renderSnapshotProgress(createSnapshotProgress());
    const idle = stages(root).filter((li) => li.hasAttribute('aria-current'));
    assert.equal(idle.length, 1, 'idle pipeline marks the first stage');
    assert.equal(idle[0].dataset.stage, 'capture');

    let progress = createSnapshotProgress();
    for (let i = 0; i < 3; i += 1) progress = advanceSnapshotProgress(progress);
    updateSnapshotProgress(root, progress);

    const marked = stages(root).filter((li) => li.hasAttribute('aria-current'));
    assert.equal(marked.length, 1);
    assert.equal(marked[0].getAttribute('aria-current'), 'step');
    assert.equal(marked[0].dataset.stage, 'persist');
    assert.equal(stages(root)[3].dataset.stage, 'persist');

    // completion clears the current marker
    for (let i = 0; i < 2; i += 1) progress = advanceSnapshotProgress(progress);
    updateSnapshotProgress(root, progress);
    assert.equal(stages(root).filter((li) => li.hasAttribute('aria-current')).length, 0);
    assert.equal(root.querySelector('ol.plexiboard-snapshot-stages').tagName, 'OL');
});
