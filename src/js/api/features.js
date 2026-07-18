/**
 * @fileoverview Server feature discovery methods.
 * @module api/features
 */

import { request } from './core.js';

/**
 * Get server features (public discovery endpoint).
 * @returns {Promise<ApiResponse<Object>>}
 */
async function getServerFeatures() {
  return request("GET", "/features", null, true);
}

export {
  getServerFeatures,
};
