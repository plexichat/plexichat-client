/**
 * Message search modal.
 *
 * Extracted from message-ui.js so the render core and the search surface can
 * be read and tested separately. `installMessageSearchUi(api)` installs the
 * methods on the same object message-ui.js exposes as `window.MessageUI`, so
 * every call site is unchanged.
 */

import { createDebounceGate } from '../../suite/shared/search.js';
import { showElementLoading, hideElementLoading } from '../../ui/dom-loading.js';
import { escapeAttribute, escapeHtml, setSafeInnerHtml } from './message-sanitize.js';
import { announceSearchResults, clearSearchResultsStatus, syncSearchResultsOwner } from './search-live-status.js';
import { createRovingFocus } from '../../suite/shared/roving-tabindex.js';
import { captureResultFocus, parkFocusOnField, restoreResultFocus } from './search-focus-retention.js';
import { setScopePressed } from './search-scope-aria.js';
import { applyScopeRovingTabindex } from './search-scope-tabindex.js';

/**
 * Hard ceiling on how many search-result rows a single render may mount.
 *
 * The search API already pages at 25 rows, but `renderSearchResults` is a
 * globally reachable sink fed by a *server-controlled* array: the legacy
 * per-channel fallback returns the response body verbatim, and any caller can
 * invoke the renderer directly. Without a client-side bound, an oversized or
 * hostile response built one DOM node (plus two listeners) per entry, which is
 * a main-thread DoS. Slicing here keeps the work proportional to a fixed cap
 * and never changes a normally-sized result page.
 */
const MAX_SEARCH_RESULTS = 25;

/** Localizable status copy for the message-search results surface. */
const SEARCH_ERROR_MESSAGE = 'Search is unavailable. Please try again.';

/** Query-syntax filters the backend understands (see the modal's hint strip). */
const SEARCH_FILTER_TOKEN = /(?:^|\s)(?:from|in|has|before|after|mentions):\S/i;

/**
 * Zero-results state for the message search.
 *
 * The old state painted one bare line, "No messages found.", which could not
 * tell an empty channel/server apart from a query (or a set of from:/in:/has:
 * filters) that was simply too narrow, echoed nothing back, and offered no way
 * out. Echo the query, distinguish the filtered case, and give the user the
 * clear action. With no readable query (direct callers, tests) keep the plain
 * state unchanged.
 *
 * `searchedQuery` is the query the settled page belongs to. Reading the live
 * field instead would label a slow response with text typed after it left:
 * search "alpha", keep typing to "beta", alpha settles empty -> the state
 * claimed "No messages found for beta" although beta was never searched.
 * Direct callers that pass no query keep the old read-the-field behaviour.
 */
function renderSearchEmptyState(container, searchedQuery) {
    const input = document.getElementById("search-input");
    const rawQuery = searchedQuery == null ? input?.value : searchedQuery;
    const query = String(rawQuery ?? '').trim();
    if (!query) {
        container.innerHTML = '<div class="empty-state"><p>No messages found.</p></div>';
        return;
    }
    const filtered = SEARCH_FILTER_TOKEN.test(query);
    const message = filtered
        ? 'No messages match these filters.'
        : `No messages found for “${query}”.`;
    const hint = filtered
        ? 'Remove a filter (from:, in:, has:, before:) or widen the scope.'
        : 'Try a shorter phrase or a wider scope.';
    container.innerHTML = `<div class="empty-state search-empty-state"><p>${escapeHtml(message)}</p><p class="search-empty-hint">${escapeHtml(hint)}</p><button type="button" class="btn btn-secondary btn-sm" data-search-empty-clear>Clear search</button></div>`;
    container.querySelector('[data-search-empty-clear]')?.addEventListener('click', () => {
        if (input) input.value = '';
        const clearBtn = document.getElementById("search-clear");
        // The modal's own clear path also resets the debounce gates and the
        // search generation, so reuse it whenever it is present.
        if (clearBtn && !clearBtn.hidden) {
            clearBtn.click();
        } else if (input) {
            const EventCtor = input.ownerDocument?.defaultView?.Event;
            if (EventCtor) input.dispatchEvent(new EventCtor('input', { bubbles: true }));
        }
        // The action lives inside the container the reset replaces; without
        // this, activating it would drop focus on <body>.
        input?.focus?.();
    });
}

/**
 * Monotonic claim counter for the shared search modal. Module-scoped so it
 * survives closing/reopening the modal and same-tab account switches: every
 * open invalidates searches still in flight from the previous open.
 */
let searchGeneration = 0;

/**
 * Applied scope of the shared search modal. Module-scoped (not per-open) so the
 * scope click handler, `updateResults()` and the reopen reset all read and
 * write the SAME value even though the modal element is built only on the
 * first open and its handlers survive every later open.
 */
let searchActiveScope = "channel";

/**
 * One-shot snapshot of the search context at the moment a result is opened.
 * Opening a result hides the modal; without this, the next
 * `showSearchModal()` reset blanked the query, forced the scope back to
 * "channel", wiped the rows, and dropped the list scroll -- returning to
 * the search meant retyping and re-scrolling. `openResult` captures
 * {account, query, scope, scrollTop}; the next open restores and consumes
 * it. A plain close/reopen (via the X button or overlay) never sets it, so
 * the deliberate fresh-open reset is unchanged. The account is part of the
 * snapshot so a same-tab account switch can never replay the previous
 * account's query or rows.
 */
let searchReturnSnapshot = null;

function currentSearchAccountId() {
    const id = globalThis.window?.AppState?.currentUser?.id
        ?? globalThis.window?.AppState?.currentUser?.user_id;
    return id == null ? '' : String(id);
}

export { MAX_SEARCH_RESULTS };

