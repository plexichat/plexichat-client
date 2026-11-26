/** @typedef {'file'|'link'|'note'|'shortcut'} StashItemType */
/** @typedef {'personal'|'server'} StashScope */
/** @typedef {'view_metadata'|'preview'|'download'|'edit'|'move'|'share'|'delete'|'manage_versions'} StashPermission */

/**
 * @typedef {Object} StashItem
 * @property {string} itemId
 * @property {number|string} ownerId
 * @property {StashItemType} itemType
 * @property {string} title
 * @property {string|null} description
 * @property {StashScope} scope
 * @property {number|string|null} serverId
 * @property {string|null} collectionId
 * @property {string|null} mediaObjectId
 * @property {string|null} currentVersionId
 * @property {Object} metadata
 * @property {string[]} tags
 */

/**
 * @typedef {Object} StashListQuery
 * @property {string|null} collectionId
 * @property {string|null} cursor
 * @property {string|null} search
 * @property {string|null} tag
 * @property {boolean} [favoritesOnly]
 * @property {number} [limit]
 */

/**
 * The client never treats an item card, route, or capability as authorization.
 * All Stash mutations and downloads must go through the authenticated API.
 */
export {};
