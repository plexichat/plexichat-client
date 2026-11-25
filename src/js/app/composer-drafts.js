/**
 * Per-channel composer draft persistence.
 *
 * The shell owns a single #message-input textarea that is shared by every
 * channel. Without draft memory, switching channels (or reloading the tab)
 * silently discards whatever the user had typed. This module keeps one draft
 * per channel, partitioned by the signed-in account, so a draft survives
 * navigation and can never be restored into another channel or another
 * account's composer.
 *
 * All storage goes through the guarded helpers in ../storage.js: a blocked or
 * full localStorage degrades to session-only drafts instead of throwing out
 * of an input handler.
 */

import { readJsonStorage, writeJsonStorage } from '../storage.js';

const STORAGE_KEY = 'plexichat-composer-drafts';

/** Longest draft kept per channel (UTF-16 units). Longer input is truncated. */
export const MAX_DRAFT_LENGTH = 8000;
/** Most channels remembered; least-recently-updated draft is evicted first. */
export const MAX_DRAFT_CHANNELS = 24;
/** Keep serialized drafts well under storage.js's 256 KiB hard bound. */
const STORAGE_BUDGET = 200 * 1024;

/**
 * Account id for the current scope, or '' when there is no signed-in user.
 * Channel ids are reused across accounts, so drafts must be partitioned by
 * this value before they can be restored into the shared textarea.
 * @returns {string}
 */
export function draftAccountScope() {
  try {
    const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    const user = state && state.currentUser;
    const id = user && (user.id != null ? user.id : user.user_id);
    return id == null ? '' : String(id);
  } catch {
    return '';
  }
}

/**
 * Shape guard for the persisted map: { [scope]: { [channelId]: string } }.
 * Rejecting a malformed payload here makes readJsonStorage remove it, so a
 * corrupt draft never reaches the composer.
 * @param {*} value
 * @returns {boolean}
 */
function isValidPayload(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const scope of Object.keys(value)) {
    const perAccount = value[scope];
    if (!perAccount || typeof perAccount !== 'object' || Array.isArray(perAccount)) return false;
    for (const channel of Object.keys(perAccount)) {
      if (typeof perAccount[channel] !== 'string') return false;
    }
  }
  return true;
}

let _scope = null;
/** @type {Record<string, Record<string, string>>|null} */
let _allDrafts = null;

/**
 * Load (once per account) and align the in-memory map with the current user.
 * A same-tab account switch therefore cannot expose the previous account's
 * drafts, even when the two accounts share a channel id.
 * @returns {string} the now-current account scope
 */
function _syncScope() {
  const scope = draftAccountScope();
  if (scope === _scope && _allDrafts !== null) {
    if (!_allDrafts[scope]) _allDrafts[scope] = Object.create(null);
    return scope;
  }
  _scope = scope;

  const stored = readJsonStorage(STORAGE_KEY, isValidPayload, {});
  // Null-prototype maps: an account or channel id of "__proto__" must never
  // reparent the store or write through to Object.prototype.
  _allDrafts = Object.create(null);
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const savedScope of Object.keys(stored)) {
      const perAccount = stored[savedScope];
      if (!perAccount || typeof perAccount !== 'object' || Array.isArray(perAccount)) continue;
      const clean = Object.create(null);
      for (const channel of Object.keys(perAccount)) {
        const text = perAccount[channel];
        if (typeof text === 'string' && text.length <= MAX_DRAFT_LENGTH) {
          clean[channel] = text;
        }
      }
      _allDrafts[savedScope] = clean;
    }
  }
  if (!_allDrafts[scope]) _allDrafts[scope] = Object.create(null);
  return scope;
}

