/**
 * Regex builder/tester, stickers and bots settings tabs.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

import { getAuthenticatedMediaUrl } from '../../../ui/media.js';
import { setLimitHint } from './limit-hint-aria.js';
import { flagFieldError, clearFieldError } from '../../../app/form-field-errors.js';
// The Regex Tester accepts typed filter criteria. Keep its unsaved state in a
// pure guard so the overlay, Cancel/X, Escape and programmatic close all share
// one veto instead of silently discarding the pattern and test content.
import { createRegexDraftGuard } from './regex-draft.js';
// Static escaping/URL helpers, not the mutable `window.escapeHtml` /
// `window.escapeAttribute` / `window.sanitizeUrl` bridges published by
// ui/index.js. A page script, DOM-clobbering gadget or load-order race can
// replace a bridge with an identity function, which would turn the
// server-controlled bot name/status/request-reason values rendered below into
// live HTML inside innerHTML. The static imports cannot be clobbered.
import {
  escapeHtml,
  escapeAttribute,
  sanitizeUrl,
} from '../../../ui/sanitize.js';
// Windowed rendering for the server-controlled bot directory lists. Exposes
// window.BoundedList so a hostile/malformed roster cannot mount one DOM node
// per entry (see the "Apply remaining client security hardening" pass).
import '../../../ui/bounded-list.js';
import {
  handleServerCreate,
  handleServerDelete,
  handleServerUpdate,
} from './server-roles.js';

import {
  showHomeHeaderMenu,
  showServerHeaderMenu,
} from './server-channels-menus.js';

/**
 * Accessible name for the icon-only dismiss button of the Regex Tester
 * settings modal. The `&times;` glyph carries no reliable accessible name, so
 * without a label assistive tech announces a bare "button". This helper is
 * pure -- derived only from a constant, with no module-level mutable state --
 * so the label cannot leak across account switches. The caller escapes it with
 * `escapeAttribute`.
 * @returns {string}
 */
function regexTesterCloseLabel() {
  return 'Close regex tester';
}

// ==================== Regex Builder/Tester ====================

