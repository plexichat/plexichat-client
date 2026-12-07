/**
 * Outcome check for the server-settings Channels tab save.
 *
 * updateServer (like every request()) resolves to `{error}` for a refused
 * save and only throws on a transport failure, so a truthy response object
 * is not success by itself. Kept as plain state with no DOM so the decision
 * can be exercised with scalar stubs.
 *
 * @module modules/servers/parts/channel-settings-save
 */

/**
 * Whether a channel-settings save response means the values were stored.
 * @param {{error?: {message?: string}}|null|undefined} result
 * @returns {boolean}
 */
export function didChannelSettingsSave(result) {
  return Boolean(result) && !result.error;
}
