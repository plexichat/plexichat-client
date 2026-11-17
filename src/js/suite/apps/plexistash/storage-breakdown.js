/**
 * PlexiStash storage visualization: a category breakdown of used bytes.
 *
 * The quota endpoint is authoritative for totals; this module only lays out
 * the values it is given. It accepts several plausible backend envelope
 * shapes so a new field name does not silently hide the breakdown.
 */

export const STORAGE_CATEGORIES = Object.freeze([
    { key: 'files', label: 'Files', color: 'var(--accent-color, #4f8cff)' },
    { key: 'media', label: 'Media', color: 'var(--chart-2, #36b37e)' },
    { key: 'notes', label: 'Notes', color: 'var(--chart-3, #ffab00)' },
    { key: 'links', label: 'Links', color: 'var(--chart-4, #6554c0)' },
    { key: 'other', label: 'Other', color: 'var(--chart-5, #8993a4)' },
]);

const ALIASES = Object.freeze({
    item: 'files', items: 'files', document: 'files', documents: 'files',
    image: 'media', images: 'media', video: 'media', audio: 'media',
    note: 'notes', link: 'links', shortcut: 'links', archives: 'other',
});

function categoryKey(key) {
    const raw = String(key || '').toLowerCase();
    if (STORAGE_CATEGORIES.some((c) => c.key === raw)) return raw;
    return ALIASES[raw] || 'other';
}

function bytesOf(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, value);
    if (value && typeof value === 'object') {
        return bytesOf(value.bytes ?? value.size_bytes ?? value.used_bytes ?? value.total);
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

/**
 * Normalize a quota breakdown into ordered, bounded category rows.
 * @param {Object|Array} [raw]
 * @returns {Array<{key: string, label: string, bytes: number, color: string}>}
 */
export function normalizeStorageBreakdown(raw = {}) {
    const totals = new Map();
    if (Array.isArray(raw)) {
        for (const entry of raw) {
            if (!entry || typeof entry !== 'object') continue;
            const key = categoryKey(entry.category ?? entry.key ?? entry.name ?? entry.type);
            totals.set(key, (totals.get(key) || 0) + bytesOf(entry));
        }
    } else if (raw && typeof raw === 'object') {
        for (const [key, value] of Object.entries(raw)) {
            const mapped = categoryKey(key);
            totals.set(mapped, (totals.get(mapped) || 0) + bytesOf(value));
        }
    }
    return STORAGE_CATEGORIES
        .map((meta) => ({ ...meta, bytes: totals.get(meta.key) || 0 }))
        .filter((row) => row.bytes > 0);
}

/**
 * Convert category byte counts into percentages of the total, rounded so the
 * values sum to 100 (last row absorbs the rounding remainder).
 * @param {Array<{bytes: number}>} rows
 */
export function breakdownPercentages(rows = []) {
    const total = rows.reduce((sum, row) => sum + bytesOf(row.bytes), 0);
    if (total <= 0) return [];
    const percents = rows.map((row) => Math.round((bytesOf(row.bytes) / total) * 100));
    let drift = 100 - percents.reduce((sum, value) => sum + value, 0);
    for (let i = 0; i < percents.length && drift !== 0; i += 1) {
        const step = drift > 0 ? 1 : -1;
        if (percents[i] + step >= 0) {
            percents[i] += step;
            drift -= step;
        }
    }
    return percents;
}

/**
 * Render a stacked usage bar plus an accessible legend from quota data.
 * @param {{breakdown?: Object|Array, usedBytes?: number, formatBytes?: (n: number) => string}} options
 * @returns {HTMLElement|null} null when no category data is available
 */
export function renderStorageBreakdown({ breakdown, usedBytes, formatBytes } = {}) {
    const rows = normalizeStorageBreakdown(breakdown);
    if (!rows.length) return null;

    const total = rows.reduce((sum, row) => sum + row.bytes, 0);
    const denominator = Number(usedBytes) > 0 ? Number(usedBytes) : total;
    const percents = breakdownPercentages(rows);
    const fmt = typeof formatBytes === 'function' ? formatBytes : (n) => `${n} B`;

    const wrap = document.createElement('div');
    wrap.className = 'plexistash-storage-breakdown';

    const bar = document.createElement('div');
    bar.className = 'plexistash-storage-breakdown-bar';
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', `Storage by category: ${rows.map((row, i) => `${row.label} ${percents[i]}%`).join(', ')}`);
    rows.forEach((row, index) => {
        const segment = document.createElement('span');
        segment.className = 'plexistash-storage-breakdown-segment';
        segment.style.background = row.color;
        segment.style.width = `${denominator > 0 ? Math.min(100, (row.bytes / denominator) * 100) : 0}%`;
        segment.title = `${row.label}: ${fmt(row.bytes)}`;
        segment.dataset.category = row.key;
        if (index < rows.length - 1) segment.setAttribute('aria-hidden', 'true');
        bar.appendChild(segment);
    });
    wrap.appendChild(bar);

    const legend = document.createElement('ul');
    legend.className = 'plexistash-storage-breakdown-legend';
    rows.forEach((row, index) => {
        const entry = document.createElement('li');
        entry.className = 'plexistash-storage-breakdown-item';
        const swatch = document.createElement('span');
        swatch.className = 'plexistash-storage-breakdown-swatch';
        swatch.style.background = row.color;
        swatch.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = row.label;
        const value = document.createElement('span');
        value.className = 'plexistash-storage-breakdown-value';
        value.textContent = `${fmt(row.bytes)} · ${percents[index]}%`;
        entry.append(swatch, label, value);
        legend.appendChild(entry);
    });
    wrap.appendChild(legend);
    return wrap;
}