function openRegexBuilder() {
    let modal = document.getElementById('regex-builder-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'regex-builder-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-content-has-body" style="max-width: 500px;">
                <div class="modal-header modal-header-has-close">
                    <h2>Regex Tester (re2)</h2>
                    <button class="close-btn" data-close aria-label="${escapeAttribute(regexTesterCloseLabel())}" title="${escapeAttribute(regexTesterCloseLabel())}">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="form-group">
                        <label for="test-regex-pattern">Regex Pattern</label>
                        <input type="text" id="test-regex-pattern" class="form-input" placeholder="^hello.*">
                    </div>
                    <div class="form-group">
                        <label for="test-regex-content">Test Content</label>
                        <textarea id="test-regex-content" class="form-input" rows="3" placeholder="Type something to test..."></textarea>
                    </div>
                    <div class="form-row">
                        <label class="checkbox-label"><input type="checkbox" id="test-regex-case"> Case Sensitive</label>
                        <label class="checkbox-label"><input type="checkbox" id="test-regex-multiline"> Multiline</label>
                    </div>
                    <div id="regex-test-result" class="settings-card hidden" role="status" aria-live="polite" aria-atomic="true" style="margin-top: 15px; padding: 10px;">
                        <strong>Result:</strong> <span id="regex-test-status"></span>
                        <div id="regex-test-match" style="margin-top: 5px; font-family: monospace; font-size: 0.9em; word-break: break-all;"></div>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" data-close>Close</button>
                    <button class="btn btn-primary" id="run-regex-test-btn">Test Pattern</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        // Typed criteria must not be discarded silently. One guarded close
        // covers the overlay, Cancel/X and Escape; the element hook lets a
        // programmatic closeModal() consult the same veto.
        const guard = modal._regexDraftGuard = createRegexDraftGuard();
        const close = () => {
            if (!guard.mayClose((message) => window.confirm?.(message))) return;
            modal.classList.add('hidden');
            const previous = modal._previouslyFocused;
            if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
                previous.focus();
            }
        };
        modal._mayClose = () => guard.mayClose((message) => window.confirm?.(message));
        // The tester is toggled directly rather than pushed onto the shared
        // modal stack, so the central Escape handler never sees it.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || modal.classList.contains('hidden')) return;
            e.preventDefault();
            close();
        });
        // Editing any criterion raises the flag. Pre-filling from the main
        // regex box below assigns .value programmatically (no input event), so
        // an untouched open stays clean.
        modal.addEventListener('input', guard.markDirty);
        modal.addEventListener('change', guard.markDirty);
        modal.querySelector('.modal-overlay').addEventListener('click', close);
        modal.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', close));

        // Applying the pattern (Test Pattern) commits the criteria.
        modal.querySelector('#run-regex-test-btn').addEventListener('click', () => {
            guard.clear();
            testRegex();
        });
    }
    
    // Pre-fill if there is something in the main regex box
    const mainRx = document.getElementById('automod-regex');
    if (mainRx && mainRx.value) {
        document.getElementById('test-regex-pattern').value = mainRx.value.split('\n')[0];
    }
    
    // Reopening resets the tester, so any previously applied criteria are no
    // longer an unsaved draft.
    modal._regexDraftGuard?.clear();
    document.getElementById('regex-test-result').classList.add('hidden');
    document.getElementById('regex-test-status').textContent = '';
    document.getElementById('regex-test-match').textContent = '';

    // Remember the opener and move focus into the dialog so keyboard users
    // do not land behind the overlay; close() hands focus back on dismissal.
    if (modal.classList.contains('hidden')) {
        modal._previouslyFocused = document.activeElement;
    }
    if (!modal.hasAttribute('role')) modal.setAttribute('role', 'dialog');
    if (!modal.hasAttribute('aria-modal')) modal.setAttribute('aria-modal', 'true');
    // A modal dialog must expose an accessible name. The tester opens directly
    // (it does not go through openModal()), so name it from its visible <h2>
    // title here, mirroring the shared modal helper used by other dialogs.
    if (!modal.hasAttribute('aria-label') && !modal.hasAttribute('aria-labelledby')) {
        const heading = modal.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
        if (heading) {
            if (!heading.id) heading.id = 'regex-builder-title';
            modal.setAttribute('aria-labelledby', heading.id);
        } else {
            modal.setAttribute('aria-label', 'Regex Tester');
        }
    }
    modal.classList.remove('hidden');
    modal.querySelector('#test-regex-pattern')?.focus();
}

function testRegex() {
    const pattern = document.getElementById('test-regex-pattern').value;
    const content = document.getElementById('test-regex-content').value;
    const caseSensitive = document.getElementById('test-regex-case').checked;
    const multiline = document.getElementById('test-regex-multiline').checked;
    
    const resultDiv = document.getElementById('regex-test-result');
    const statusSpan = document.getElementById('regex-test-status');
    const matchDiv = document.getElementById('regex-test-match');
    
    resultDiv.classList.remove('hidden');
    
    try {
        let flags = '';
        if (!caseSensitive) flags += 'i';
        if (multiline) flags += 'm';
        
        const re = new RegExp(pattern, flags);
        const match = re.exec(content);
        
        if (match) {
            statusSpan.textContent = 'MATCH FOUND';
            statusSpan.style.color = 'var(--success-color, #4caf50)';
            matchDiv.textContent = 'Matched: "' + match[0] + '"';
        } else {
            statusSpan.textContent = 'NO MATCH';
            statusSpan.style.color = 'var(--text-muted, #888)';
            matchDiv.textContent = '';
        }
    } catch (e) {
        statusSpan.textContent = 'INVALID REGEX';
        // --danger-color is a token no theme declares, so the old
        // hardcoded #f44336 fallback always painted this status --
        // below WCAG AA on the result card's --bg-secondary in light
        // (~3.68:1) and nord (~3.70:1). --danger-hover, the stronger
        // danger tone every theme declares, clears AA there.
        statusSpan.style.color = 'var(--danger-hover)';
        matchDiv.textContent = e.message;
    }
}

