/**
 * @fileoverview Onboarding preset methods.
 * @module api/onboarding
 */

import { request } from './core.js';

/**
 * List onboarding presets.
 * @returns {Promise<ApiResponse<OnboardingPreset[]>>}
 */
async function listOnboardingPresets() {
  return request("GET", "/onboarding/presets");
}

/**
 * Apply an onboarding preset to a server.
 * @param {string|number} serverId
 * @param {string} preset
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function applyOnboardingPreset(serverId, preset) {
  return request("POST", "/onboarding/apply-preset", {
    server_id: serverId,
    preset,
  });
}

export {
  listOnboardingPresets,
  applyOnboardingPreset,
  request,
};