/** Drop least-recently-updated drafts until the serialized map fits the budget. */
function _trimToBudget() {
  let raw;
  try {
    raw = JSON.stringify(_allDrafts);
  } catch {
    return;
  }
  if (raw.length <= STORAGE_BUDGET) return;

  for (;;) {
    // Prefer evicting from the current account; other accounts are not dirty.
    let victimScope = _scope;
    let victim = _allDrafts[victimScope] && Object.keys(_allDrafts[victimScope])[0];
    if (!victim) {
      for (const scope of Object.keys(_allDrafts)) {
        const ids = Object.keys(_allDrafts[scope]);
        if (ids.length) {
          victimScope = scope;
          victim = ids[0];
          break;
        }
      }
    }
    if (!victim) return;
    delete _allDrafts[victimScope][victim];
    try {
      raw = JSON.stringify(_allDrafts);
    } catch {
      return;
    }
    if (raw.length <= STORAGE_BUDGET) return;
  }
}

function _persist() {
  _trimToBudget();
  writeJsonStorage(STORAGE_KEY, _allDrafts, isValidPayload);
}

/**
 * Save the composer text for a channel. Passing an empty string removes the
 * draft, so a channel the user left blank never shows a stale draft on return.
 * Updating an existing channel re-inserts it to refresh LRU recency.
 *
 * @param {string|number} channelId
 * @param {string} text
 */
export function saveDraft(channelId, text) {
  if (channelId == null || channelId === '') return;
  const scope = _syncScope();
  const perAccount = _allDrafts[scope];
  const cid = String(channelId);
  const normalized = typeof text === 'string' ? text : '';

  if (normalized === '') {
    if (!Object.prototype.hasOwnProperty.call(perAccount, cid)) return;
    delete perAccount[cid];
  } else {
    const value = normalized.length > MAX_DRAFT_LENGTH
      ? normalized.slice(0, MAX_DRAFT_LENGTH)
      : normalized;
    delete perAccount[cid];
    perAccount[cid] = value;
    const ids = Object.keys(perAccount);
    while (ids.length > MAX_DRAFT_CHANNELS) {
      delete perAccount[ids.shift()];
    }
  }
  _persist();
}

/**
 * Saved draft for a channel, or '' when there is none. Never falls back to a
 * draft from a different channel or account.
 * @param {string|number} channelId
 * @returns {string}
 */
export function loadDraft(channelId) {
  if (channelId == null || channelId === '') return '';
  const scope = _syncScope();
  const text = _allDrafts[scope][String(channelId)];
  return typeof text === 'string' ? text : '';
}

/**
 * Remove a single channel's draft. Called after a successful send so a sent
 * message is not offered again on the next visit.
 * @param {string|number} channelId
 */
export function clearDraft(channelId) {
  if (channelId == null || channelId === '') return;
  const scope = _syncScope();
  const cid = String(channelId);
  const perAccount = _allDrafts[scope];
  if (!Object.prototype.hasOwnProperty.call(perAccount, cid)) return;
  delete perAccount[cid];
  _persist();
}

/**
 * Capture the outgoing channel's current composer text and return the draft
 * waiting for the incoming channel. Used by selectChannel before it swaps the
 * shared textarea, so no keystroke is lost and the incoming channel starts
 * from its own draft (or an empty box) rather than the previous channel's text.
 *
 * @param {string|number|null} outgoingChannelId
 * @param {string} outgoingText
 * @param {string|number|null} incomingChannelId
 * @returns {string} the incoming channel's saved draft
 */
export function swapDraft(outgoingChannelId, outgoingText, incomingChannelId) {
  if (outgoingChannelId != null && outgoingChannelId !== '') {
    saveDraft(outgoingChannelId, outgoingText);
  }
  return loadDraft(incomingChannelId);
}

/**
 * Drop every stored draft (e.g. on sign-out) so one account's half-typed
 * messages are never recoverable by the next person on the device.
 */
export function clearAllDrafts() {
  _scope = draftAccountScope();
  _allDrafts = Object.create(null);
  _allDrafts[_scope] = Object.create(null);
  writeJsonStorage(STORAGE_KEY, {}, isValidPayload);
}