export function installMessageSearchUi(api) {
    Object.assign(api, {
        showSearchModal() {
            let modal = document.getElementById("search-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "search-modal";
                modal.className = "modal hidden";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content search-modal-content"><div class="modal-header modal-header-has-close"><h2>Search Messages</h2><span id="search-backend-badge" class="search-backend-badge" title="Search backend"></span><button class="close-btn" data-close aria-label="Close message search dialog" title="Close message search dialog">&times;</button></div><div class="search-container"><div class="search-scope"><button class="scope-btn active" data-scope="channel" aria-pressed="true">This channel</button><button class="scope-btn" data-scope="server" aria-pressed="false">This server</button><button class="scope-btn" data-scope="global" aria-pressed="false">Everywhere</button></div><div class="form-group search-input-group"><input type="text" id="search-input" aria-label="Search messages" role="combobox" aria-autocomplete="list" aria-controls="search-suggestions" aria-expanded="false" placeholder='Search messages... (try: from:alice has:image "exact phrase")' autocomplete="off"><button type="button" id="search-clear" class="icon-btn search-clear" aria-label="Clear message search" title="Clear search" hidden>&times;</button><div id="search-suggestions" class="search-suggestions hidden" role="listbox" aria-label="Search suggestions"></div></div><div class="search-hint">Filters: <code>from:user</code> <code>in:#channel</code> <code>has:image</code> <code>before:2024-01-01</code> <code>mentions:me</code></div><div class="saved-searches" id="saved-searches"><div class="saved-searches-header"><span id="saved-searches-title" class="saved-searches-title">Saved searches</span><button type="button" id="search-save" class="saved-search-save" hidden>Save search</button></div><div id="saved-searches-list" class="saved-searches-list" role="group" aria-labelledby="saved-searches-title"></div><div id="saved-searches-status" class="saved-searches-status" role="status" aria-live="polite"></div></div><div id="search-health-note" class="search-health-note hidden" role="status" aria-live="polite"></div><div class="search-results" id="search-results"></div></div></div>`;
                document.body.appendChild(modal);
                applyScopeRovingTabindex(modal.querySelectorAll('.scope-btn'), searchActiveScope);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
                // Shared debounce gates (suite/shared/search.js): one for the
                // server search, one for suggestions. A sequence counter per
                // gate discards superseded waits (cancel() resolves them early).
                const resultsGate = createDebounceGate();
                const suggGate = createDebounceGate();
                let resultsWaitSeq = 0;
                let suggWaitSeq = 0;
                // Debouncing collapses keystrokes, but it cannot stop a request
                // that already left. Each submitted search claims a generation;
                // a response that lands after a newer claim is dropped instead
                // of repainting the result list with a stale query. The account
                // id is part of the claim because this modal (and its closure)
                // is reused across same-tab account switches: a response from
                // the previous account must never paint into the new one.
                const searchAccount = () => {
                    const id = window.AppState?.currentUser?.id ?? window.AppState?.currentUser?.user_id;
                    return id == null ? '' : String(id);
                };
                const input = modal.querySelector("#search-input");
                const suggEl = modal.querySelector("#search-suggestions");
                // The suggestion strip is the search combobox's popup listbox.
                // Keep aria-expanded in lockstep with visibility on every
                // show/hide path so assistive tech never sees an "expanded"
                // combobox pointing at a hidden listbox (or vice versa).
                const setSearchSuggestionsExpanded = (open) => {
                    // Collapsing hides the strip (display:none); an option
                    // holding focus would be hidden with it and focus dumped
                    // on <body>. Every collapse path (search landing,
                    // error, empty-query suggestions, pick, clear) funnels
                    // through here, so park on the owning search field
                    // before hiding whenever focus is inside the strip.
                    // Focus outside the strip is never touched. The blur
                    // timer stands down on its own when focus is inside.
                    if (!open && suggEl.contains(document.activeElement)) {
                        input.focus?.();
                    }
                    input.setAttribute('aria-expanded', open ? 'true' : 'false');
                    suggEl.classList.toggle('hidden', !open);
                };
                modal.querySelectorAll(".scope-btn").forEach(btn => btn.addEventListener("click", () => {
                    modal.querySelectorAll(".scope-btn").forEach(b => {
                        b.classList.remove("active");
                        setScopePressed(b, false);
                    });
                    btn.classList.add("active");
                    setScopePressed(btn, true);
                    searchActiveScope = btn.dataset.scope;
                    applyScopeRovingTabindex(modal.querySelectorAll('.scope-btn'), searchActiveScope);
                    if (input.value.trim().length >= 2) updateResults();
                }));
                const renderSuggestions = (items) => {
                    // Rebuilding the strip replaces every option node, so an
                    // option holding focus would be detached and keyboard
                    // focus dumped on <body>. Capture the focused
                    // suggestion's stable value first and restore it below;
                    // focus outside the strip is never touched or stolen.
                    const activeEl = document.activeElement;
                    const focusedSugg = (activeEl && activeEl !== suggEl && suggEl.contains(activeEl))
                        ? (activeEl.dataset?.sugg ?? null)
                        : null;
                    const hadStripFocus = focusedSugg !== null;
                    if (!items || items.length === 0) {
                        setSearchSuggestionsExpanded(false);
                        suggEl.innerHTML = "";
                        if (hadStripFocus) input.focus?.();
                        return;
                    }
                    const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
                    // Each hint is an option of the combobox's listbox with an
                    // explicit selected state, so a screen reader can enumerate
                    // the active suggestions instead of seeing anonymous buttons.
                    setSafeInnerHtml(suggEl, items.map(s => `<button type="button" class="sugg-item" role="option" data-sugg="${escAttr(String(s ?? ''))}">${escapeHtml(String(s ?? ''))}</button>`).join(""));
                    setSearchSuggestionsExpanded(true);
                    suggEl.querySelectorAll(".sugg-item").forEach(b => {
                        // aria-selected is applied after the sanitized render
                        // (the message HTML allowlist has no use for it), the
                        // same way the search-result options expose their state.
                        b.setAttribute('aria-selected', 'false');
                        b.addEventListener("click", () => {
                            // Picking collapses the strip around the clicked
                            // option; if that option held focus, hand focus
                            // back to the combobox search field that owns
                            // the listbox instead of stranding it on the
                            // now-hidden option. An unfocused pick (e.g. the
                            // user was on a scope button) steals nothing.
                            const hadFocus = document.activeElement === b;
                            input.value = b.dataset.sugg;
                            setSearchSuggestionsExpanded(false);
                            updateResults();
                            if (hadFocus) input.focus?.();
                        });
                    });
                    if (hadStripFocus) {
                        const restored = [...suggEl.querySelectorAll(".sugg-item")]
                            .find((b) => b.dataset.sugg === focusedSugg);
                        if (restored) {
                            restored.focus?.();
                        } else {
                            input.focus?.();
                        }
                    }
                };
                const updateSuggestions = async (seq = suggWaitSeq) => {
                    const q = input.value;
                    if (!q || q.length < 1) { setSearchSuggestionsExpanded(false); return; }
                    // Keystrokes and clears claim a new suggWaitSeq. A response
                    // that lands after a newer claim describes a query the user
                    // already replaced, so it must never repaint the strip (or
                    // re-expand the combobox) -- same fencing as updateResults.
                    const isCurrent = () => seq === suggWaitSeq && input.value === q;
                    if (typeof PlexiAPI.getSearchSuggestions === "function") {
                        try {
                            const res = await PlexiAPI.getSearchSuggestions(q, 6);
                            if (!isCurrent()) return;
                            const list = res?.suggestions || res?.results || (Array.isArray(res) ? res : []);
                            renderSuggestions(list);
                        } catch {}
                    }
                    if (!isCurrent()) return;
                    // Fallback: local filter hints based on prefix
                    if (suggEl.classList.contains("hidden") && q.endsWith(":")) {
                        renderSuggestions(["from:", "has:image", "has:file", "before:", "after:", "in:", "mentions:"]);
                    }
                };
                const updateResults = async () => {
                    const query = input.value.trim();
                    const gen = ++searchGeneration;
                    const account = searchAccount();
                    const isCurrent = () => gen === searchGeneration && account === searchAccount();
                    // The spinner wipe below detaches a focused row, so capture
                    // it and park focus on the field that owns the listbox.
                    const focusBeforeSearch = captureResultFocus(container);
                    if (focusBeforeSearch) parkFocusOnField(input);
                    if (query.length < 2) {
                        hideElementLoading(container);
                        // The longer query may have left both a result count in
                        // the polite live region and aria-busy on the container.
                        // Its response is fenced by `gen`, so it will never
                        // reach the success/error branches that clear them --
                        // clear both here or assistive tech keeps announcing a
                        // count / busy state for a query that is no longer run.
                        container.removeAttribute('aria-busy');
                        container.innerHTML = '<div class="empty-state"><p>Type at least 2 characters to search</p></div>';
                        clearSearchResultsStatus();
                        return;
                    }
                    // Shared loader (localizable copy via ui/loading.js) replaces
                    // the previous query's rows immediately, so stale results are
                    // never left on screen while this request is in flight.
                    container.setAttribute('aria-busy', 'true');
                    showElementLoading(container, 'Searching messages...');
                    const opts = {};
                    if (searchActiveScope === "channel" && window.AppState?.currentChannel?.id) opts.channelId = window.AppState.currentChannel.id;
                    else if (searchActiveScope === "server" && window.AppState?.currentServer?.id) opts.serverId = window.AppState.currentServer.id;
                    else if (searchActiveScope === "global") opts.global = true;
                    try {
                        const results = await window.searchMessages(query, opts);
                        if (!isCurrent()) return;
                        hideElementLoading(container);
                        container.setAttribute('aria-busy', 'false');
                        this.renderSearchResults(results, query);
                        // Only while focus is still parked on the field: focus
                        // the user moved elsewhere during the flight is theirs.
                        if (focusBeforeSearch && document.activeElement === input) {
                            restoreResultFocus(container, focusBeforeSearch);
                        }
                        setSearchSuggestionsExpanded(false);
                    } catch {
                        if (!isCurrent()) return;
                        hideElementLoading(container);
                        container.setAttribute('aria-busy', 'false');
                        setSafeInnerHtml(container, `<div class="empty-state search-error-state"><p>${escapeHtml(SEARCH_ERROR_MESSAGE)}</p></div>`);
                        // No result count to announce on failure; drop any
                        // stale count so it is never read out with the error.
                        clearSearchResultsStatus();
                        setSearchSuggestionsExpanded(false);
                    }
                };
                const container = modal.querySelector("#search-results");
                const clearBtn = modal.querySelector("#search-clear");
                // One clear path for the X button and Escape: blank the input,
                // cancel BOTH debounced gates and invalidate their queued
                // callbacks, then bump the generation so a request that already
                // left cannot repaint after the clear. The empty state is drawn
                // synchronously so no stale rows can flash back. The active
                // scope button and AppState account/channel/server are never
                // touched -- clearing a query is not a scope change.
                const clearSearch = () => {
                    resultsGate.cancel();
                    suggGate.cancel();
                    resultsWaitSeq += 1;
                    suggWaitSeq += 1;
                    searchGeneration += 1;
                    input.value = "";
                    setSearchSuggestionsExpanded(false);
                    suggEl.innerHTML = "";
                    if (clearBtn) clearBtn.hidden = true;
                    hideElementLoading(container);
                    container.removeAttribute("aria-busy");
                    container.innerHTML = '<div class="empty-state"><p>Type at least 2 characters to search</p></div>';
                    clearSearchResultsStatus();
                    syncSaveSearchButton();
                    input.focus();
                };
                // --- Saved searches ---------------------------------------
                // Per-user saved queries live on the backend
                // (/search/saved-searches). The tray lists them inside the
                // modal so a query can be re-run or deleted in place, with no
                // page reload. The scope is part of the entry because "this
                // channel" and "everywhere" mean different things for the
                // same text. Bare PlexiAPI is the app-wide facade; tests and
                // embeds may provide only part of it, hence the guards.
                let savedSearchItems = [];
                let savedSearchLoadToken = 0;
                // Account whose rows the tray currently shows. The modal (and
                // this closure) is reused across same-tab account switches, so
                // a load for a different account must drop the previous
                // account's entries before it awaits.
                let savedSearchOwner = null;
                // The tray's list request is async. Until it settles the tray
                // must not claim "No saved searches yet." -- and a failed
                // request must never claim it either. That false empty line
                // reads as "this account has none" while the real answer is
                // still unknown, the same failure/emptiness conflation the
                // other list surfaces avoid. 'idle' exists only before the
                // first request, which starts on the same tick as creation.
                let savedSearchLoadState = 'idle';
                const savedSearchListEl = modal.querySelector('#saved-searches-list');
                const savedSearchStatusEl = modal.querySelector('#saved-searches-status');
                const saveSearchBtn = modal.querySelector('#search-save');
                // Localizable copy for this surface (same convention as
                // SEARCH_ERROR_MESSAGE above).
                const SAVED_SEARCH_COPY = {
                    loading: 'Loading saved searches…',
                    empty: 'No saved searches yet. Run a search, then use Save search to keep it here.',
                    loadError: 'Could not load saved searches.',
                    saveError: 'Could not save this search.',
                    deleteError: 'Could not delete that saved search.',
                    saved: 'Search saved.',
                    deleted: 'Saved search deleted.',
                };
                const SAVED_SEARCH_SCOPES = ['channel', 'server', 'global'];
                const savedSearchApi = () => (
                    typeof PlexiAPI !== 'undefined' ? PlexiAPI : undefined
                );
                const savedSearchScope = (scope) => (
                    SAVED_SEARCH_SCOPES.includes(scope) ? scope : 'global'
                );
                const setSavedSearchStatus = (text) => {
                    if (savedSearchStatusEl) savedSearchStatusEl.textContent = text || '';
                };
                const renderSavedSearches = () => {
                    if (!savedSearchListEl) return;
                    // Replacing the tray DOM destroys whichever run/delete
                    // button had focus, dropping a keyboard user onto <body>
                    // and restarting tab order from the top of the page. The
                    // tray re-renders on every async load (each modal open
                    // re-reads the list), so capture the focused entry and
                    // control here -- the one path every render goes through
                    // -- and restore it on the re-rendered row: the same
                    // entry id if it survived, else the row that took its
                    // place (clamped), else the save action / search input.
                    // Focus outside the tray is never touched or stolen.
                    const activeEl = document.activeElement;
                    const focusedItem = (activeEl && savedSearchListEl.contains(activeEl))
                        ? activeEl.closest?.('.saved-search-item')
                        : null;
                    const focusedId = focusedItem?.dataset?.savedSearchId ?? null;
                    const focusedIndex = focusedItem
                        ? [...savedSearchListEl.querySelectorAll('.saved-search-item')].indexOf(focusedItem)
                        : -1;
                    const focusedControl = activeEl?.classList?.contains('saved-search-delete')
                        ? '.saved-search-delete'
                        : '.saved-search-run';
                    if (savedSearchItems.length === 0) {
                        if (savedSearchLoadState === 'error') {
                            // A failed load is not an empty account: name the
                            // failure and keep a way back instead of the
                            // misleading empty line.
                            setSafeInnerHtml(
                                savedSearchListEl,
                                `<div class="saved-searches-empty saved-searches-empty-error"><p>${escapeHtml(SAVED_SEARCH_COPY.loadError)}</p><button type="button" class="btn btn-secondary btn-sm saved-searches-retry" aria-label="Retry loading saved searches">Retry</button></div>`,
                            );
                            savedSearchListEl.querySelector('.saved-searches-retry')?.addEventListener('click', () => {
                                // The retry button is replaced by the next
                                // render, so park focus on whatever survives:
                                // a loaded entry, a fresh retry, or the input.
                                void loadSavedSearches().then(() => {
                                    const next = savedSearchListEl.querySelector('.saved-search-run')
                                        || savedSearchListEl.querySelector('.saved-searches-retry')
                                        || (saveSearchBtn && !saveSearchBtn.hidden ? saveSearchBtn : input);
                                    next?.focus?.();
                                });
                            });
                        } else if (savedSearchLoadState === 'ready') {
                            setSafeInnerHtml(
                                savedSearchListEl,
                                `<p class="saved-searches-empty">${escapeHtml(SAVED_SEARCH_COPY.empty)}</p>`,
                            );
                        } else {
                            // idle/loading: honest placeholder, never painted
                            // as a settled result.
                            setSafeInnerHtml(
                                savedSearchListEl,
                                `<p class="saved-searches-empty saved-searches-loading" aria-busy="true">${escapeHtml(SAVED_SEARCH_COPY.loading)}</p>`,
                            );
                        }
                    } else {
                        setSafeInnerHtml(savedSearchListEl, savedSearchItems.map((item) => {
                            const id = escapeAttribute(String(item.id ?? ''));
                            const name = escapeHtml(String(item.name ?? ''));
                            const scope = savedSearchScope(item.scope);
                            return `<div class="saved-search-item" data-saved-search-id="${id}"><button type="button" class="saved-search-run" title="Run saved search"><span class="saved-search-name">${name}</span><span class="saved-search-scope">${escapeHtml(scope)}</span></button><button type="button" class="saved-search-delete" aria-label="Delete saved search ${name}" title="Delete saved search">&times;</button></div>`;
                        }).join(''));
                    }
                    if (!focusedItem) return;
                    const renderedRows = [...savedSearchListEl.querySelectorAll('.saved-search-item')];
                    const restoredRow = renderedRows.find(
                        (row) => row.dataset.savedSearchId === focusedId,
                    ) || renderedRows[Math.min(Math.max(focusedIndex, 0), renderedRows.length - 1)];
                    const restoredControl = restoredRow?.querySelector(focusedControl)
                        || restoredRow?.querySelector('.saved-search-run');
                    if (restoredControl) {
                        restoredControl.focus();
                    } else if (saveSearchBtn && !saveSearchBtn.hidden) {
                        saveSearchBtn.focus();
                    } else {
                        input.focus();
                    }
                };
                const loadSavedSearches = async () => {
                    const api = savedSearchApi();
                    const account = searchAccount();
                    if (!api || typeof api.listSavedSearches !== 'function') {
                        savedSearchItems = [];
                        savedSearchOwner = account;
                        savedSearchLoadState = 'ready';
                        renderSavedSearches();
                        return;
                    }
                    const token = ++savedSearchLoadToken;
                    savedSearchLoadState = 'loading';
                    // Same-tab account switch: the tray still holds the
                    // previous account's rows until the new list lands, so
                    // they stay visible, runnable and deletable in the
                    // meantime -- and forever if the request rejects. Drop
                    // them as soon as the load starts. Same-account reloads
                    // keep their rows so renderSavedSearches() can restore
                    // focus when the response replaces the tray.
                    if (savedSearchOwner !== null && savedSearchOwner !== account) {
                        savedSearchItems = [];
                        savedSearchOwner = null;
                        renderSavedSearches();
                    } else if (savedSearchItems.length === 0) {
                        // Nothing to preserve: swap the empty line for the
                        // loading one (a rows-bearing reload stays untouched).
                        renderSavedSearches();
                    }
                    try {
                        const result = await api.listSavedSearches();
                        // A newer load, or a same-tab account switch, must
                        // never paint the previous account's entries.
                        if (token !== savedSearchLoadToken || account !== searchAccount()) return;
                        if (result?.error) {
                            savedSearchLoadState = 'error';
                            renderSavedSearches();
                            setSavedSearchStatus(SAVED_SEARCH_COPY.loadError);
                            return;
                        }
                        const rows = result?.saved_searches;
                        savedSearchItems = Array.isArray(rows) ? rows : [];
                        savedSearchOwner = account;
                        savedSearchLoadState = 'ready';
                        renderSavedSearches();
                        // Announce the settled empty state once through the
                        // tray's polite status region; a populated tray clears
                        // that copy so it cannot linger after rows arrive.
                        if (savedSearchItems.length === 0) {
                            setSavedSearchStatus(SAVED_SEARCH_COPY.empty);
                        } else if (savedSearchStatusEl?.textContent === SAVED_SEARCH_COPY.empty) {
                            setSavedSearchStatus('');
                        }
                    } catch {
                        if (token === savedSearchLoadToken) {
                            savedSearchLoadState = 'error';
                            renderSavedSearches();
                            setSavedSearchStatus(SAVED_SEARCH_COPY.loadError);
                        }
                    }
                };
                const syncSaveSearchButton = () => {
                    if (saveSearchBtn) saveSearchBtn.hidden = !input.value.trim();
                };
                const saveCurrentSearch = async () => {
                    const api = savedSearchApi();
                    const query = input.value.trim();
                    if (!query) return;
                    if (!api || typeof api.createSavedSearch !== 'function') {
                        setSavedSearchStatus(SAVED_SEARCH_COPY.saveError);
                        return;
                    }
                    // The query doubles as the entry name (capped like the
                    // backend field). Saving the same name again refreshes
                    // that entry's query and scope instead of duplicating it.
                    const name = query.slice(0, 100);
                    // The modal is reused across same-tab account switches, so
                    // a save response that lands after one belongs to the
                    // previous account: it must not insert its row into (or
                    // announce into) the new account's tray.
                    const account = searchAccount();
                    if (saveSearchBtn) saveSearchBtn.disabled = true;
                    try {
                        const result = await api.createSavedSearch(name, query, searchActiveScope);
                        if (account !== searchAccount()) return;
                        if (result?.error) {
                            setSavedSearchStatus(result.error.message || SAVED_SEARCH_COPY.saveError);
                            return;
                        }
                        const saved = result?.saved_search;
                        if (saved && saved.id != null) {
                            // Update the tray in place; no list reload needed.
                            const index = savedSearchItems.findIndex(
                                (item) => String(item.id) === String(saved.id),
                            );
                            if (index >= 0) savedSearchItems[index] = saved;
                            else savedSearchItems.unshift(saved);
                            renderSavedSearches();
                        } else {
                            await loadSavedSearches();
                            if (account !== searchAccount()) return;
                        }
                        setSavedSearchStatus(SAVED_SEARCH_COPY.saved);
                    } catch {
                        if (account === searchAccount()) {
                            setSavedSearchStatus(SAVED_SEARCH_COPY.saveError);
                        }
                    } finally {
                        if (saveSearchBtn) saveSearchBtn.disabled = false;
                    }
                };
                const runSavedSearch = (item) => {
                    if (!item) return;
                    const query = String(item.query ?? '');
                    if (!query) return;
                    const scope = savedSearchScope(item.scope);
                    input.value = query;
                    if (clearBtn) clearBtn.hidden = false;
                    resultsGate.cancel();
                    suggGate.cancel();
                    resultsWaitSeq += 1;
                    suggWaitSeq += 1;
                    setSearchSuggestionsExpanded(false);
                    // Reuse the scope chip's own handler so active state,
                    // aria-pressed, roving tabindex, the applied scope and the
                    // search all stay on one path.
                    const scopeBtn = modal.querySelector(`.scope-btn[data-scope="${scope}"]`);
                    if (scopeBtn) {
                        scopeBtn.click();
                    } else {
                        searchActiveScope = scope;
                        void updateResults();
                    }
                    // The chip handler only searches for 2+ characters; a
                    // shorter saved query still needs the short-query state.
                    if (query.trim().length < 2) void updateResults();
                    syncSaveSearchButton();
                    input.focus();
                };
                // Re-rendering the tray destroys the delete button that had
                // focus, which would drop a keyboard user onto <body> and
                // restart their tab order from the top of the page. Move focus
                // to the entry that took the removed row's place (or the last
                // one), then to the save action / search input once the tray
                // is empty. Only do this when focus was inside the tray, so a
                // pointer-driven delete never steals it from somewhere else.
                const restoreSavedSearchFocus = (removedIndex) => {
                    if (!savedSearchListEl) return;
                    const rows = [...savedSearchListEl.querySelectorAll('.saved-search-item')];
                    const target = rows[Math.min(removedIndex, rows.length - 1)];
                    const next = target?.querySelector('.saved-search-run');
                    if (next) {
                        next.focus();
                    } else if (saveSearchBtn && !saveSearchBtn.hidden) {
                        saveSearchBtn.focus();
                    } else {
                        input.focus();
                    }
                };
                const deleteSavedSearch = async (savedId) => {
                    const api = savedSearchApi();
                    if (!api || typeof api.deleteSavedSearch !== 'function') {
                        setSavedSearchStatus(SAVED_SEARCH_COPY.deleteError);
                        return;
                    }
                    const hadFocus = !!savedSearchListEl
                        && savedSearchListEl.contains(document.activeElement);
                    const removedIndex = savedSearchItems.findIndex(
                        (item) => String(item.id) === String(savedId),
                    );
                    // Same reuse rule as save: a delete response for the
                    // previous account must not edit, refocus or announce in
                    // the new account's tray.
                    const account = searchAccount();
                    try {
                        const result = await api.deleteSavedSearch(savedId);
                        if (account !== searchAccount()) return;
                        if (result?.error) {
                            setSavedSearchStatus(result.error.message || SAVED_SEARCH_COPY.deleteError);
                            return;
                        }
                        // Drop the row locally: the tray updates in place,
                        // with no page reload and no second list request.
                        savedSearchItems = savedSearchItems.filter(
                            (item) => String(item.id) !== String(savedId),
                        );
                        renderSavedSearches();
                        if (hadFocus) restoreSavedSearchFocus(Math.max(0, removedIndex));
                        setSavedSearchStatus(SAVED_SEARCH_COPY.deleted);
                    } catch {
                        if (account === searchAccount()) {
                            setSavedSearchStatus(SAVED_SEARCH_COPY.deleteError);
                        }
                    }
                };
                if (saveSearchBtn) {
                    saveSearchBtn.addEventListener('click', () => { void saveCurrentSearch(); });
                }
                if (savedSearchListEl) {
                    savedSearchListEl.addEventListener('click', (event) => {
                        const itemEl = event.target?.closest?.('.saved-search-item');
                        if (!itemEl) return;
                        const item = savedSearchItems.find(
                            (entry) => String(entry.id) === itemEl.dataset.savedSearchId,
                        );
                        if (event.target.closest('.saved-search-delete')) {
                            void deleteSavedSearch(itemEl.dataset.savedSearchId);
                            return;
                        }
                        if (event.target.closest('.saved-search-run')) runSavedSearch(item);
                    });
                }
                input.addEventListener('input', syncSaveSearchButton);
                // Reopen hooks: the modal element (and this closure) is reused,
                // so a fresh open must hide the save action for the blanked
                // input and re-read the list for the current account.
                modal._savedSearchSync = syncSaveSearchButton;
                modal._savedSearchRefresh = () => { void loadSavedSearches(); };
                renderSavedSearches();
                void loadSavedSearches();
                input.addEventListener("input", () => {
                    if (clearBtn) clearBtn.hidden = !input.value;
                    const suggSeq = ++suggWaitSeq;
                    void suggGate.wait(150).then(() => {
                        if (suggSeq === suggWaitSeq) void updateSuggestions(suggSeq);
                    });
                    const seq = ++resultsWaitSeq;
                    void resultsGate.wait(350).then(() => {
                        if (seq === resultsWaitSeq) void updateResults();
                    });
                });
                input.addEventListener("keydown", (e) => {
                    if (e.key === "Escape") {
                        if (input.value) {
                            e.preventDefault();
                            clearSearch();
                        } else {
                            setSearchSuggestionsExpanded(false);
                        }
                        return;
                    }
                    if (e.key === "Enter") {
                        e.preventDefault();
                        // Invalidate any pending debounced waits, then run now.
                        resultsGate.cancel();
                        suggGate.cancel();
                        resultsWaitSeq += 1;
                        suggWaitSeq += 1;
                        setSearchSuggestionsExpanded(false);
                        void updateResults();
                    }
                });
                if (clearBtn) {
                    clearBtn.addEventListener("click", clearSearch);
                    clearBtn.hidden = !input.value;
                }
                input.addEventListener("blur", () => setTimeout(() => {
                    // Focus may have moved into the suggestion strip itself
                    // (Tab/click onto an option); collapsing then would hide
                    // the listbox around the focused option and strand
                    // focus. Only collapse once focus has left the strip.
                    if (!suggEl.contains(document.activeElement)) {
                        setSearchSuggestionsExpanded(false);
                    }
                }, 200));
            }
            const searchResultsEl = modal.querySelector("#search-results");
            const searchInputEl = modal.querySelector("#search-input");
            // Returning from an opened result restores the one-shot snapshot
            // captured in openResult (same account only); every other open
            // is a fresh search, exactly as before.
            const returnSnapshot = (searchReturnSnapshot
                && searchReturnSnapshot.account === currentSearchAccountId())
                ? searchReturnSnapshot : null;
            searchReturnSnapshot = null;
            const restoredScope = ['channel', 'server', 'global'].includes(returnSnapshot?.scope)
                ? returnSnapshot.scope : 'channel';
            if (searchInputEl) searchInputEl.value = returnSnapshot ? returnSnapshot.query : "";
            // Saved-search tray hooks installed by the creation block above:
            // keep the save action in step with the restored query and re-read
            // the list for whoever is signed in now.
            modal._savedSearchSync?.();
            modal._savedSearchRefresh?.();
            const searchClearBtn = modal.querySelector("#search-clear");
            if (searchClearBtn) searchClearBtn.hidden = !returnSnapshot;
            const defaultScopeBtn = modal.querySelector(`[data-scope="${restoredScope}"]`);
            modal.querySelectorAll(".scope-btn").forEach(b => {
                b.classList.remove("active");
                setScopePressed(b, false);
            });
            if (defaultScopeBtn) {
                defaultScopeBtn.classList.add("active");
                setScopePressed(defaultScopeBtn, true);
            }
            // The modal element (and its handlers) is reused across opens, so
            // the visible reset above must also reset the applied scope.
            // Otherwise the strip shows "This channel" while searches still
            // run with the scope picked on the previous open (e.g. server-wide).
            // On a return-from-result open the applied scope is the restored
            // one, matching the preserved rows underneath it.
            searchActiveScope = restoredScope;
            applyScopeRovingTabindex(modal.querySelectorAll('.scope-btn'), searchActiveScope);
            modal.querySelector("#search-suggestions")?.classList.add("hidden");
            // The modal element is reused across opens, so the combobox state
            // must be reset with the popup it describes. Without this, a
            // reopen after a session with visible hints leaves the input
            // announcing an expanded combobox that controls a hidden, empty
            // listbox.
            if (searchInputEl) searchInputEl.setAttribute("aria-expanded", "false");
            const suggEl2 = modal.querySelector("#search-suggestions");
            if (suggEl2) suggEl2.innerHTML = "";
            // fetch backend health for low-resource vs high-resource indicator
            (async () => {
                const badge = modal.querySelector("#search-backend-badge");
                const note = modal.querySelector("#search-health-note");
                if (!badge) return;
                badge.textContent = "...";
                try {
                    if (typeof PlexiAPI.getSearchHealth === "function") {
                        const h = await PlexiAPI.getSearchHealth();
                        const backend = h?.backend || h?.indexer || "unknown";
                        const isLow = /postgres|sqlite/i.test(backend || "");
                        badge.textContent = isLow ? "low-resource" : backend;
                        badge.title = `Backend: ${backend} (${h?.indexer || ""}) healthy=${h?.healthy}`;
                        badge.className = "search-backend-badge " + (isLow ? "low" : "high");
                        if (note) {
                            if (!h?.healthy) {
                                note.textContent = "Search backend degraded — results may be limited to recent messages.";
                                note.classList.remove("hidden");
                            } else if (isLow) {
                                note.textContent = "Low-resource mode (Postgres/SQLite FTS). Typo tolerance disabled.";
                                note.classList.remove("hidden");
                            } else {
                                note.classList.add("hidden");
                            }
                        }
                    } else {
                        badge.textContent = "";
                    }
                } catch { badge.textContent = ""; }
            })();
            // A fresh open supersedes anything still in flight from a prior
            // open (including a same-tab account switch). Drop a leftover
            // overlay and its busy flag so the new session starts clean.
            searchGeneration += 1;
            // A return-from-result open keeps the preserved rows (and their
            // announced count) instead of swapping in the empty placeholder;
            // the generation bump above still fences any pre-open search.
            if (searchResultsEl && !returnSnapshot) {
                hideElementLoading(searchResultsEl);
                searchResultsEl.removeAttribute('aria-busy');
                searchResultsEl.innerHTML = '<div class="empty-state"><p>Type to search messages... Use filters for precise queries.</p></div>';
                clearSearchResultsStatus();
            }
            modal.classList.remove("hidden");
            modal.querySelector("#search-input").focus();
            if (searchResultsEl && returnSnapshot) {
                searchResultsEl.scrollTop = Number(returnSnapshot.scrollTop) || 0;
            }
        },

        renderSearchResults(messages, query) {
            const container = document.getElementById("search-results");
            if (!container) return;
            // Every render below replaces the row nodes, so a focused row would
            // be detached and focus dumped on <body>; capture it first.
            const focusBeforeRender = captureResultFocus(container);
            // Observe the owner at point of use so a same-tab account switch
            // clears a prior account's count even without the shared hook, then
            // mirror the count into the persistent polite live region.
            syncSearchResultsOwner();
            announceSearchResults(Array.isArray(messages) ? messages.length : 0);
            if (!messages || messages.length === 0) {
                container.removeAttribute("role");
                container.removeAttribute("aria-label");
                renderSearchEmptyState(container, query);
                // The focused row went with the wipe; hand focus to the owner.
                if (focusBeforeRender) parkFocusOnField(document.getElementById("search-input"));
                return;
            }
            // Bound the DOM this server-controlled response can create. The
            // escaping/sanitization of every surviving row is unchanged.
            const visible = Array.isArray(messages) ? messages.slice(0, MAX_SEARCH_RESULTS) : [];
            // renderSearchResults is a hot path: the debounced search input and
            // cached/deduped responses can repaint with an identical result set.
            // The rows are a pure function of the visible fields below, so skip
            // teardown/rebuild when the signature is unchanged and the rows are
            // still mounted. Keep the key on the host so a rebuilt modal cannot
            // reuse it; force a rebuild if the strip was externally cleared.
            const renderKey = JSON.stringify(visible.map((msg) => [
                msg.id ?? '', msg.channel_id ?? '', msg.server_id ?? '',
                msg.author_username || msg.author_name || '',
                (msg.content || msg.text || '').substring(0, 240),
                msg.highlight || '',
                msg.created_at || msg.timestamp || '',
                msg.score,
            ]));
            if (renderKey === container._searchResultsRenderKey &&
                container.querySelector('.search-result')) return;
            container._searchResultsRenderKey = renderKey;
            setSafeInnerHtml(container, visible.map(msg => {
                const channelLabel = msg.channel_id ? `#${escapeHtml(String(msg.channel_id).slice(-4))}` : "";
                const serverLabel = msg.server_id ? `srv ${escapeHtml(String(msg.server_id).slice(-4))}` : "";
                const snippet = escapeHtml((msg.content || msg.text || "").substring(0, 240));
                // SECURITY: never trust server-provided highlight HTML. Escape
                // it fully, then restore only the literal <mark> tags the
                // search backend is documented to emit; any other markup in a
                // malicious highlight becomes inert text instead of stored XSS.
                let snippetHtml = snippet;
                if (msg.highlight) {
                    // Escape the whole payload first, then restore ONLY the two
                    // literal mark tags the backend emits. Give the opening tag
                    // the theme-aware highlight class (see .search-highlight):
                    // a bare <mark> gets default browser colours that lose
                    // contrast in the light theme. No attribute from the payload
                    // can survive — it stays escaped as inert text.
                    snippetHtml = escapeHtml(String(msg.highlight))
                        .replace(/&lt;mark&gt;/g, '<mark class="search-highlight">')
                        .replace(/&lt;\/mark&gt;/g, "</mark>");
                }
                return `<div class="search-result" data-message-id="${escapeAttribute(String(msg.id ?? ''))}" data-channel-id="${escapeAttribute(String(msg.channel_id ?? ''))}"><div class="search-result-header"><span class="search-author">${escapeHtml(msg.author_username || msg.author_name || "Unknown")}</span><span class="search-meta">${channelLabel} ${serverLabel}</span><span class="search-time">${escapeHtml(formatTimestamp(msg.created_at || msg.timestamp))}</span></div><div class="search-content">${snippetHtml}</div>${msg.score !== undefined ? `<div class="search-score">relevance ${Number(msg.score).toFixed(2)}</div>` : ''}</div>`;
            }).join(""));
            // One activation path shared by mouse and keyboard. The jump must
            // behave identically for a click and for Enter/Space on a row.
            const openResult = async (el) => {
                if (!el) return;
                // Capture the return context BEFORE any channel switch or
                // modal hide below, so reopening the search can restore the
                // query/scope/scroll the user left. Best-effort only:
                // opening the result must never fail because of this.
                try {
                    const query = document.getElementById("search-input")?.value;
                    if (typeof query === 'string' && query) {
                        searchReturnSnapshot = {
                            account: currentSearchAccountId(),
                            query,
                            scope: searchActiveScope,
                            scrollTop: Number(container.scrollTop) || 0,
                        };
                    }
                } catch { /* snapshot unavailable; fresh-open reset applies */ }
                const chanId = el.dataset.channelId;
                const msgId = el.dataset.messageId;
                if (chanId && String(chanId) !== String(window.AppState?.currentChannel?.id)) {
                    if (typeof window.selectChannel === 'function') {
                        try { await window.selectChannel(chanId); } catch {}
                    }
                }
                // UX-56: focus the matched message BEFORE hiding the dialog.
                // Hiding a modal while one of its result rows owns focus drops
                // focus to <body>. Jumping first lets scrollToMessage() focus
                // the message row while the dialog is still visible, so the
                // close cannot strand keyboard/screen-reader focus on <body>.
                if (typeof window.scrollToMessage === 'function') {
                    window.scrollToMessage(msgId);
                }
                document.getElementById("search-modal")?.classList.add("hidden");
            };
            // Composite-widget keyboard model: the list is one tab stop; Up/Down
            // move between rows, Home/End jump, Enter/Space opens. createRovingFocus
            // writes tabindex, so the first row is reachable by Tab from the input
            // and the remaining rows are skipped.
            const rows = [...container.querySelectorAll(".search-result")];
            container.setAttribute("role", "listbox");
            container.setAttribute("aria-label", "Search results");
            const roving = createRovingFocus(rows, {
                orientation: "vertical",
                wrap: true,
                onActivate: (el) => { void openResult(el); },
            });
            // A listbox must expose each option's selected state. This widget
            // follows focus: the row holding the tab stop is the current option.
            // Mirror that into aria-selected and keep it in sync as focus moves
            // so assistive tech can announce which result is active.
            const syncSelected = () => {
                rows.forEach((row) => {
                    row.setAttribute(
                        "aria-selected",
                        row.getAttribute("tabindex") === "0" ? "true" : "false",
                    );
                });
            };
            syncSelected();
            rows.forEach((el) => {
                el.setAttribute("role", "option");
                el.addEventListener("focus", syncSelected);
                el.addEventListener("click", () => { void openResult(el); });
                el.addEventListener("keydown", (event) => {
                    if (!event) return;
                    if (event.key === "Escape") {
                        // Return focus to the search input and dismiss the
                        // suggestion strip instead of trapping focus here.
                        event.preventDefault();
                        event.stopPropagation();
                        document.getElementById("search-input")?.focus();
                        document.getElementById("search-suggestions")?.classList.add("hidden");
                        document.getElementById("search-input")?.setAttribute("aria-expanded", "false");
                        return;
                    }
                    // Tab keeps native behaviour so users can leave the list.
                    if (event.key === "Tab") return;
                    roving.handleKeydown(event);
                    syncSelected();
                });
            });
            // Restore through the roving controller so the rebuilt row also takes
            // the tab stop and arrow/Enter handling resumes from it, not row 0.
            restoreResultFocus(container, focusBeforeRender, (index) => roving.focusAt(index));
        },

    });
}
