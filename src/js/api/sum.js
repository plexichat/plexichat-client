/** PlexiSum workbook API. */

import { request } from './core.js';

function boundedLimit(value = 50) {
    return Math.max(1, Math.min(100, Number(value) || 50));
}

async function getSumWorkbooks({ limit = 50, offset = 0, template = false, search = '' } = {}) {
    const params = new URLSearchParams({
        limit: String(boundedLimit(limit)),
        offset: String(Math.max(0, Number(offset) || 0)),
        template: template ? 'true' : 'false',
    });
    const query = String(search || '').trim();
    if (query) params.set('search', query);
    return request('GET', `/suite/sum/workbooks?${params.toString()}`, null, false);
}

async function createSumWorkbook(body = {}) {
    return request('POST', '/suite/sum/workbooks', body, false);
}

async function createSumWorkbookFromTemplate(templateId, body = {}) {
    return request('POST', '/suite/sum/workbooks/from-template', {
        template_id: templateId,
        ...body,
    }, false);
}

async function pinSumWorkbook(workbookId, pinned = true) {
    return request('PATCH', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/pin`, { pinned: Boolean(pinned) }, false);
}

async function setSumWorkbookTemplate(workbookId, isTemplate = true) {
    return request('PATCH', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/template`, { is_template: Boolean(isTemplate) }, false);
}

async function getSumWorkbook(workbookId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}`, null, false);
}

async function deleteSumWorkbook(workbookId) {
    return request('DELETE', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}`, null, false);
}

async function restoreSumWorkbook(workbookId) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/restore`, null, false);
}

async function getSumViewport(workbookId, sheetId, bounds = {}) {
    const params = new URLSearchParams({
        row_start: String(Math.max(0, Number(bounds.rowStart) || 0)),
        row_end: String(Math.max(1, Number(bounds.rowEnd) || 30)),
        column_start: String(Math.max(0, Number(bounds.columnStart) || 0)),
        column_end: String(Math.max(1, Number(bounds.columnEnd) || 12)),
    });
    if (Array.isArray(bounds.filters) && bounds.filters.length) {
        params.set('filters', JSON.stringify(bounds.filters));
    }
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/viewport?${params.toString()}`, null, false);
}

async function setSumConditionalFormat(workbookId, sheetId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/conditional-formats`, body, false);
}

async function deleteSumConditionalFormat(workbookId, sheetId, ruleId) {
    return request('DELETE', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/conditional-formats/${encodeURIComponent(ruleId)}`, null, false);
}

async function listSumConditionalFormats(workbookId, sheetId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/conditional-formats`, null, false);
}

async function setSumFreeze(workbookId, sheetId, freezeRows = 0, freezeColumns = 0) {
    return request('PUT', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/freeze`, {
        freeze_rows: Math.max(0, Number(freezeRows) || 0),
        freeze_columns: Math.max(0, Number(freezeColumns) || 0),
    }, false);
}

async function listSumValidations(workbookId, sheetId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/validations`, null, false);
}

async function setSumValidation(workbookId, sheetId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/validations`, body, false);
}

async function deleteSumValidation(workbookId, sheetId, validationId) {
    return request('DELETE', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/validations/${encodeURIComponent(validationId)}`, null, false);
}

async function sortSumRange(workbookId, sheetId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/sort`, body, false);
}

async function listSumComments(workbookId, sheetId, { row, column } = {}) {
    const params = new URLSearchParams();
    if (row != null && Number.isFinite(Number(row))) params.set('row', String(Math.max(0, Number(row))));
    if (column != null && Number.isFinite(Number(column))) params.set('column', String(Math.max(0, Number(column))));
    const query = params.toString();
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/comments${query ? `?${query}` : ''}`, null, false);
}

async function addSumComment(workbookId, sheetId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/comments`, body, false);
}

async function resolveSumComment(workbookId, commentId, resolved = true) {
    return request('PATCH', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/comments/${encodeURIComponent(commentId)}?resolved=${resolved ? 'true' : 'false'}`, null, false);
}

async function deleteSumComment(workbookId, commentId) {
    return request('DELETE', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/comments/${encodeURIComponent(commentId)}`, null, false);
}

async function getSumPresence(workbookId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/presence`, null, false);
}

async function setSumPresence(workbookId) {
    return request('PUT', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/presence`, null, false);
}

