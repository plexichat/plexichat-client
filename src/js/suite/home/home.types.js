/** @typedef {'recent'|'pinned'|'shared'|'activity'|'search'|'quick_create'} SuiteHomeSection */

/**
 * @typedef {Object} SuiteHomeQuery
 * @property {number} [limit]
 * @property {string} [cursor]
 * @property {string} [search]
 * @property {string} [appId]
 */

/**
 * @typedef {Object} SuiteHomeItem
 * @property {string} id
 * @property {string} appId
 * @property {string} artifactType
 * @property {string} title
 * @property {string|null} summary
 * @property {string|null} updatedAt
 * @property {string|null} ownerId
 * @property {boolean} pinned
 * @property {boolean} shared
 * @property {string|null} capabilityState
 */

/**
 * @typedef {Object} SuiteHomeState
 * @property {SuiteHomeItem[]} recent
 * @property {SuiteHomeItem[]} pinned
 * @property {SuiteHomeItem[]} shared
 * @property {Object[]} activity
 * @property {boolean} loading
 * @property {boolean} offline
 * @property {string|null} error
 */

export {};
