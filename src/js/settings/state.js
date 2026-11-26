/**
 * Settings Module - Shared State
 * @module settings/state
 */

let currentUser = null;
const sections = null;
const navLinks = null;
let currentPasskeys = [];

/**
 * Sets the current user
 * @param {Object} user - User object
 */
export function setCurrentUser(user) {
    currentUser = user;
}

/**
 * Sets the current passkeys
 * @param {Array} passkeys - Passkeys array
 */
export function setCurrentPasskeys(passkeys) {
    currentPasskeys = passkeys;
}

export { currentUser, sections, navLinks, currentPasskeys };