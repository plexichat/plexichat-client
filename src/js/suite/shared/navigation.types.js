/**
 * @typedef {Object} SuiteRouteContext
 * @property {string} app
 * @property {string|null} artifact
 * @property {string|null} server
 * @property {string|null} channel
 * @property {string|null} conversation
 * @property {'workspace'|'embedded'} mode
 * @property {string|null} returnPath Same-origin validated path only.
 */

/**
 * @typedef {Object} SuiteNavigationRequest
 * @property {string} appId
 * @property {string|null} objectId
 * @property {'workspace'|'embedded'} mode
 * @property {string|null} returnPath
 * @property {string|null} serverId
 * @property {string|null} channelId
 * @property {string|null} conversationId
 */

/**
 * A navigation implementation must reject unknown app IDs, malformed IDs,
 * cross-origin return URLs, and contexts that are not authorized by the
 * backend. Navigation state is convenience; server authorization is final.
 */
export {};
