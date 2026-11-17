/** Status-bar installation for the local PlexiSum viewer. */
import { cellKey, cellAddress } from '../sheet-coords.js';
import { computeSelectionStats, createStatsStrip } from './selection-stats.js';

export function installStatus(ctx) {
    const { state, root, api } = ctx;
    const strip = createStatsStrip();
    root.appendChild(strip);

    function updateSelectionStats() {
        if (state.disposed) return;
        const bounds = api.rangeBounds();
        const stats = computeSelectionStats(state.cells, bounds, {
            key: (row, column) => cellKey(row, column),
        });
        const a = cellAddress(bounds.rowStart, bounds.columnStart);
        const b = cellAddress(bounds.rowEnd, bounds.columnEnd);
        strip.update(stats, a === b ? a : `${a}:${b}`);
    }

    api.updateSelectionStats = updateSelectionStats;
    api.selectionStatsStrip = strip;
    return strip;
}
