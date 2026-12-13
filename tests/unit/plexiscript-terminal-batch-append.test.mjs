// Perf regression: the PlexiScript terminal repaints its whole bounded output
// buffer on every new line. Each row used to be appended straight to the
// attached terminal, so a full buffer (MAX_OUTPUT_ENTRIES = 300) cost 300 live
// DOM insertions per line and the repaint grew quadratic with the buffer.
// Rows are now built in one DocumentFragment and mounted with a single live
// insertion. Scalar counters only (no happy-dom DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;

const { createRunPanel } = await import('../../src/js/plexiscript/runpanel.js');
const { MAX_OUTPUT_ENTRIES } = await import('../../src/js/plexiscript/output-filter.js');

function setup(entries, filter = { level: 'all', query: '' }) {
    document.body.innerHTML = '<div id="ps-terminal-out"></div>';
    const state = { terminalEntries: entries, terminalFilter: filter };
    const panel = createRunPanel({
        MODAL_ID: 'ps',
        state,
        $: (id) => document.getElementById(id),
    });
    const out = document.getElementById('ps-terminal-out');
    // Count the renderer's own insertions into the live terminal, separately
    // from the detached fragment rows are built in. happy-dom moves a
    // fragment's children by re-entering appendChild once per child, so only
    // the outermost call is counted: that is the renderer's insertion, and it
    // is the one that would invalidate layout/style per row when repeated.
    const counts = { liveAppends: 0, fragmentMounts: 0 };
    let depth = 0;
    const originalAppend = out.appendChild.bind(out);
    out.appendChild = (node) => {
        if (depth === 0) {
            if (node && node.nodeType === 11) counts.fragmentMounts += 1;
            else counts.liveAppends += 1;
        }
        depth += 1;
        try {
            return originalAppend(node);
        } finally {
            depth -= 1;
        }
    };
    return { panel, out, counts };
}

function entry(i) {
    return { text: `line ${i}`, kind: i % 3 === 0 ? 'error' : 'log' };
}

test('a full 300-entry terminal repaint mounts with one live insertion', () => {
    const entries = Array.from({ length: MAX_OUTPUT_ENTRIES }, (_, i) => entry(i));
    const { panel, out, counts } = setup(entries);

    panel.rerenderTerminal();

    assert.equal(counts.liveAppends, 0, 'no row is appended to the attached terminal');
    assert.equal(counts.fragmentMounts, 1, 'the whole batch is mounted once');
    assert.equal(
        out.querySelectorAll('.plexiscript-terminal-line').length,
        MAX_OUTPUT_ENTRIES,
        'every entry is still rendered',
    );
    assert.equal(
        out.querySelectorAll('.plexiscript-terminal-line.error').length,
        100,
        'per-entry kind classes are preserved',
    );
});

test('row order and text survive the batched mount', () => {
    const entries = [entry(0), entry(1), entry(2), entry(3), entry(4)];
    const { panel, out } = setup(entries);

    panel.rerenderTerminal();

    const rows = out.querySelectorAll('.plexiscript-terminal-line');
    assert.equal(rows.length, entries.length);
    for (let i = 0; i < entries.length; i += 1) {
        assert.equal(rows[i].textContent, entries[i].text, `row ${i} keeps its text`);
        assert.equal(rows[i].className, `plexiscript-terminal-line ${entries[i].kind}`);
    }
});

test('a filtered repaint still coalesces into one insertion', () => {
    const entries = Array.from({ length: 50 }, (_, i) => entry(i));
    const { panel, out, counts } = setup(entries, { level: 'error', query: '' });

    panel.rerenderTerminal();

    assert.equal(counts.liveAppends, 0);
    assert.equal(counts.fragmentMounts, 1);
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line').length, 17);
    assert.equal(out.querySelectorAll('.plexiscript-terminal-line.log').length, 0);
});

test('the empty state is still a single scoped status row', () => {
    const { panel, out, counts } = setup([]);

    panel.rerenderTerminal();

    assert.equal(counts.liveAppends, 1);
    assert.equal(counts.fragmentMounts, 0);
    assert.equal(out.querySelectorAll('.empty-state.plexiscript-terminal-empty').length, 1);
    assert.equal(
        out.querySelector('.empty-state').getAttribute('role'),
        'status',
    );
});
