/** PlexiSum workbook API. */

import { request } from './core.js';

function boundedLimit(value = 50) {
    return Math.max(1, Math.min(100, Number(value) || 50));
}

async function getSumWorkbooks({ limit = 50, offset = 0 } = {}) {
    const params = new URLSearchParams({
        limit: String(boundedLimit(limit)),
        offset: String(Math.max(0, Number(offset) || 0)),
    });
    return request('GET', `/suite/sum/workbooks?${params.toString()}`, null, false);
}

async function createSumWorkbook(body = {}) {
    return request('POST', '/suite/sum/workbooks', body, false);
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
    return request('GET', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/viewport?${params.toString()}`, null, false);
}

async function applySumOperation(workbookId, sheetId, body = {}) {
    return request('POST', `/suite/sum/workbooks/${encodeURIComponent(workbookId)}/sheets/${encodeURIComponent(sheetId)}/operations`, body, false);
}

export {
    getSumWorkbooks,
    createSumWorkbook,
    getSumWorkbook,
    deleteSumWorkbook,
    restoreSumWorkbook,
    getSumViewport,
    applySumOperation,
};