/**
 * Monotonic claim counter for the shared sticker-settings list. Module-scoped so
 * it survives reopening the settings modal and same-tab server / account
 * switches. A local request number plus the captured server / account ids —
 * never cached user data — so nothing leaks across accounts and no new UI
 * string is added.
 */
let stickerSettingsLoadGeneration = 0;

async function loadServerStickersForSettings(serverId) {
    const list = document.getElementById('server-sticker-list');
    const limitHint = document.getElementById('sticker-limit-hint');
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (stickerSettingsLoadGeneration += 1);
    // A late response for a server/account the user has already left must not
    // paint into the reused settings list. Require this to be the newest
    // request and the still-active server and account before touching the DOM.
    const isCurrent = () =>
        generation === stickerSettingsLoadGeneration
        && contextServerId === String(globalThis.AppState?.currentServer?.id ?? '')
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '');

    showElementLoading(list, 'Loading stickers...');

    const result = await PlexiAPI.getServerStickers(serverId);
    if (!isCurrent()) return;
    if (result.error) {
        list.innerHTML = '<div class="error-message" role="alert" aria-live="assertive">Failed to load stickers</div>';
        return;
    }
    
    const packs = Array.isArray(result) ? result : [];
    const stickers = [];
    packs.forEach(pack => {
        if (pack.pack_type === 'server') {
             stickers.push(...pack.stickers);
        }
    });
    
    setLimitHint(limitHint, stickers.length);
    
    if (stickers.length === 0) {
        list.innerHTML = '<div class="empty-state">No custom stickers yet</div>';
        return;
    }
    
    list.innerHTML = '';
    stickers.forEach(sticker => {
        const item = document.createElement('div');
        item.className = 'emoji-item'; 
        
        const img = document.createElement('img');
        img.src = sanitizeUrl(getAuthenticatedMediaUrl(sticker.url));
        img.alt = sticker.name;
        img.loading = 'lazy';
        
        const name = document.createElement('div');
        name.className = 'emoji-name';
        name.textContent = sticker.name;
        
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'delete-emoji-btn';
        deleteBtn.innerHTML = '<i class="ph ph-trash"></i>';
        deleteBtn.title = 'Delete Sticker';
        deleteBtn.setAttribute('aria-label', 'Delete sticker');
        deleteBtn.onclick = (e) => {
            e.stopPropagation();
            if (!confirm(`Delete sticker "${sticker.name}"?`)) return;
            // Mark the control busy/disabled for the whole round trip and
            // release it on every outcome so a stuck request cannot leave the
            // delete button permanently unusable.
            deleteBtn.disabled = true;
            deleteBtn.setAttribute('aria-busy', 'true');
            runSingleFlight(deleteBtn, async () => {
                try {
                    const result = await PlexiAPI.deleteSticker(sticker.id);
                    if (result?.error) {
                        window.showToast('Failed to delete sticker: ' + (result.error.message || 'request failed'), 'error');
                        return;
                    }
                    window.showToast('Sticker deleted', 'success');
                    await loadServerStickersForSettings(serverId);
                } catch (err) {
                    // request() rejects on a transport failure (it only resolves
                    // to {error} for HTTP responses). A bare rejection left the
                    // user with no announced reason; mirror the server-icon and
                    // emoji flows and append the cause to the same error toast.
                    const reason = typeof err?.message === 'string' ? err.message.trim() : '';
                    window.showToast('Failed to delete sticker: ' + (reason || 'request failed'), 'error');
                } finally {
                    deleteBtn.disabled = false;
                    deleteBtn.removeAttribute('aria-busy');
                }
            });
        };
        
        item.appendChild(img);
        item.appendChild(name);
        item.appendChild(deleteBtn);
        list.appendChild(item);
    });
}

