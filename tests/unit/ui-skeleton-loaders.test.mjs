import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    createSkeleton,
    skeletonText,
    skeletonBlock,
    skeletonList,
    skeletonTable,
} = await import('../../src/js/ui/skeleton-loader.js');

test('text shape renders the requested number of lines with an announced status', () => {
    const root = createSkeleton({ shape: 'text', lines: 4, label: 'Loading messages' });
    const visual = root.querySelector('.pcx-skeleton');
    assert.ok(visual);
    assert.equal(visual.getAttribute('aria-hidden'), 'true');
    assert.equal(visual.querySelectorAll('.pcx-skeleton-line').length, 4);

    const status = root.querySelector('[role="status"]');
    assert.equal(status.textContent, 'Loading messages');
    assert.ok(status.classList.contains('pcx-sr-only'));
});

test('block shape applies width and height', () => {
    const root = skeletonBlock({ width: 65, height: 120 });
    const block = root.querySelector('.pcx-skeleton-block');
    assert.equal(block.style.width, '65%');
    assert.equal(block.style.height, '120px');
});

test('list shape renders one avatar row per requested row', () => {
    const root = skeletonList(5);
    assert.equal(root.querySelectorAll('.pcx-skeleton-list-row').length, 5);
    assert.equal(root.querySelectorAll('.pcx-skeleton-avatar').length, 5);
});

test('table shape renders a header plus rows x columns cells', () => {
    const root = skeletonTable({ rows: 3, columns: 4 });
    assert.ok(root.querySelector('.pcx-skeleton-table-header'));
    assert.equal(root.querySelectorAll('.pcx-skeleton-table-row').length, 3);
    assert.equal(root.querySelector('.pcx-skeleton-table-header').children.length, 4);
    assert.equal(
        root.querySelectorAll('.pcx-skeleton-table-row .pcx-skeleton-bar').length,
        12
    );
});

test('line widths are deterministic and counts are bounded', () => {
    const a = skeletonText(3).querySelector('.pcx-skeleton').innerHTML;
    const b = skeletonText(3).querySelector('.pcx-skeleton').innerHTML;
    assert.equal(a, b, 'two identical skeletons must produce identical markup');

    const bounded = createSkeleton({ shape: 'text', lines: 9999 });
    assert.ok(bounded.querySelectorAll('.pcx-skeleton-line').length <= 50);
    const fallback = createSkeleton({ shape: 'text', lines: 0 });
    assert.equal(fallback.querySelectorAll('.pcx-skeleton-line').length, 3);
});
