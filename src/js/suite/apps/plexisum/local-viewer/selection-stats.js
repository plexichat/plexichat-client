/**
 * Selection statistics shared by the local viewer and the live workspace.
 *
 * Numeric cells are counted from their computed value when present (formula
 * results included); blanks, text and errors are counted in `count` but never
 * poison the sum/average. The renderer is plain DOM with an assertive-free
 * polite live region so screen readers announce the numbers without stealing
 * focus.
 */

function numericValue(cell) {
    if (!cell) return null;
    const raw = cell.value_type === 'formula'
        ? (cell.computed !== undefined && cell.computed !== null ? cell.computed : cell.value)
        : cell.value;
    if (raw === '' || raw === null || raw === undefined) return null;
    if (typeof raw === 'boolean') return null;
    const number = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
    return Number.isFinite(number) ? number : null;
}

/**
 * @param {Map<string|number, Object>} cells - cell map (any key convention)
 * @param {{rowStart:number,rowEnd:number,columnStart:number,columnEnd:number}} bounds
 * @param {{key?: (row:number,column:number)=>string|number}} [options]
 */
export function computeSelectionStats(cells, bounds, { key } = {}) {
    const makeKey = typeof key === 'function'
        ? key
        : (row, column) => `${row}:${column}`;
    let count = 0;
    let numericCount = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    if (!bounds) return { count, numericCount, sum: 0, average: null, min: null, max: null };
    const { rowStart, rowEnd, columnStart, columnEnd } = bounds;
    for (let row = rowStart; row <= rowEnd; row += 1) {
        for (let column = columnStart; column <= columnEnd; column += 1) {
            const cell = cells?.get?.(makeKey(row, column));
            if (!cell) continue;
            const isBlank = (cell.value_type === 'blank' || cell.value == null || cell.value === '')
                && !(cell.value_type === 'formula' && cell.computed != null);
            if (isBlank) continue;
            count += 1;
            const number = numericValue(cell);
            if (number === null) continue;
            numericCount += 1;
            sum += number;
            if (number < min) min = number;
            if (number > max) max = number;
        }
    }
    // Guard float noise from long decimal sums (e.g. 0.1 + 0.2).
    sum = Number(sum.toPrecision(15));
    return {
        count,
        numericCount,
        sum,
        average: numericCount ? Number((sum / numericCount).toPrecision(15)) : null,
        min: numericCount ? min : null,
        max: numericCount ? max : null,
    };
}

/**
 * Bounded memo for the stats-strip number formatter.
 *
 * `createStatsStrip().update()` calls `formatStatNumber()` several times per
 * render burst (sum + average for both the visible text and the aria-label),
 * and selection drags / paint batches issue many bursts with the same handful
 * of recurring sums and averages. Formatting is a pure function of a finite
 * number, so the result is cached in an insertion-ordered LRU map: hits refresh
 * recency, misses evict the least-recently-used entry at the cap. A single
 * `Intl.NumberFormat` instance is shared across misses instead of constructing
 * a new (comparatively expensive) formatter on every call.
 *
 * Every cache key is a finite number (or the INVALID sentinel), so a changed
 * numeric value always produces a different key and can never return a stale
 * formatted string. The entry cap keeps a long editing session from growing
 * the cache without bound.
 */
export const STAT_FORMAT_CACHE_CAP = 256;
const INVALID_STAT_VALUE = Symbol('invalid-stat-number');
const statFormatCache = new Map();
let statFormatter = null;
const statFormatStats = { hits: 0, misses: 0, evictions: 0, formatterCreates: 0 };

export function formatStatNumber(value) {
    const key = value === null || value === undefined || !Number.isFinite(value)
        ? INVALID_STAT_VALUE
        : value;
    if (statFormatCache.has(key)) {
        statFormatStats.hits += 1;
        const cached = statFormatCache.get(key);
        // Refresh LRU recency without altering the (immutable) cached string.
        statFormatCache.delete(key);
        statFormatCache.set(key, cached);
        return cached;
    }
    statFormatStats.misses += 1;
    let formatted;
    if (key === INVALID_STAT_VALUE) {
        formatted = '—';
    } else {
        if (!statFormatter) {
            statFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 10 });
            statFormatStats.formatterCreates += 1;
        }
        formatted = statFormatter.format(key);
    }
    if (statFormatCache.size >= STAT_FORMAT_CACHE_CAP) {
        const oldest = statFormatCache.keys().next().value;
        if (oldest !== undefined) {
            statFormatCache.delete(oldest);
            statFormatStats.evictions += 1;
        }
    }
    statFormatCache.set(key, formatted);
    return formatted;
}

/** Test/diagnostic snapshot of the bounded formatter memo. */
export function getSelectionStatsCacheStats() {
    return {
        size: statFormatCache.size,
        cap: STAT_FORMAT_CACHE_CAP,
        hits: statFormatStats.hits,
        misses: statFormatStats.misses,
        evictions: statFormatStats.evictions,
        formatterCreates: statFormatStats.formatterCreates,
    };
}

/** Test/maintenance helper: drop all memoized formatted numbers. */
export function clearSelectionStatsCaches() {
    statFormatCache.clear();
    statFormatter = null;
    statFormatStats.hits = 0;
    statFormatStats.misses = 0;
    statFormatStats.evictions = 0;
    statFormatStats.formatterCreates = 0;
}

/**
 * Build the visible statistics strip. Exposes ``update(stats, label)`` and an
 * ``ariaText`` property so tests (and a11y checks) can assert the announcement.
 */
export function createStatsStrip(doc = globalThis.document) {
    const strip = doc.createElement('div');
    strip.className = 'plexisum-selection-stats';
    strip.setAttribute('role', 'status');
    strip.setAttribute('aria-live', 'polite');
    strip.setAttribute('aria-atomic', 'true');

    const range = doc.createElement('span');
    range.className = 'psst-range';
    const count = doc.createElement('span');
    count.className = 'psst-count';
    const sum = doc.createElement('span');
    sum.className = 'psst-sum';
    const average = doc.createElement('span');
    average.className = 'psst-average';
    strip.append(range, count, sum, average);

    function update(stats, label = '') {
        // Selection drags and paint bursts call update() many times with the
        // same bounds and cell values. The strip is a pure function of the
        // values painted below, so skip the DOM writes when an identical
        // repaint finds the live-region spans still mounted. The key lives on
        // the element so a rebuilt surface cannot reuse it; detached spans
        // (an external clear) force a full repaint. formatStatNumber is still
        // read on every call so the bounded formatter memo keeps its hit rate.
        const sumNumber = formatStatNumber(stats.sum);
        const averageNumber = formatStatNumber(stats.average);
        const ariaLabel = `${label ? `${label}. ` : ''}${stats.count} cells selected. Sum ${formatStatNumber(stats.sum)}. Average ${formatStatNumber(stats.average)}.`;
        const signature = JSON.stringify([label, stats.count, sumNumber, averageNumber]);
        if (strip._statsStripKey === signature
            && strip.contains(range) && strip.contains(count)
            && strip.contains(sum) && strip.contains(average)) return;
        strip._statsStripKey = signature;
        if (!strip.contains(range)) strip.append(range, count, sum, average);
        range.textContent = label;
        count.textContent = `Count: ${stats.count}`;
        sum.textContent = `Sum: ${sumNumber}`;
        average.textContent = `Average: ${averageNumber}`;
        strip.setAttribute('aria-label', ariaLabel);
    }

    strip.update = update;
    Object.defineProperty(strip, 'ariaText', { get: () => strip.getAttribute('aria-label') });
    update({ count: 0, sum: 0, average: null });
    return strip;
}
