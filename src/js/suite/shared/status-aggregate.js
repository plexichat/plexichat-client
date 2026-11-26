/**
 * Aggregated suite-wide status.
 *
 * Apps report independent save / sync / connectivity / error states. This
 * module collapses those into one primary status so assistive technology
 * hears a single, priority-ordered announcement instead of a flood of
 * per-app updates. Polite changes go through one live region; escalations
 * (offline / error) go to the assertive region instead. A status is never
 * written to both, which would make screen readers announce it twice.
 */

/** Higher rank wins when several apps report at once. */
export const STATUS_RANK = Object.freeze({
    idle: 0,
    saved: 1,
    synced: 1,
    online: 1,
    saving: 2,
    pending: 2,
    syncing: 3,
    offline: 4,
    error: 5,
});

export function statusRank(kind) {
    return STATUS_RANK[String(kind || 'idle').toLowerCase()] ?? 0;
}

/** Coerce arbitrary caller input into a clean status record. */
export function normalizeStatus(input = {}) {
    const kind = String(input?.kind || 'idle').toLowerCase();
    return {
        kind: STATUS_RANK[kind] === undefined ? 'idle' : kind,
        message: String(input?.message || '').trim(),
        rank: statusRank(kind),
        at: Number(input?.at) || 0,
    };
}

/**
 * Reduce a map/object of source statuses to the single status to announce.
 *
 * @param {Map|object} entries id -> status record
 * @returns {{kind: string, message: string, rank: number, sources: string[]}}
 */
export function aggregateStatuses(entries) {
    const pairs = entries instanceof Map ? [...entries.entries()] : Object.entries(entries || {});
    let best = normalizeStatus({ kind: 'idle', message: 'All apps up to date' });
    let sourceIds = [];
    let sequence = 0;
    for (const [id, raw] of pairs) {
        const status = normalizeStatus(raw);
        sequence += 1;
        const candidate = { ...status, at: status.at || sequence };
        const better = candidate.rank > best.rank
            || (candidate.rank === best.rank && candidate.at > best.at);
        if (better) {
            best = { ...candidate };
            sourceIds = [String(id)];
        } else if (candidate.rank === best.rank && best.rank > 0) {
            sourceIds.push(String(id));
        }
    }
    let message = best.message || (best.kind === 'idle' ? 'All apps up to date' : best.kind);
    if (sourceIds.length > 1) message = `${message} (${sourceIds.length} apps)`;
    return {
        kind: best.kind,
        message,
        rank: best.rank,
        sources: sourceIds,
    };
}

function ensureRegion(doc, id, live) {
    let region = doc.getElementById?.(id);
    if (region) return region;
    if (!doc.body) return null;
    region = doc.createElement('div');
    region.id = id;
    region.className = 'suite-sr-only';
    region.setAttribute('role', live === 'assertive' ? 'alert' : 'status');
    region.setAttribute('aria-live', live);
    region.setAttribute('aria-atomic', 'true');
    doc.body.appendChild(region);
    return region;
}

function write(region, text) {
    if (!region) return;
    if (region.textContent === text) return;
    // Clear first so identical consecutive messages still mutate the DOM.
    region.textContent = '';
    region.textContent = text;
}

/**
 * @param {{doc?: Document, politeId?: string, assertiveId?: string,
 *   chip?: HTMLElement, listen?: boolean}} options
 */
export function createAggregatedStatusRegion({
    doc = typeof document !== 'undefined' ? document : null,
    politeId = 'suite-status-polite',
    assertiveId = 'suite-status-assertive',
    chip = null,
    listen = true,
} = {}) {
    const sources = new Map();
    const polite = doc ? ensureRegion(doc, politeId, 'polite') : null;
    const assertive = doc ? ensureRegion(doc, assertiveId, 'assertive') : null;
    let sequence = 0;

    // The visible chip is a mirror for sighted users only. The shell used to
    // give it role=status/aria-live=polite, so every aggregate message was
    // spoken twice (once by the chip, once by the polite region) and an
    // escalation stayed audible in the chip after the polite region was
    // cleared. Announcements belong exclusively to the regions above.
    if (chip) {
        chip.removeAttribute('role');
        chip.removeAttribute('aria-live');
        chip.removeAttribute('aria-atomic');
    }

    const render = () => {
        const aggregate = aggregateStatuses(sources);
        // Announce each status through exactly one live region. An escalation
        // (offline / error) used to be written to the polite region *and* the
        // assertive one, so assistive tech spoke the same failure twice: once
        // as a queued polite update and once as an interrupting alert. Keep
        // the polite region empty while the assertive one owns the message.
        const escalated = aggregate.rank >= STATUS_RANK.offline;
        write(polite, escalated ? '' : aggregate.message);
        write(assertive, escalated ? aggregate.message : '');
        if (chip) {
            chip.textContent = aggregate.message;
            chip.dataset.status = aggregate.kind;
            chip.classList.toggle('hidden', aggregate.kind === 'idle');
        }
        return aggregate;
    };

    const set = (id, status) => {
        if (!id) return null;
        sequence += 1;
        const record = normalizeStatus(status);
        sources.set(String(id), { ...record, at: record.at || sequence });
        return render();
    };

    const clear = (id) => {
        if (!sources.delete(String(id))) return null;
        return render();
    };

    const setOnline = (online) => set('connectivity', {
        kind: online ? 'online' : 'offline',
        message: online ? 'Back online' : 'You are offline',
    });

    const onSuiteStatus = (event) => {
        const detail = event?.detail;
        if (!detail) return;
        set(detail.id || 'app', detail);
    };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);

    if (listen && doc?.defaultView) {
        const win = doc.defaultView;
        win.addEventListener('suitestatus', onSuiteStatus);
        win.addEventListener('online', onOnline);
        win.addEventListener('offline', onOffline);
    }

    return {
        set,
        clear,
        setOnline,
        snapshot: () => aggregateStatuses(sources),
        render,
        destroy() {
            sources.clear();
            if (listen && doc?.defaultView) {
                const win = doc.defaultView;
                win.removeEventListener('suitestatus', onSuiteStatus);
                win.removeEventListener('online', onOnline);
                win.removeEventListener('offline', onOffline);
            }
        },
    };
}