/**
 * Plexichat Web Client - Server Bot Management Tab
 * Functions for managing bots in server settings.
 */

/**
 * Monotonic claim counter for the shared bot-settings lists. Module-scoped so
 * it survives reopening the settings modal and same-tab server / account
 * switches. A local request number plus the captured server / account ids —
 * never cached user data — so nothing leaks across accounts and no new UI
 * string is added.
 */
let botsSettingsLoadGeneration = 0;

async function loadServerBots(serverId) {
    const list = document.getElementById("server-bots-list");
    const requestsList = document.getElementById("server-bot-requests-list");
    const appSelect = document.getElementById("bot-request-app-select");
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (botsSettingsLoadGeneration += 1);
    // A late response for a server/account the user has already left must not
    // paint into the reused settings lists. Require this to be the newest
    // request and the still-active server and account before touching the DOM.
    // Each await is fenced: the follow-up requests can land after a switch too.
    const isCurrent = () =>
        generation === botsSettingsLoadGeneration
        && contextServerId === String(globalThis.AppState?.currentServer?.id ?? '')
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '');

    showElementLoading(list, 'Loading bots...');
    // The requests list is a second reused panel of the same tab, but it is
    // only repainted after its own follow-up fetch resolves. Clear it into
    // its loading state up front (like the approved-bots list) so reopening
    // the settings -- possibly for another server -- cannot resurface the
    // previous server's pending requests while the new load is in flight.
    if (requestsList) showElementLoading(requestsList, 'Loading bot requests...');
    // The app select is rebuilt from the directory result at the end of
    // this load, but that is three fetches away: drop it to its
    // placeholder up front too, like the two lists, so the previous
    // visit's options cannot be submitted while the load is in flight
    // -- or at all when an earlier fetch rejects (transport failures
    // throw instead of resolving to {error}) and the directory rebuild
    // below is never reached.
    if (appSelect) {
        appSelect.innerHTML = '<option value="">Select an application...</option>';
    }

    const result = await PlexiAPI.getApprovedBots(serverId);
    if (!isCurrent()) return;
    if (result && !result.error) {
        renderServerBotsList(serverId, Array.isArray(result) ? result : []);
    } else {
        list.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load bots</div>';
    }

    if (requestsList) {
        const requestsResult = await PlexiAPI.getBotRequests(serverId);
        if (!isCurrent()) return;
        if (requestsResult && !requestsResult.error) {
            renderBotRequestsList(serverId, Array.isArray(requestsResult) ? requestsResult : []);
        } else {
            // A failed requests fetch must not leave the previous server's
            // request rows on screen (their Approve/Deny actions still carry
            // that server's id): replace them with the load error, mirroring
            // the approved-bots list above.
            window.BoundedList?.dispose(requestsList);
            requestsList.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load bot requests</div>';
        }
    }

    if (appSelect) {
        // A failed directory load is not an empty directory. Rebuilding the
        // select with the ordinary prompt over zero options made a transport
        // or 5xx failure read as "no applications exist", and the Request Bot
        // button then answered "Please select an application." with nothing
        // to select. Name the failure in the placeholder instead; a real
        // empty directory keeps the prompt.
        let dirResult = null;
        let dirRejection = null;
        try {
            dirResult = await PlexiAPI.getBotDirectory();
        } catch (err) {
            // Transport failures reject instead of resolving {error}. Keep
            // that contract for the caller (rethrown below) but still paint
            // the failure, or the cleared placeholder would be all that is
            // left of it.
            dirRejection = err;
        }
        if (!isCurrent()) return;
        const dirFailed = Boolean(dirRejection) || !dirResult || Boolean(dirResult.error);
        const botList = dirFailed
            ? []
            : (dirResult.bot_list || dirResult.bots || []);
        // Rebuild unconditionally (placeholder included), like the two lists
        // above: on a failed or empty directory load the previous visit's
        // options -- including its selection -- must not survive the reopen
        // of this reused panel, or a bot request could be submitted for an
        // application the directory no longer lists.
        appSelect.innerHTML = '<option value="">'
            + (dirFailed ? 'Could not load applications' : 'Select an application...')
            + '</option>'
            + botList.map(function(bot) {
                return '<option value="' + escapeAttribute(String(bot.id)) + '">' + escapeHtml(bot.name || 'Unknown') + '</option>';
            }).join('');
        if (dirRejection) throw dirRejection;
    }
}