async function exportSumXlsx(workbookId, sheetId = null) {
    const query = sheetId ? `?sheet_id=${encodeURIComponent(String(sheetId))}` : '';
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/xlsx${query}`, null, false);
}

async function importSumXlsx(workbookId, sheetId, base64Content, baseRevision = 0) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/xlsx`, {
        content: String(base64Content),
        base_revision: Number(baseRevision),
    }, false);
}

async function applySumOperation(workbookId, sheetId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/operations`, body, false);
}

async function replaySumOperations(workbookId, { afterRevision = 0, limit = 500 } = {}) {
    const params = new URLSearchParams({
        after_revision: String(Math.max(0, Number(afterRevision) || 0)),
        limit: String(Math.max(1, Math.min(1000, Number(limit) || 500))),
    });
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/operations?${params.toString()}`, null, false);
}

async function createSumSnapshot(workbookId) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/snapshots`, {}, false);
}

async function listSumSnapshots(workbookId, limit = 50) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/snapshots?limit=${boundedLimit(limit)}`, null, false);
}

async function restoreSumSnapshot(workbookId, snapshotId) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`, null, false);
}

async function createSumSheet(workbookId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets`, body, false);
}

async function renameSumSheet(workbookId, sheetId, name) {
    return request('PATCH', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/rename`, { name: String(name) }, false);
}

async function deleteSumSheet(workbookId, sheetId) {
    return request('DELETE', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}`, null, false);
}

async function exportSumCsv(workbookId, sheetId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/csv`, null, false);
}

async function importSumCsv(workbookId, sheetId, content, baseRevision = 0) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/csv`, { content: String(content), base_revision: Number(baseRevision) }, false);
}

async function downloadSumWorkbookFile(workbookId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/file`, null, false);
}

async function uploadSumWorkbookFile(workbookId, base64Content, baseRevision = null) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/file`, {
        content: String(base64Content),
        base_revision: baseRevision,
    }, false);
}

async function listSumGrants(workbookId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/grants`, null, false);
}

async function grantSumWorkbook(workbookId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/grants`, body, false);
}

async function revokeSumGrant(grantId) {
    return request('DELETE', `/suite/sum/grants/${encodeURIComponent(grantId)}`, null, false);
}

async function listSumRangePermissions(workbookId, sheetId) {
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/range-permissions`, null, false);
}

async function setSumRangePermission(workbookId, sheetId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/range-permissions`, body, false);
}

async function removeSumRangePermission(workbookId, rangeId) {
    return request('DELETE', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/range-permissions/${encodeURIComponent(rangeId)}`, null, false);
}

async function listSumFeatures(workbookId, featureType = null) {
    const params = new URLSearchParams();
    if (featureType) params.set('feature_type', String(featureType));
    const query = params.toString();
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/features${query ? `?${query}` : ''}`, null, false);
}

async function createSumFeature(workbookId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/features`, body, false);
}

async function updateSumFeature(workbookId, featureId, body = {}) {
    return request('PATCH', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/features/${encodeURIComponent(featureId)}`, body, false);
}

async function deleteSumFeature(workbookId, featureId) {
    return request('DELETE', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/features/${encodeURIComponent(featureId)}`, null, false);
}

export {
    getSumWorkbooks,
    createSumWorkbook,
    createSumWorkbookFromTemplate,
    pinSumWorkbook,
    setSumWorkbookTemplate,
    getSumWorkbook,
    deleteSumWorkbook,
    restoreSumWorkbook,
    getSumViewport,
    applySumOperation,
    replaySumOperations,
    createSumSnapshot,
    listSumSnapshots,
    restoreSumSnapshot,
    createSumSheet,
    renameSumSheet,
    deleteSumSheet,
    exportSumCsv,
    importSumCsv,
    downloadSumWorkbookFile,
    uploadSumWorkbookFile,
    listSumGrants,
    grantSumWorkbook,
    revokeSumGrant,
    listSumRangePermissions,
    setSumRangePermission,
    removeSumRangePermission,
    setSumConditionalFormat,
    deleteSumConditionalFormat,
    listSumConditionalFormats,
    setSumFreeze,
    listSumValidations,
    setSumValidation,
    deleteSumValidation,
    sortSumRange,
    listSumComments,
    addSumComment,
    resolveSumComment,
    deleteSumComment,
    getSumPresence,
    setSumPresence,
    exportSumXlsx,
    importSumXlsx,
    listSumFeatures,
    createSumFeature,
    updateSumFeature,
    deleteSumFeature,
};
