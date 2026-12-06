/**
 * Unsaved-draft guard for the server-settings Channels tab.
 *
 * Every entry into the Channels tab calls loadChannelSettings(), which
 * rebuilds both selects from the saved server state. Leaving the tab and
 * coming back therefore threw away any un-saved choice without a word. The
 * decision is kept here as plain state with no DOM so it can be exercised
 * with scalar stubs: normalise the sentinel values the API uses for "none",
 * detect a real difference, and fail closed when no confirmer is available.
 *
 * @module modules/servers/parts/channel-settings-draft
 */

export const CHANNEL_SETTINGS_DISCARD_MESSAGE =
  'You have unsaved channel settings. Discard them?';

/**
 * The API stores "no channel" as null, 0 or the string "0"; the selects use
 * the empty string. Treat all of them as the same value so a saved "none"
 * never looks like an unsaved edit.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeChannelSetting(value) {
  if (value == null) return '';
  const raw = String(value).trim();
  return raw === '0' || raw === 'null' || raw === 'undefined' ? '' : raw;
}

/**
 * True when either select differs from the values it was last loaded with.
 * @param {{currentDefaultId?: unknown, currentSystemId?: unknown, savedDefaultId?: unknown, savedSystemId?: unknown}} [state]
 * @returns {boolean}
 */
export function hasUnsavedChannelSettings({
  currentDefaultId,
  currentSystemId,
  savedDefaultId,
  savedSystemId,
} = {}) {
  return normalizeChannelSetting(currentDefaultId) !== normalizeChannelSetting(savedDefaultId)
    || normalizeChannelSetting(currentSystemId) !== normalizeChannelSetting(savedSystemId);
}

/**
 * Decide whether a dirty channel draft may be discarded. Fails closed when no
 * confirmer is available, so choices are never discarded silently.
 * @param {boolean} dirty
 * @param {(message: string) => boolean} [confirmer] e.g. window.confirm
 * @returns {boolean}
 */
export function mayDiscardChannelSettings(dirty, confirmer) {
  if (!dirty) return true;
  if (typeof confirmer !== 'function') return false;
  return confirmer(CHANNEL_SETTINGS_DISCARD_MESSAGE) === true;
}

/**
 * Whether the Channels tab may rebuild its selects. A tab that is not loaded
 * yet always may; a loaded tab must first pass the discard warning.
 * @param {{loaded?: boolean, currentDefaultId?: unknown, currentSystemId?: unknown, savedDefaultId?: unknown, savedSystemId?: unknown, confirmer?: Function}} [state]
 * @returns {boolean}
 */
export function shouldReloadChannelSettings({
  loaded = false,
  currentDefaultId,
  currentSystemId,
  savedDefaultId,
  savedSystemId,
  confirmer,
} = {}) {
  if (!loaded) return true;
  const dirty = hasUnsavedChannelSettings({
    currentDefaultId,
    currentSystemId,
    savedDefaultId,
    savedSystemId,
  });
  return mayDiscardChannelSettings(dirty, confirmer);
}