// Server-supplied ids are untrusted and not guaranteed unique. Compute the
// key list once per render (a Map avoids inherited-property surprises from ids
// like "__proto__") so keyed window updates never mount a key twice and keep
// the exact same node — and its event listeners — for rows that survive a
// scroll swap.
function makeBoundedKeys(items, idOf) {
    const counts = new Map();
    return items.map(function(item, index) {
        const base = String(idOf(item, index));
        const seen = (counts.get(base) || 0) + 1;
        counts.set(base, seen);
        return seen === 1 ? base : base + '#' + seen;
    });
}

// Async settings actions (sticker delete, bot removal, request review) must be
// single-shot while their request is in flight. A rapid double-click used to
// reissue the same network request with no acknowledgement. Fence the whole
// activation on the clicked control and expose the busy state through both
// `disabled` and `aria-busy`; release both on success, error and rejection.
// The action starts synchronously so the request fires on the same click.
function runSingleFlight(btn, action) {
    if (btn.dataset.actionInFlight === 'true') return;
    btn.dataset.actionInFlight = 'true';
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    let outcome;
    try {
        outcome = action();
    } catch (err) {
        outcome = Promise.reject(err);
    }
    const release = () => {
        delete btn.dataset.actionInFlight;
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
    };
    Promise.resolve(outcome).then(release, release);
}

// A successful bot-list mutation rebuilds the list via loadServerBots(), which
// detaches the clicked action button. Remember whether it held focus and the
// row slot it occupied, then move focus to the action button that slides into
// that slot (or keep a focus stop on the list when there is no such row). A
// reviewed bot request stays in the list as a settled row with no action
// buttons, so the row at the slot may have nothing to focus: scan forward
// from the slot, then backward, for the next row still carrying the action.
function refocusBotAction(list, hadFocus, slot, rowSelector, buttonSelector) {
    if (!hadFocus || !list) return;
    const rows = list.querySelectorAll(rowSelector);
    const start = rows.length ? Math.min(Math.max(slot, 0), rows.length - 1) : 0;
    let nextBtn = null;
    for (let i = start; i < rows.length && !nextBtn; i += 1) {
        nextBtn = rows[i].querySelector(buttonSelector);
    }
    for (let i = start - 1; i >= 0 && !nextBtn; i -= 1) {
        nextBtn = rows[i].querySelector(buttonSelector);
    }
    if (nextBtn) {
        nextBtn.focus();
    } else {
        // No row left to host focus: keep a stop in the list so a keyboard
        // user is not dumped on <body>.
        if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
        list.focus();
    }
}

