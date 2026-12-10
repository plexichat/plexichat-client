/**
 * Skeleton loaders with text, block, list and table shapes.
 *
 * Returns real DOM nodes (not HTML strings). The shimmering visual layer is
 * hidden from assistive tech while a visually hidden `role="status"` region
 * announces that content is loading. Widths are deterministic so layouts (and
 * tests) do not jump between renders.
 */

const WIDTHS = [92, 78, 86, 64, 88, 72, 95, 60];

function clampCount(value, fallback, max = 50) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 1) return fallback;
    return Math.min(max, Math.floor(n));
}

function makeBar(className, width) {
    const bar = document.createElement('div');
    // The shimmer fill lives on `.skeleton` (utilities/animations.css). Bars
    // used to omit it, so they stayed transparent while the container painted
    // one solid gradient slab across both the bars and their gaps.
    bar.className = `skeleton pcx-skeleton-bar ${className}`;
    if (width != null) bar.style.width = `${width}%`;
    return bar;
}

/**
 * Build a skeleton loader.
 *
 * @param {object} [options]
 * @param {'text'|'block'|'list'|'table'} [options.shape='text']
 * @param {number} [options.lines=3] - Text lines (text shape).
 * @param {number} [options.rows=4] - Rows (list/table shapes).
 * @param {number} [options.columns=4] - Columns (table shape).
 * @param {number} [options.width=100] - Block width percentage.
 * @param {number} [options.height=16] - Block height in pixels.
 * @param {string} [options.label='Loading…'] - Announced status text.
 * @returns {HTMLElement} Loader root node.
 */
export function createSkeleton(options = {}) {
    const {
        shape = 'text',
        lines = 3,
        rows = 4,
        columns = 4,
        width = 100,
        height = 16,
        label = 'Loading…',
    } = options;

    const root = document.createElement('div');
    root.className = 'pcx-skeleton-root';

    const visual = document.createElement('div');
    // Layout container only: each bar (and the list avatar) owns the shimmer
    // fill, so the gaps between shapes stay transparent instead of being
    // painted by a single container-wide gradient.
    visual.className = `pcx-skeleton pcx-skeleton--${shape}`;
    visual.setAttribute('aria-hidden', 'true');

    if (shape === 'block') {
        const block = makeBar('pcx-skeleton-block', clampCount(width, 100, 100));
        block.style.height = `${Math.max(1, Number(height) || 16)}px`;
        visual.appendChild(block);
    } else if (shape === 'list') {
        const count = clampCount(rows, 4);
        for (let i = 0; i < count; i += 1) {
            const row = document.createElement('div');
            row.className = 'pcx-skeleton-row pcx-skeleton-list-row';
            const avatar = document.createElement('div');
            avatar.className = 'skeleton pcx-skeleton-avatar';
            const linesWrap = document.createElement('div');
            linesWrap.className = 'pcx-skeleton-lines';
            linesWrap.append(
                makeBar('pcx-skeleton-line', WIDTHS[i % WIDTHS.length]),
                makeBar('pcx-skeleton-line', WIDTHS[(i + 3) % WIDTHS.length])
            );
            row.append(avatar, linesWrap);
            visual.appendChild(row);
        }
    } else if (shape === 'table') {
        const cols = clampCount(columns, 4);
        const rowCount = clampCount(rows, 4);
        const header = document.createElement('div');
        header.className = 'pcx-skeleton-row pcx-skeleton-table-header';
        for (let c = 0; c < cols; c += 1) {
            header.appendChild(makeBar('pcx-skeleton-line', 70));
        }
        visual.appendChild(header);
        for (let r = 0; r < rowCount; r += 1) {
            const row = document.createElement('div');
            row.className = 'pcx-skeleton-row pcx-skeleton-table-row';
            for (let c = 0; c < cols; c += 1) {
                row.appendChild(makeBar('pcx-skeleton-line', WIDTHS[(r + c) % WIDTHS.length]));
            }
            visual.appendChild(row);
        }
    } else {
        // Default: text lines.
        const count = clampCount(lines, 3);
        for (let i = 0; i < count; i += 1) {
            visual.appendChild(makeBar('pcx-skeleton-line', WIDTHS[i % WIDTHS.length]));
        }
    }

    const status = document.createElement('span');
    status.className = 'pcx-sr-only';
    status.setAttribute('role', 'status');
    status.textContent = label;

    root.append(visual, status);
    return root;
}

export const skeletonText = (lines = 3) => createSkeleton({ shape: 'text', lines });
export const skeletonBlock = (options = {}) => createSkeleton({ shape: 'block', ...options });
export const skeletonList = (rows = 4) => createSkeleton({ shape: 'list', rows });
export const skeletonTable = (options = {}) => createSkeleton({ shape: 'table', ...options });
