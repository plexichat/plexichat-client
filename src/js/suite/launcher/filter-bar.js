// Launcher filter bar: owner, type, date, collection and pinned.
//
// Pure matching plus a small accessible control. Filters are applied on top of
// whatever the domain loader already fetched, so they stay instant and never
// widen the data the server is asked for.

export const FILTER_FIELDS = Object.freeze(['owner', 'type', 'date', 'collection', 'pinned']);
export const DATE_OPTIONS = Object.freeze(['any', 'today', 'week', 'month']);

/**
 * Bounded, read-only lookup of filter date windows.
 *
 * matchesDate() runs once per item in the launcher's domain list on every
 * filter render (`items.filter(item => matchesFilters(item, ...))`). The old
 * body rebuilt this three-entry map from a constant day length for every item,
 * even though neither the keys nor the spans ever vary. Build it once, lazily,
 * and share the frozen table; a build counter and reset seam make reuse
 * assertable without a DOM. No item data or user input is part of the table.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
let _dateWindows = null;
export const dateWindowStats = { builds: 0 };

export function getDateWindows() {
    if (_dateWindows === null) {
        _dateWindows = Object.freeze({
            today: DAY_MS,
            week: 7 * DAY_MS,
            month: 30 * DAY_MS,
        });
        dateWindowStats.builds += 1;
    }
    return _dateWindows;
}

/** Test/maintenance helper: drop the shared table and reset the counter. */
export function clearDateWindows() {
    _dateWindows = null;
    dateWindowStats.builds = 0;
}

/** Debounce window (ms) for the free-text owner filter input. */
export const OWNER_FILTER_DEBOUNCE_MS = 200;

/**
 * Coalesce rapid input events from a search-style filter field into a single
 * callback carrying the latest value. The launcher's owner field is wired to
 * onChange -> loadDomainHome(), so an un-coalesced keystroke fires a fresh set
 * of API requests; typing a short owner name used to issue several reloads.
 *
 * Scalar-friendly: `pending` is inspectable and `cancel()` drops a queued
 * callback when the bar is torn down.
 *
 * @param {(value: string) => void} callback
 * @param {number} [delay]
 * @returns {{schedule:(value:string)=>void, cancel:()=>void, pending:boolean}}
 */
export function createFilterInputDebouncer(callback, delay = OWNER_FILTER_DEBOUNCE_MS) {
    let timer = null;
    const wait = Math.max(0, Number(delay) || 0);
    return {
        schedule(value) {
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(() => {
                timer = null;
                callback(value);
            }, wait);
        },
        cancel() {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
        },
        get pending() { return timer !== null; },
    };
}

export function createFilterState() {
    return { owner: '', type: '', date: 'any', collection: '', pinned: false };
}

/** Coerce arbitrary values to a bounded, renderable filter state. */
export function normalizeFilters(input = {}) {
    const source = input && typeof input === 'object' ? input : {};
    return {
        owner: String(source.owner || ''),
        type: String(source.type || ''),
        date: DATE_OPTIONS.includes(source.date) ? source.date : 'any',
        collection: String(source.collection || ''),
        pinned: Boolean(source.pinned),
    };
}

export function hasActiveFilters(filters = {}) {
    const f = normalizeFilters(filters);
    return Boolean(f.owner || f.type || f.collection || f.pinned || f.date !== 'any');
}

/** Number of active predicates, used for the filter feedback indicator. */
export function activeFilterCount(filters = {}) {
    const f = normalizeFilters(filters);
    let count = 0;
    if (f.owner) count += 1;
    if (f.type) count += 1;
    if (f.collection) count += 1;
    if (f.pinned) count += 1;
    if (f.date !== 'any') count += 1;
    return count;
}

function itemTime(item) {
    const raw = item?.updated_at ?? item?.updatedAt ?? item?.created_at ?? item?.createdAt ?? 0;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : 0;
}

function matchesDate(item, range, now = Date.now()) {
    if (range === 'any') return true;
    const time = itemTime(item);
    if (!time) return false;
    const span = getDateWindows()[range];
    return span ? (now - time) <= span : true;
}

function ownerOf(item) {
    return String(
        item?.owner_id ?? item?.ownerId ?? item?.owner
        ?? item?.owner_name ?? item?.ownerName ?? '',
    ).toLowerCase();
}

/**
 * True when an item satisfies every active filter. Empty/inactive fields match
 * everything, so a default filter state is a no-op on the list.
 */
export function matchesFilters(item, filters = {}, now = Date.now()) {
    const f = normalizeFilters(filters);
    if (!item || typeof item !== 'object') return false;
    if (f.owner && !ownerOf(item).includes(f.owner.toLowerCase())) return false;
    if (f.type) {
        const type = String(item.item_type ?? item.type ?? '').toLowerCase();
        if (type !== f.type.toLowerCase()) return false;
    }
    if (f.collection) {
        const collection = String(item.collection_id ?? item.collectionId ?? '').toLowerCase();
        if (collection !== f.collection.toLowerCase()) return false;
    }
    if (f.pinned && !item.pinned) return false;
    if (!matchesDate(item, f.date, now)) return false;
    return true;
}

// Filter state is kept per app in-memory; a fresh list render reuses it.
const byApp = new Map();

export function getFilters(appId = 'plexistash') {
    return byApp.get(appId) || createFilterState();
}

