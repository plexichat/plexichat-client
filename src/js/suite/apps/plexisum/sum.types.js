/** @typedef {'text'|'number'|'boolean'|'date'|'formula'|'error'|'blank'} SumValueType */

/**
 * @typedef {Object} SumWorkbook
 * @property {string} workbookId
 * @property {number|string} artifactId
 * @property {string} title
 * @property {number} currentRevision
 * @property {number} sheetCount
 * @property {number|null} rowCountHint
 * @property {string} indexState
 * @property {string} calculationState
 */

/**
 * @typedef {Object} SumViewportQuery
 * @property {string} workbookId
 * @property {string} sheetId
 * @property {number} rowStart Inclusive row offset.
 * @property {number} rowEnd Exclusive row offset.
 * @property {number} columnStart Inclusive column offset.
 * @property {number} columnEnd Exclusive column offset.
 * @property {number|null} knownRevision
 */

/**
 * @typedef {Object} SumOperation
 * @property {string} operationId Idempotency key.
 * @property {string} workbookId
 * @property {number|string} actorId
 * @property {number} baseRevision
 * @property {number|null} resultRevision
 * @property {string} operationType
 * @property {Object} payload Bounded operation data.
 * @property {number} createdAt
 */

/**
 * Renderers must request bounded viewports and must not materialize an entire
 * million-row workbook. The UI engine is an adapter, not the persistence
 * authority.
 */
export {};
