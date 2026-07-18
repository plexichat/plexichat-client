/**
 * @fileoverview Health, version, status, and capabilities endpoints.
 * @module api/health
 */

import { request } from './core.js';

/**
 * Get health check status.
 * @returns {Promise<ApiResponse<HealthResponse>>}
 */
async function getHealth() {
  return request("GET", "/health");
}

/**
 * Get server version.
 * @returns {Promise<ApiResponse<VersionInfo>>}
 */
async function getVersion() {
  return request("GET", "/version");
}

/**
 * Get server status.
 * @returns {Promise<ApiResponse<StatusInfo>>}
 */
async function getStatus() {
  return request("GET", "/status");
}

/**
 * Get server capabilities.
 * @returns {Promise<ApiResponse<Capabilities>>}
 */
async function getCapabilities() {
  return request("GET", "/capabilities");
}

export {
  getHealth,
  getVersion,
  getStatus,
  getCapabilities,
  request,
};