export function setFilters(appId, filters) {
    byApp.set(appId, normalizeFilters(filters));
    return getFilters(appId);
}

function labeledSelect(label, options, value, onChange) {
    const wrap = document.createElement('label');
    wrap.className = 'plexisuite-filter-field';
    const title = document.createElement('span');
    title.textContent = label;
    wrap.appendChild(title);
    const select = document.createElement('select');
    for (const option of options) {
        const el = document.createElement('option');
        el.value = String(option.value);
        el.textContent = option.label;
        if (String(option.value) === String(value)) el.selected = true;
        select.appendChild(el);
    }
    select.value = String(value);
    select.addEventListener('change', () => onChange(select.value));
    wrap.appendChild(select);
    return wrap;
}

/**
 * Render the filter bar. Every change produces a full normalized state object
 * so callers can persist/apply it without re-reading individual controls.
 *
 * @param {{filters?: Object, collections?: Array, onChange?: (filters: Object) => void}} [options]
 * @returns {HTMLElement}
 */
export function renderFilterBar({ filters, collections = [], onChange } = {}) {
    // Keep the latest emitted state instead of closing over the render-time
    // snapshot: two controls can change before the caller re-renders, and the
    // debounced owner edit may land after a later select/checkbox change. Each
    // of those used to emit `{ ...snapshot, patch }` and revert the other.
    let latest = normalizeFilters(filters);
    const current = latest;
    let flushPendingOwner = () => {};
    const root = document.createElement('div');
    root.className = 'plexisuite-filter-bar';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Filter items');

    const emit = (patch) => {
        latest = normalizeFilters({ ...latest, ...patch });
        onChange?.(latest);
    };
    // Synchronous controls commit immediately. Fold a queued owner edit into
    // the state first so it is neither lost nor able to clobber this change.
    const commit = (patch) => {
        flushPendingOwner();
        emit(patch);
    };

    const owner = document.createElement('label');
    owner.className = 'plexisuite-filter-field';
    const ownerTitle = document.createElement('span');
    ownerTitle.textContent = 'Owner';
    const ownerInput = document.createElement('input');
    ownerInput.type = 'search';
    // Give the search input its own programmatic accessible name. A wrapping
    // <label> is only a visual association here; an explicit aria-label keeps
    // the field announced as "Filter by owner" when it receives focus.
    ownerInput.setAttribute('aria-label', 'Filter by owner');
    ownerInput.placeholder = 'Any owner';
    ownerInput.value = current.owner;
    // The owner field is a search input: debounce its onChange so the
    // launcher does not re-fetch the whole domain list on every keystroke.
    const ownerDebouncer = createFilterInputDebouncer((value) => emit({ owner: value }));
    ownerInput.addEventListener('input', () => ownerDebouncer.schedule(ownerInput.value));
    flushPendingOwner = () => {
        if (!ownerDebouncer.pending) return;
        ownerDebouncer.cancel();
        latest = normalizeFilters({ ...latest, owner: ownerInput.value });
    };
    root.cancelPendingFilterInput = () => ownerDebouncer.cancel();
    owner.append(ownerTitle, ownerInput);
    root.appendChild(owner);

    root.appendChild(labeledSelect('Type', [
        { value: '', label: 'Any type' },
        { value: 'file', label: 'File' },
        { value: 'note', label: 'Note' },
        { value: 'link', label: 'Link' },
    ], current.type, (value) => commit({ type: value })));

    root.appendChild(labeledSelect('Date', [
        { value: 'any', label: 'Any time' },
        { value: 'today', label: 'Today' },
        { value: 'week', label: 'This week' },
        { value: 'month', label: 'This month' },
    ], current.date, (value) => commit({ date: value })));

    const collectionOptions = [{ value: '', label: 'Any collection' }];
    if (Array.isArray(collections)) {
        for (const collection of collections) {
            collectionOptions.push({ value: String(collection.id), label: collection.name || 'Untitled' });
        }
    }
    root.appendChild(labeledSelect('Collection', collectionOptions, current.collection,
        (value) => commit({ collection: value })));

    const pinnedLabel = document.createElement('label');
    pinnedLabel.className = 'plexisuite-filter-field plexisuite-filter-pinned';
    const pinned = document.createElement('input');
    pinned.type = 'checkbox';
    pinned.checked = current.pinned;
    pinned.addEventListener('change', () => commit({ pinned: pinned.checked }));
    pinnedLabel.append(pinned, document.createTextNode(' Pinned only'));
    root.appendChild(pinnedLabel);

    // Feedback: tell the user filters are narrowing the list and offer a single
    // action to reset all five controls instead of hunting each one down.
    const activeCount = activeFilterCount(current);
    const feedback = document.createElement('div');
    feedback.className = 'plexisuite-filter-feedback';
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');

    const indicator = document.createElement('span');
    indicator.className = 'plexisuite-filter-active-count';
    indicator.textContent = activeCount
        ? `${activeCount} filter${activeCount === 1 ? '' : 's'} active`
        : 'No filters applied';
    feedback.appendChild(indicator);

    if (activeCount > 0) {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'btn btn-link btn-sm plexisuite-filter-clear';
        clear.textContent = 'Clear filters';
        clear.addEventListener('click', () => {
            ownerInput.value = '';
            commit(createFilterState());
        });
        feedback.appendChild(clear);
    }
    root.appendChild(feedback);

    return root;
}
