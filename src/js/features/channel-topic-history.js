/**
 * Channel topic history dialog.
 *
 * Opens from the channel context menu ("Topic history"). Lists the channel's
 * most recent topic changes newest-first with the author and a relative time,
 * and lets each entry be copied or restored into the composer. Restoring only
 * fills the composer -- it never applies the topic to the channel, which stays
 * an explicit user action. The list is re-rendered in place; no page reload.
 */

import { openModal, closeModal } from '../ui/modal.js';
import { copyToClipboard } from '../ui/clipboard.js';
import { formatTimestamp } from './utils.js';
import { insertSnippetIntoComposer } from './snippets.js';

const MODAL_ID = 'channel-topic-history-modal';
const LIST_ID = 'channel-topic-history-list';
const READ_LIMIT = 20;

/** @type {Object|null} Channel the open dialog belongs to. */
let activeChannel = null;
/** @type {Array<Object>} Last entries returned by the server. */
let entries = [];
/** @type {string|null} Error message for the last failed load. */
let loadError = null;

function toast(message, type = 'info') {
    try {
        window.showToast?.(message, type);
    } catch {
        /* toasts are best effort */
    }
}

/**
 * Human-friendly relative time for a timestamp.
 *
 * The API serves Unix milliseconds; a numeric value below the millisecond
 * epoch boundary is read as seconds (legacy callers), matching
 * ``formatTimestamp``. Invalid values render as an empty string, and a
 * slightly-future stamp (clock skew) reads as "just now".
 * @param {number|string} timestamp
 * @param {number} [now=Date.now()]
 * @returns {string}
 */
export function formatRelativeTime(timestamp, now = Date.now()) {
    const raw = Number(timestamp);
    if (!Number.isFinite(raw) || raw <= 0) return '';
    const ms = raw < 10000000000 ? raw * 1000 : raw;
    const delta = Math.max(0, Number(now) - ms);
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;
    if (delta < minute) return 'just now';
    if (delta < hour) {
        const minutes = Math.floor(delta / minute);
        return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
    }
    if (delta < day) {
        const hours = Math.floor(delta / hour);
        return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    }
    if (delta < 7 * day) {
        const days = Math.floor(delta / day);
        return `${days} day${days === 1 ? '' : 's'} ago`;
    }
    return formatTimestamp(ms);
}

function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.className = 'modal hidden';
    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="channel-topic-history-title">
            <div class="modal-header modal-header-has-close">
                <h2 id="channel-topic-history-title"><i class="ph ph-clock-counter-clockwise" aria-hidden="true"></i> Topic history</h2>
                <button type="button" class="icon-btn" data-close aria-label="Close topic history">&times;</button>
            </div>
            <div class="modal-body">
                <p id="channel-topic-history-subtitle" class="feature-item-meta"></p>
                <div id="${LIST_ID}" class="feature-list" role="region" aria-label="Topic history entries" aria-live="polite" aria-busy="false"></div>
            </div>
        </div>`;
    document.body.appendChild(modal);
    modal.querySelector('.modal-overlay')?.addEventListener('click', () => closeModal(MODAL_ID));
    modal.querySelectorAll('[data-close]').forEach((button) => {
        button.addEventListener('click', () => closeModal(MODAL_ID));
    });
    modal.querySelector(`#${LIST_ID}`)?.addEventListener('click', onListClick);
    return modal;
}

function authorLabel(entry) {
    const username = entry?.user?.username;
    if (username) return `@${username}`;
    return entry?.changed_by ? `User ${entry.changed_by}` : 'Unknown user';
}