function renderServerBotsList(serverId, bots) {
    const list = document.getElementById("server-bots-list");
    if (!list) return;

    if (!bots.length) {
        window.BoundedList.dispose(list);
        list.innerHTML = '<div class="empty-state">No bots approved for this server.</div>';
        return;
    }

    const keys = makeBoundedKeys(bots, function(bot, index) {
        return 'bot:' + (bot.application_id != null ? bot.application_id : index);
    });
    window.BoundedList.render(list, bots, {
        getKey: function(bot, index) { return keys[index]; },
        createItem: function(bot) {
            const disabled = bot.status === 'disabled';
            const statusClass = disabled ? 'status-disabled' : 'status-active';
            const template = document.createElement('template');
            // Identical HTML/sinks to the former full render: every value is
            // still escaped by the caller, so no guard is weakened.
            template.innerHTML = '<div class="bot-item" data-app-id="' + escapeAttribute(String(bot.application_id)) + '">' +
                '<div class="bot-info">' +
                    '<span class="bot-name">' + escapeHtml(bot.app_name || bot.bot_name || 'Unknown Bot') + '</span>' +
                    '<span class="bot-status ' + statusClass + '">' + escapeHtml(bot.status || 'unknown') + '</span>' +
                '</div>' +
                '<div class="bot-actions">' +
                    '<button class="btn btn-small btn-secondary remove-bot-btn">Remove</button>' +
                '</div>' +
            '</div>';
            const item = template.content.firstElementChild;
            item.querySelector('.remove-bot-btn').addEventListener('click', function() {
                const btn = this;
                if (!confirm('Remove this bot from the server?')) return;
                runSingleFlight(btn, async () => {
                    const appId = item.dataset.appId;
                    // loadServerBots() detaches this button; remember focus and
                    // its slot so the rebuild can restore a live focus target.
                    const hadFocus = document.activeElement === btn;
                    const list = document.getElementById('server-bots-list');
                    const row = btn.closest('.bot-item');
                    const slot = row && list
                        ? Array.prototype.indexOf.call(list.querySelectorAll('.bot-item'), row)
                        : -1;
                    const result = await PlexiAPI.removeApprovedBot(serverId, appId);
                    if (result && result.error) {
                        window.showToast('Failed to remove bot', 'error');
                    } else {
                        window.showToast('Bot removed', 'success');
                        await loadServerBots(serverId);
                        refocusBotAction(list, hadFocus, slot, '.bot-item', '.remove-bot-btn');
                    }
                });
            });
            return item;
        },
    });
}

function renderBotRequestsList(serverId, requests) {
    const list = document.getElementById("server-bot-requests-list");
    if (!list) return;

    if (!requests.length) {
        window.BoundedList.dispose(list);
        list.innerHTML = '<div class="empty-state">No pending requests.</div>';
        return;
    }

    const keys = makeBoundedKeys(requests, function(req, index) {
        return 'request:' + (req.id != null ? req.id : index);
    });
    window.BoundedList.render(list, requests, {
        getKey: function(req, index) { return keys[index]; },
        createItem: function(req) {
            // GET /bots/servers/{id}/requests returns reviewed requests too
            // (pending / approved / denied) when no status filter is sent.
            // Review actions on a settled request can only fail ("Request
            // already approved"), so expose them for pending rows only; the
            // status pill still shows the outcome for the rest.
            const isPending = String(req.status || 'pending').toLowerCase() === 'pending';
            const template = document.createElement('template');
            // Same escaping helpers and sinks as the former full render.
            template.innerHTML = '<div class="bot-request-item" data-req-id="' + escapeAttribute(String(req.id)) + '">' +
                '<div class="request-info">' +
                    '<span class="request-app-name">' + escapeHtml(String(req.application_id)) + '</span>' +
                    '<span class="request-reason">' + (req.reason ? escapeHtml(req.reason) : 'No reason') + '</span>' +
                    '<span class="request-status">' + escapeHtml(req.status || 'pending') + '</span>' +
                '</div>' +
                (isPending
                    ? '<div class="request-actions">' +
                        '<button class="btn btn-small btn-success approve-request-btn">Approve</button>' +
                        '<button class="btn btn-small btn-danger deny-request-btn">Deny</button>' +
                      '</div>'
                    : '') +
            '</div>';
            const item = template.content.firstElementChild;
            if (!isPending) return item;
            item.querySelector('.approve-request-btn').addEventListener('click', function() {
                const btn = this;
                runSingleFlight(btn, async () => {
                    const reqId = item.dataset.reqId;
                    const hadFocus = document.activeElement === btn;
                    const list = document.getElementById('server-bot-requests-list');
                    const row = btn.closest('.bot-request-item');
                    const slot = row && list
                        ? Array.prototype.indexOf.call(list.querySelectorAll('.bot-request-item'), row)
                        : -1;
                    const buttonSelector = btn.matches('.approve-request-btn')
                        ? '.approve-request-btn' : '.deny-request-btn';
                    const result = await PlexiAPI.reviewBotRequest(serverId, reqId, true, '');
                    if (result && result.error) {
                        window.showToast('Failed to approve request', 'error');
                    } else {
                        window.showToast('Request approved', 'success');
                        await loadServerBots(serverId);
                        refocusBotAction(list, hadFocus, slot, '.bot-request-item', buttonSelector);
                    }
                });
            });
            item.querySelector('.deny-request-btn').addEventListener('click', function() {
                const btn = this;
                runSingleFlight(btn, async () => {
                    const reqId = item.dataset.reqId;
                    const hadFocus = document.activeElement === btn;
                    const list = document.getElementById('server-bot-requests-list');
                    const row = btn.closest('.bot-request-item');
                    const slot = row && list
                        ? Array.prototype.indexOf.call(list.querySelectorAll('.bot-request-item'), row)
                        : -1;
                    const buttonSelector = btn.matches('.approve-request-btn')
                        ? '.approve-request-btn' : '.deny-request-btn';
                    const result = await PlexiAPI.reviewBotRequest(serverId, reqId, false, 'Denied by admin');
                    if (result && result.error) {
                        window.showToast('Failed to deny request', 'error');
                    } else {
                        window.showToast('Request denied', 'success');
                        await loadServerBots(serverId);
                        refocusBotAction(list, hadFocus, slot, '.bot-request-item', buttonSelector);
                    }
                });
            });
            return item;
        },
    });
}
// === Bot Request Button Handler ===

