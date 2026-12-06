/**
 * @fileoverview User profile methods.
 * @module api/profiles
 */

import { request } from './core.js';

/**
 * Get a user's profile.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<UserProfile>>}
 */
async function getUserProfile(userId) {
  return request("GET", `/features/users/${userId}/profile`);
}

/**
 * Update current user's profile (PATCH /features/users/@me/profile).
 * Omitted/null fields are left unchanged; "" clears a text field,
 * [] clears social_links.
 * @param {Object} data
 * @param {string} [data.bio]
 * @param {Array<{platform: string, url: string}>} [data.social_links]
 * @param {string} [data.pronouns]
 * @param {string} [data.location]
 * @param {string} [data.timezone]
 * @param {string} [data.banner_url]
 * @param {string} [data.accent_color] - #RRGGBB; "" clears
 * @param {string} [data.status] - custom status text
 * @param {string} [data.status_emoji]
 * @returns {Promise<ApiResponse<UserProfile>>}
 */
async function updateMyProfile(data) {
  return request("PATCH", "/features/users/@me/profile", data);
}

export {
  getUserProfile,
  updateMyProfile,
  request,
};