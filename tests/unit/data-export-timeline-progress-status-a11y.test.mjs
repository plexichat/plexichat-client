/**
 * A11y regression: the DSAR data-export progress timeline highlighted its
 * current lifecycle step only through data-state/CSS, so assistive tech had no
 * programmatic way to tell how far a long-running export request had progressed.
 * The active step now carries aria-current="step". Scalar attribute assertions
 * only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;

const { renderDataExportTimeline, DATA_EXPORT_LIFECYCLE } = await import(
    '../../src/js/settings/account/data-export.js'
);

const steps = () => Array.from(document.querySelectorAll('.data-export-timeline-step'));

test('progress timeline exposes the current step as an ARIA state', () => {
    const timeline = renderDataExportTimeline({ id: 7, status: 'generating' });
    document.body.appendChild(timeline);

    assert.equal(timeline.getAttribute('aria-label'), 'Export progress');
    assert.deepEqual(steps().map((li) => li.dataset.state),
        ['done', 'done', 'current', 'upcoming', 'upcoming']);

    const current = steps().filter((li) => li.getAttribute('aria-current') === 'step');
    assert.equal(current.length, 1, 'exactly one step is current');
    assert.equal(current[0].textContent, 'Generating');
    assert.equal(current[0].dataset.state, 'current');
    timeline.remove();
});

test('aria-current follows the lifecycle without changing list semantics', () => {
    assert.equal(DATA_EXPORT_LIFECYCLE.length, 5);
    const cases = [
        ['pending', 0, 'Requested'],
        ['approved', 1, 'Approved'],
        ['ready', 3, 'Ready to download'],
        ['downloaded', 4, 'Downloaded'],
    ];
    for (const [status, index, label] of cases) {
        const timeline = renderDataExportTimeline({ status });
        document.body.appendChild(timeline);
        const marked = steps().filter((li) => li.hasAttribute('aria-current'));
        assert.equal(marked.length, 1, `${status}: one step marked current`);
        assert.equal(marked[0].getAttribute('aria-current'), 'step');
        assert.equal(marked[0], steps()[index], `${status}: correct step marked`);
        assert.equal(marked[0].textContent, label);
        assert.equal(timeline.tagName, 'OL', 'timeline remains a real list');
        timeline.remove();
    }
});