document.addEventListener('click', async function(e) {
    var btn = e.target.closest('#request-bot-btn');
    if (!btn) return;

    var appSelect = document.getElementById('bot-request-app-select');
    var reasonInput = document.getElementById('bot-request-reason');
    var resultDiv = document.getElementById('bot-request-result');

    if (!appSelect || !appSelect.value) {
        if (resultDiv) resultDiv.textContent = 'Please select an application.';
        // Keep the visible status copy, but also flag + link the offending
        // select through the shared helper so the reason is announced, the
        // field carries aria-invalid/aria-describedby, focus lands there and
        // the state clears on the first correction.
        flagFieldError('bot-request-app-select', 'bot-request-app-error', 'Please select an application.');
        return;
    }
    clearFieldError('bot-request-app-select', 'bot-request-app-error');

    btn.disabled = true;
    btn.dataset.originalText = 'Request Bot';
    btn.innerHTML = window.renderSpinner('xs') + ' Requesting...';

    try {
        var serverId = AppState.currentServer ? AppState.currentServer.id : null;
        if (!serverId) {
            if (resultDiv) resultDiv.textContent = 'Could not determine server.';
            btn.disabled = false;
            btn.textContent = 'Request Bot';
            return;
        }

        var result = await PlexiAPI.createBotRequest(serverId, appSelect.value, reasonInput ? reasonInput.value : '');
        if (result && result.error) {
            if (resultDiv) resultDiv.textContent = 'Error: ' + (result.error.message || 'Failed to create request');
        } else {
            if (resultDiv) resultDiv.textContent = 'Request submitted successfully!';
            if (reasonInput) reasonInput.value = '';
            if (typeof loadServerBots === 'function') {
                loadServerBots(serverId);
            }
        }
    } catch (err) {
        if (resultDiv) resultDiv.textContent = 'Error: ' + err.message;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Request Bot';
    }
});

window.showServerHeaderMenu = showServerHeaderMenu;
window.showHomeHeaderMenu = showHomeHeaderMenu;
window.handleServerCreate = handleServerCreate;
window.handleServerUpdate = handleServerUpdate;
window.handleServerDelete = handleServerDelete;

export {
  openRegexBuilder,
  testRegex,
  loadServerStickersForSettings,
  loadServerBots,
  renderServerBotsList,
  renderBotRequestsList,
};