function entryActionButton(action, label, ariaLabel, extraClass = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn btn-small btn-secondary ${extraClass}`.trim();
    button.dataset.action = action;
    button.textContent = label;
    button.setAttribute('aria-label', ariaLabel);
    return button;
}

function renderEntry(entry) {
    const row = document.createElement('div');
    row.className = 'feature-list-item';
    row.dataset.entryId = String(entry?.id ?? '');
    row.setAttribute('role', 'group');

    const cleared = !entry?.topic;
    const topicText = cleared ? 'Topic cleared' : String(entry.topic);
    row.setAttribute(
        'aria-label',
        `Topic ${cleared ? 'cleared' : 'set'} by ${authorLabel(entry)}`,
    );

    const icon = document.createElement('div');
    icon.className = 'feature-item-icon';
    icon.innerHTML = '<i class="ph ph-clock-counter-clockwise" aria-hidden="true"></i>';

    const body = document.createElement('div');
    body.className = 'feature-item-content';
    const title = document.createElement('div');
    title.className = cleared
        ? 'feature-item-title channel-topic-history-cleared'
        : 'feature-item-title channel-topic-history-topic';
    title.textContent = topicText;
    const meta = document.createElement('div');
    meta.className = 'feature-item-meta';
    const relative = formatRelativeTime(entry?.changed_at);
    meta.textContent = `${authorLabel(entry)}${relative ? ` · ${relative}` : ''}`;
    const absolute = formatTimestamp(entry?.changed_at);
    if (absolute) meta.title = absolute;
    body.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'channel-topic-history-actions';
    actions.append(
        entryActionButton(
            'copy',
            'Copy',
            `Copy topic from ${authorLabel(entry)}`,
        ),
        entryActionButton(
            'restore',
            'Restore',
            'Restore topic to the message composer',
        ),
    );

    row.append(icon, body, actions);
    return row;
}

function render() {
    const list = document.getElementById(MODAL_ID)?.querySelector(`#${LIST_ID}`);
    if (!list) return;
    list.replaceChildren();
    list.setAttribute('aria-busy', 'false');
    const fragment = document.createDocumentFragment();
    if (loadError) {
        const error = document.createElement('div');
        error.className = 'feature-empty';
        error.textContent = loadError;
        fragment.appendChild(error);
    } else if (entries.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'feature-empty';
        empty.textContent = 'No topic changes recorded yet.';
        fragment.appendChild(empty);
    } else {
        for (const entry of entries) fragment.appendChild(renderEntry(entry));
    }
    list.appendChild(fragment);
}

function renderLoading() {
    const list = document.getElementById(MODAL_ID)?.querySelector(`#${LIST_ID}`);
    if (!list) return;
    list.replaceChildren();
    list.setAttribute('aria-busy', 'true');
    const loading = document.createElement('div');
    loading.className = 'feature-empty';
    loading.textContent = 'Loading topic history…';
    const fragment = document.createDocumentFragment();
    fragment.appendChild(loading);
    list.appendChild(fragment);
}

function findEntry(entryId) {
    return entries.find((entry) => String(entry?.id) === String(entryId));
}

function onListClick(event) {
    const button = event.target?.closest?.('[data-action]');
    if (!button) return;
    const row = button.closest('[data-entry-id]');
    if (!row) return;
    const entry = findEntry(row.dataset.entryId);
    if (!entry) return;

    if (button.dataset.action === 'copy') {
        void copyToClipboard(
            String(entry.topic ?? ''),
            'Topic copied',
            'Failed to copy topic',
        );
        return;
    }
    if (button.dataset.action === 'restore') {
        if (!insertSnippetIntoComposer(String(entry.topic ?? ''))) {
            toast('Composer is not available', 'error');
            return;
        }
        toast('Topic restored to composer', 'success');
        closeModal(MODAL_ID);
    }
}

async function refresh() {
    if (!activeChannel) return;
    loadError = null;
    renderLoading();
    let result;
    try {
        result = await globalThis.PlexiAPI?.getChannelTopicHistory?.(
            activeChannel.id,
            READ_LIMIT,
        );
    } catch (err) {
        // request() rejects on a transport failure (it only resolves {error}
        // for an HTTP response). Without this catch the rejection escaped
        // refresh() and the dialog stayed on the loading state with
        // aria-busy="true" forever -- no error, no retry, and assistive tech
        // never heard that the load had failed.
        entries = [];
        loadError = `Failed to load topic history: ${err?.message || 'Unknown error'}`;
        render();
        return;
    }
    if (result?.error) {
        entries = [];
        loadError =
            Number(result.error.code) === 404
                ? 'Topic history is no longer available for this channel.'
                : `Failed to load topic history: ${result.error.message || 'Unknown error'}`;
        render();
        return;
    }
    entries = Array.isArray(result) ? result : [];
    render();
}

/**
 * Open the topic-history dialog for a channel.
 * @param {Object} channel - Channel object (at least ``id`` and ``name``)
 * @returns {Promise<void>}
 */
export async function openChannelTopicHistory(channel) {
    if (!channel || channel.id === undefined || channel.id === null) return;
    activeChannel = channel;
    entries = [];
    loadError = null;
    const modal = ensureModal();
    const subtitle = modal.querySelector('#channel-topic-history-subtitle');
    if (subtitle) subtitle.textContent = channel.name ? `#${channel.name}` : '';
    openModal(MODAL_ID);
    await refresh();
}

window.openChannelTopicHistory = openChannelTopicHistory;
