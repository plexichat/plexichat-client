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
 * Update current user's profile.
 * @param {Object} data
 * @param {string} [data.bio]
 * @param {Object} [data.social_links]
 * @param {string} [data.pronouns]
 * @param {string} [data.birthday]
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