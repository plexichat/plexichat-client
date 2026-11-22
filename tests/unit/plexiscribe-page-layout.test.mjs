import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const layout = await import('../../src/js/plexiscribe/page-layout.js');

test('pageDimensions resolves paper sizes and landscape rotation', () => {
    assert.deepEqual(layout.pageDimensions('A4', 'portrait'), { width: 210, height: 297 });
    assert.deepEqual(layout.pageDimensions('A4', 'landscape'), { width: 297, height: 210 });
    assert.deepEqual(layout.pageDimensions('Letter'), { width: 216, height: 279 });
});

test('a short document fits one page; margins and paper size change capacity', () => {
    const opts = { pageSize: 'A4', orientation: 'portrait', margins: 20 };
    assert.equal(layout.estimateSegmentPages('a short paragraph', opts), 1);
    const long = 'word '.repeat(4000);
    assert.ok(layout.estimateSegmentPages(long, opts) > 1);
    const wideMargins = { ...opts, margins: 60 };
    assert.ok(layout.estimateSegmentPages(long, wideMargins) > layout.estimateSegmentPages(long, opts));
});

test('explicit page breaks add pages and countPages strips markup', () => {
    const opts = { pageSize: 'A4', orientation: 'portrait', margins: 20 };
    assert.equal(layout.countPages('<p>Hi</p>', opts), 1);
    const withBreaks = '<p>A</p><div data-page-break="true"></div><p>B</p><div style="page-break-before: always"></div><p>C</p>';
    assert.equal(layout.countPages(withBreaks, opts), 3);
});

test('updatePageCount writes state.pageCount and clamps currentPage', () => {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.innerHTML = '<p>One</p><div data-page-break="true"></div><p>Two</p>';
    document.body.appendChild(editor);
    const state = { pageSize: 'A4', orientation: 'portrait', margins: 20, pageCount: 1, currentPage: 5 };
    assert.equal(layout.updatePageCount(state, editor), 2);
    assert.equal(state.pageCount, 2);
    assert.equal(state.currentPage, 2, 'currentPage clamped to the new count');
});

test('preparePageBreaks normalises legacy inline markers and insertPageBreak adds one', () => {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.innerHTML = '<div style="page-break-before: always"></div><p>Text</p>';
    document.body.appendChild(editor);
    assert.equal(layout.preparePageBreaks(editor), 1);
    assert.ok(editor.querySelector('[data-page-break="true"]').classList.contains('plexiscribe-page-break'));
    assert.equal(layout.insertPageBreak(editor), true);
    assert.equal(editor.querySelectorAll('[data-page-break="true"]').length, 2);
});
