/**
 * Skeleton shimmer fill ownership.
 *
 * `createSkeleton()` used to put the `.skeleton` shimmer utility on the
 * container while every `.pcx-skeleton-bar` was left unfilled. The gradient
 * therefore painted one solid slab across both the bars and the gaps between
 * them, and the per-bar widths/heights (text lines, block, table cells) were
 * invisible. Each bar must own the fill and the container must stay a plain
 * layout box. Scalar/class assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    skeletonText,
    skeletonBlock,
    skeletonList,
    skeletonTable,
} = await import('../../src/js/ui/skeleton-loader.js');

const shapes = [
    ['text', skeletonText(4)],
    ['block', skeletonBlock({ width: 65, height: 40 })],
    ['list', skeletonList(3)],
    ['table', skeletonTable({ rows: 2, columns: 3 })],
];

for (const [name, root] of shapes) {
    test(`${name} skeleton paints every bar with the shimmer fill`, () => {
        const bars = root.querySelectorAll('.pcx-skeleton-bar');
        assert.ok(bars.length > 0, `${name} shape renders at least one bar`);
        for (const bar of bars) {
            assert.ok(
                bar.classList.contains('skeleton'),
                `${name} bar owns the .skeleton shimmer fill`,
            );
        }
    });

    test(`${name} skeleton container does not paint a container-wide slab`, () => {
        const visual = root.querySelector('.pcx-skeleton');
        assert.ok(visual, `${name} shape renders the visual layer`);
        assert.equal(
            visual.classList.contains('skeleton'),
            false,
            'the layout container must not carry the shimmer fill',
        );
    });
}

test('.skeleton still owns the shimmer gradient and animation', () => {
    const css = readFileSync(
        new URL('../../src/css/utilities/animations.css', import.meta.url),
        'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = '.skeleton {';
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, 'missing .skeleton rule in animations.css');
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    const block = css.slice(open + 1, close);
    assert.match(block, /background:\s*linear-gradient\(/, 'fill is a gradient');
    assert.match(block, /animation:\s*shimmer\b/, 'fill shimmers');
});
