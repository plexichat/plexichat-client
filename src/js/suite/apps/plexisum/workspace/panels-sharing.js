/** Versions, snapshots, sharing grants and protected-range panels. */

import { MAX_COLUMNS, MAX_ROWS, cellAddress, displayValue, parseCellAddress } from './helpers.js';
import { listSumGrants, listSumRangePermissions, listSumSnapshots, restoreSumSnapshot, revokeSumGrant, grantSumWorkbook, setSumRangePermission, removeSumRangePermission } from '../../../../api/sum.js';
import { isSheetProtected, isFullSheetProtection } from '../protection.js';
import { createShareLinkCopyButton } from './share-copy.js';
import { validateShareExpiryDays, SHARE_EXPIRY_MAX_DAYS } from './validate-share-expiry.js';
import { inertDialogSiblings } from '../../../../ui/dialog-inert.js';
import { getDateTimeFormatter } from '../../../../ui/format.js';
import { flagFieldError, clearFieldError } from '../../../../app/form-field-errors.js';

// Each sharing panel instance needs its own title id so stacked dialogs never
// share an aria-labelledby target.
let sharingPanelTitleSeq = 0;

/**
 * Remove a hand-built sharing panel and hand keyboard focus back to the
 * control that opened it. These panels focus their Close button on open; with
 * no restore, dismissing one detaches the focused node and leaves
 * document.activeElement on <body>, so keyboard / screen-reader users restart
 * from the top of the workspace. The opener can be detached by a re-render
 * while the panel is open, so only focus it while it is still connected.
 */
function closeSharingPanel(panel, opener) {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
}

// The versions panel renders one row per snapshot. Each row used to call
// `Date.prototype.toLocaleString()`, which constructs a fresh Intl.DateTimeFormat
// on every call, so reopening a panel with many snapshots paid that constructor
// cost once per row. Reuse the shared bounded formatter from ui/format.js: only
// the immutable formatter is cached (one per call site + literal options), the
// date is still passed to .format() on every call, so no label can go stale and
// no caller-supplied value is retained as a key. The options below are the
// ECMA-402 ToDateTimeOptions fill-in for a bare toLocaleString(), keeping the
// emitted text byte-for-byte identical in every locale.
const SNAPSHOT_TIME_FORMAT_KIND = 'plexisum-snapshot-time';
const SNAPSHOT_TIME_FORMAT_OPTIONS = Object.freeze({
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** Format a snapshot timestamp for the versions panel with a shared formatter. */
export function formatSnapshotTime(createdAt) {
    const ms = Number(createdAt) || Date.now();
    return getDateTimeFormatter(SNAPSHOT_TIME_FORMAT_KIND, SNAPSHOT_TIME_FORMAT_OPTIONS).format(new Date(ms));
}


/** Actions shown in the permission matrix, in display order. */
export const PERMISSION_ACTIONS = ['view', 'edit', 'comment', 'share', 'protect'];

/**
 * Build the matrix rows from workbook grants, protected ranges and the
 * current link-share permission. Each cell carries an accessible label.
 */
export function permissionMatrixModel(grants = [], ranges = [], linkPermissions = []) {
    const subjects = (Array.isArray(grants) ? grants : [])
        .filter((grant) => !grant?.revoked_at)
        .map((grant) => ({
            id: String(grant.subject_id),
            label: `User ${grant.subject_id}`,
            kind: 'user',
            permissions: Array.isArray(grant.permissions) ? grant.permissions : [],
        }));
    subjects.push({
        id: 'link',
        label: 'Anyone with the link',
        kind: 'link',
        permissions: Array.isArray(linkPermissions) ? linkPermissions : [],
    });
    if (Array.isArray(ranges) && ranges.length) {
        subjects.push({
            id: 'ranges',
            label: 'Protected ranges',
            kind: 'range',
            permissions: ['protect'],
        });
    }
    const rows = subjects.map((subject) => ({
        ...subject,
        cells: PERMISSION_ACTIONS.map((action) => ({
            action,
            allowed: subject.permissions.includes(action),
            label: `${subject.label}: ${action} ${subject.permissions.includes(action) ? 'allowed' : 'denied'}`,
        })),
    }));
    return { actions: PERMISSION_ACTIONS, rows };
}

export function installSharingPanels(ctx) {
    const { state, root, api } = ctx;

    async function openVersionsPanel() {
            const opener = document.activeElement;
            const panel = document.createElement('div');
            panel.className = 'plexisum-panel';
            panel.setAttribute('role', 'dialog');
            const versionsTitleId = `plexisum-versions-title-${++sharingPanelTitleSeq}`;
            panel.setAttribute('aria-labelledby', versionsTitleId);
            panel.innerHTML = `
                <div class="plexisum-panel-head">
                    <strong id="${versionsTitleId}" role="heading" aria-level="2">Versions & snapshots</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body"></div>
            `;
            const close = panel.querySelector('.plexisum-panel-close');
            close.addEventListener('click', () => closeSharingPanel(panel, opener));
            const body = panel.querySelector('.plexisum-panel-body');
            body.innerHTML = window.renderSpinner('md', 'sweep');
            root.appendChild(panel);
            close.focus?.();
            const result = await listSumSnapshots(state.workbookId);
            body.innerHTML = '';
            if (result?.error) {
                const error = document.createElement('p');
                error.className = 'plexisum-panel-error';
                error.textContent = result.error.message || 'Could not load versions';
                body.appendChild(error);
                return;
            }
            state.snapshots = Array.isArray(result.items) ? result.items : [];
            if (!state.snapshots.length) {
                const empty = document.createElement('p');
                empty.className = 'plexisum-panel-empty';
                empty.textContent = 'No snapshots yet. Use Snapshot to capture a version.';
                body.appendChild(empty);
                return;
            }
            const list = document.createElement('ul');
            list.className = 'plexisum-grant-list';
            for (const snap of state.snapshots) {
                const item = document.createElement('li');
                const label = document.createElement('span');
                const count = Number(snap.cell_count) ? ` · ${snap.cell_count} cells` : '';
                label.textContent = `Revision ${snap.revision || 0} · ${formatSnapshotTime(snap.created_at)}${count}`;
                item.appendChild(label);
                const restore = document.createElement('button');
                restore.type = 'button';
                restore.className = 'btn btn-secondary btn-sm';
                restore.textContent = 'Restore';
                restore.addEventListener('click', async () => {
                    restore.disabled = true;
                    const resultRestore = await restoreSumSnapshot(state.workbookId, snap.id);
                    if (resultRestore?.error) {
                        restore.disabled = false;
                        window.showToast(`Could not restore: ${resultRestore.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    state.revision = Number(resultRestore.current_revision) || state.revision;
                    window.showToast(`Restored revision ${snap.revision || 0}`, 'success');
                    closeSharingPanel(panel, opener);
                    await api.loadViewport();
                });
                item.appendChild(restore);
                list.appendChild(item);
            }
            body.appendChild(list);
        }

    async function openSharePanel() {
            const opener = document.activeElement;
            await api.loadGrants();
            const panel = document.createElement('div');
            panel.className = 'plexisum-panel';
            panel.setAttribute('role', 'dialog');
            const sharePanelTitleId = `plexisum-share-title-${++sharingPanelTitleSeq}`;
            panel.setAttribute('aria-labelledby', sharePanelTitleId);
            panel.innerHTML = `
                <div class="plexisum-panel-head">
                    <strong id="${sharePanelTitleId}" role="heading" aria-level="2">Share workbook</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body"></div>
            `;
            const close = panel.querySelector('.plexisum-panel-close');
            close.addEventListener('click', () => closeSharingPanel(panel, opener));
            const body = panel.querySelector('.plexisum-panel-body');
            api.renderGrantList(body);
            const matrixBtn = document.createElement('button');
            matrixBtn.type = 'button';
            matrixBtn.className = 'btn btn-secondary btn-sm plexisum-open-matrix';
            matrixBtn.textContent = 'View permission matrix…';
            matrixBtn.addEventListener('click', () => api.openPermissionMatrixPanel());
            body.appendChild(matrixBtn);
            root.appendChild(panel);
            close.focus?.();
        }

    function renderGrantList(body) {
            body.innerHTML = '';
            const form = document.createElement('div');
            form.className = 'plexisum-grant-form';
            const userId = document.createElement('input');
            // Text (not number): a 64-bit snowflake loses precision as a Number.
            userId.type = 'text';
            userId.inputMode = 'numeric';
            userId.placeholder = 'User ID';
            userId.setAttribute('aria-label', 'User ID to share with');
            userId.id = 'plexisum-grant-user-id';
            const userIdError = document.createElement('small');
            userIdError.id = 'plexisum-grant-user-id-error';
            userIdError.className = 'plexisum-grant-form-error';
            userIdError.setAttribute('role', 'alert');
            const perms = document.createElement('select');
            perms.setAttribute('aria-label', 'Permission level');
            perms.innerHTML = '<option value="view">View</option><option value="edit">Edit</option>';
            const share = document.createElement('button');
            share.type = 'button';
            share.className = 'btn btn-primary btn-sm';
            share.textContent = 'Share';
            share.addEventListener('click', async () => {
                const subjectId = String(userId.value).trim();
                if (!/^\d+$/.test(subjectId) || BigInt(subjectId) < 1n) {
                    flagFieldError(userId.id, userIdError.id, 'Enter a valid user ID');
                    window.showToast('Enter a valid user ID', 'warning');
                    return;
                }
                const result = await grantSumWorkbook(state.workbookId, {
                    subject_id: subjectId,
                    permissions: [perms.value],
                    expires_at: null,
                });
                if (result?.error) {
                    window.showToast(`Could not share: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                clearFieldError(userId.id, userIdError.id);
                window.showToast('Workbook shared', 'success');
                await api.loadGrants();
                api.renderGrantList(body);
            });
            form.append(userId, perms, share, userIdError);
            body.appendChild(form);

            const list = document.createElement('ul');
            list.className = 'plexisum-grant-list';
            for (const grant of state.grants) {
                const item = document.createElement('li');
                const label = document.createElement('span');
                label.textContent = `User ${grant.subject_id} — ${(grant.permissions || []).join(', ')}${grant.revoked_at ? ' (revoked)' : ''}`;
                item.appendChild(label);
                if (!grant.revoked_at) {
                    const revoke = document.createElement('button');
                    revoke.type = 'button';
                    revoke.className = 'btn btn-danger btn-sm';
                    revoke.textContent = 'Revoke';
                    revoke.addEventListener('click', async () => {
                        const result = await revokeSumGrant(grant.id);
                        if (result?.error) {
                            window.showToast(`Could not revoke: ${result.error.message || 'request failed'}`, 'error');
                            return;
                        }
                        window.showToast('Share revoked', 'success');
                        await api.loadGrants();
                        api.renderGrantList(body);
                    });
                    item.appendChild(revoke);
                }
                list.appendChild(item);
            }
            body.appendChild(list);
        }

    async function loadGrants() {
            const result = await listSumGrants(state.workbookId);
            if (!result?.error) {
                state.grants = Array.isArray(result.items) ? result.items : [];
            }
        }

    async function openRangePanel() {
            const opener = document.activeElement;
            await api.loadRanges();
            const panel = document.createElement('div');
            panel.className = 'plexisum-panel';
            panel.setAttribute('role', 'dialog');
            const rangeTitleId = `plexisum-range-title-${++sharingPanelTitleSeq}`;
            panel.setAttribute('aria-labelledby', rangeTitleId);
            panel.innerHTML = `
                <div class="plexisum-panel-head">
                    <strong id="${rangeTitleId}" role="heading" aria-level="2">Range permissions</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body"></div>
            `;
            const close = panel.querySelector('.plexisum-panel-close');
            close.addEventListener('click', () => closeSharingPanel(panel, opener));
            const body = panel.querySelector('.plexisum-panel-body');
            api.renderRangeList(body);
            root.appendChild(panel);
            close.focus?.();
        }

    function renderRangeList(body) {
            body.innerHTML = '';
            const form = document.createElement('div');
            form.className = 'plexisum-grant-form';
            const range = document.createElement('input');
            range.type = 'text';
            range.placeholder = 'e.g. A1:C10';
            range.setAttribute('aria-label', 'Range to protect');
            range.id = 'plexisum-range-permission-input';
            const rangeError = document.createElement('small');
            rangeError.id = 'plexisum-range-permission-error';
            rangeError.className = 'plexisum-grant-form-error';
            rangeError.setAttribute('role', 'alert');
            const perm = document.createElement('select');
            perm.setAttribute('aria-label', 'Permission');
            perm.innerHTML = '<option value="read_only">Read only</option><option value="editable">Editable</option>';
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'btn btn-primary btn-sm';
            apply.textContent = 'Protect';
            apply.addEventListener('click', async () => {
                const bounds = api.parseRangeBounds(range.value);
                if (!bounds) {
                    flagFieldError(range.id, rangeError.id, 'Enter a valid range like A1:C10');
                    window.showToast('Enter a valid range like A1:C10', 'warning');
                    return;
                }
                const result = await setSumRangePermission(state.workbookId, state.activeSheetId, {
                    row_start: bounds.rowStart,
                    row_end: bounds.rowEnd,
                    column_start: bounds.columnStart,
                    column_end: bounds.columnEnd,
                    permission: perm.value,
                });
                if (result?.error) {
                    window.showToast(`Could not protect range: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                clearFieldError(range.id, rangeError.id);
                window.showToast('Range permission saved', 'success');
                await api.loadRanges();
                api.renderRangeList(body);
            });
            form.append(range, perm, apply, rangeError);
            body.appendChild(form);

            // Sheet-level protection: protect or unprotect the entire sheet by
            // toggling a full-sheet read-only range (row 0..MAX_ROWS,
            // col 0..MAX_COLUMNS). The server treats this exactly like any other
            // protected range, so the existing enforcement path applies.
            const sheetProtection = document.createElement('div');
            sheetProtection.className = 'plexisum-panel-hint';
            const sheetProtected = isSheetProtected(state.ranges, MAX_ROWS, MAX_COLUMNS);
            const sheetBtn = document.createElement('button');
            sheetBtn.type = 'button';
            sheetBtn.className = 'btn btn-secondary btn-sm';
            sheetBtn.textContent = sheetProtected ? 'Unprotect entire sheet' : 'Protect entire sheet';
            sheetBtn.setAttribute('aria-label', sheetBtn.textContent);
            sheetBtn.addEventListener('click', async () => {
                if (sheetProtected) {
                    // Remove the full-sheet protection range if present.
                    const full = state.ranges.find((r) =>
                        isFullSheetProtection(r, MAX_ROWS, MAX_COLUMNS)
                    );
                    if (full) {
                        const del = await removeSumRangePermission(state.workbookId, full.id);
                        if (del?.error) {
                            window.showToast(`Could not unprotect sheet: ${del.error.message || 'request failed'}`, 'error');
                            return;
                        }
                    }
                } else {
                    const result = await setSumRangePermission(state.workbookId, state.activeSheetId, {
                        row_start: 0,
                        row_end: MAX_ROWS,
                        column_start: 0,
                        column_end: MAX_COLUMNS,
                        permission: 'read_only',
                    });
                    if (result?.error) {
                        window.showToast(`Could not protect sheet: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                }
                window.showToast(sheetProtected ? 'Sheet unprotected' : 'Sheet protected', 'success');
                await api.loadRanges();
                api.renderRangeList(body);
            });
            sheetProtection.appendChild(sheetBtn);
            body.appendChild(sheetProtection);
            body.appendChild(document.createElement('hr'));

            const list = document.createElement('ul');
            list.className = 'plexisum-grant-list';
            for (const rng of state.ranges) {
                const item = document.createElement('li');
                const label = document.createElement('span');
                const from = cellAddress(rng.row_start, rng.column_start);
                const to = cellAddress(rng.row_end - 1, rng.column_end - 1);
                label.textContent = `${from}:${to} — ${rng.permission === 'read_only' ? 'Read only' : 'Editable'}`;
                item.appendChild(label);
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Remove';
                remove.addEventListener('click', async () => {
                    const result = await removeSumRangePermission(state.workbookId, rng.id);
                    if (result?.error) {
                        window.showToast(`Could not remove: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    window.showToast('Range permission removed', 'success');
                    await api.loadRanges();
                    api.renderRangeList(body);
                });
                item.appendChild(remove);
                list.appendChild(item);
            }
            body.appendChild(list);
        }

    function parseRangeBounds(text) {
            const parts = String(text || '').trim().split(':');
            if (parts.length !== 2) return null;
            const from = parseCellAddress(parts[0]);
            const to = parseCellAddress(parts[1]);
            if (!from || !to) return null;
            const rowStart = Math.min(from.row, to.row);
            const rowEnd = Math.max(from.row, to.row) + 1;
            const columnStart = Math.min(from.column, to.column);
            const columnEnd = Math.max(from.column, to.column) + 1;
            if (rowEnd - rowStart > MAX_ROWS || columnEnd - columnStart > MAX_COLUMNS) return null;
    return { rowStart, rowEnd, columnStart, columnEnd };
    }

    async function loadRanges() {
    const result = await listSumRangePermissions(state.workbookId, state.activeSheetId);
    if (!result?.error) {
        state.ranges = Array.isArray(result.items) ? result.items : [];
    }
    }

    function readRangeData() {
    const { startRow, startColumn, endRow, endColumn } = state.selectedRange;
    const r0 = Math.min(startRow, endRow);
    const r1 = Math.max(startRow, endRow);
    const c0 = Math.min(startColumn, endColumn);
    const c1 = Math.max(startColumn, endColumn);
    const data = [];
    for (let r = r0; r <= r1; r += 1) {
        const row = [];
        for (let c = c0; c <= c1; c += 1) {
            const cell = state.cells.get(api.cellKey(r, c));
            row.push(cell ? displayValue(cell) : '');
        }
        data.push(row);
    }
    return { data, rowStart: r0, columnStart: c0, rowEnd: r1, columnEnd: c1 };
    }

    function renderTable(grid) {
    // A column whose non-empty data cells all read as numbers is a numeric
    // column: classify it once per render so CSS can right-align the digits
    // and switch to tabular figures. Header cells are data-driven too (the
    // first row is the header), so they are classified but never counted.
    const isNumericValue = (value) => {
        if (typeof value === 'number') return Number.isFinite(value);
        const text = String(value == null ? '' : value).trim();
        if (!text) return false;
        // Optional sign, currency symbol, thousands-grouped integer,
        // optional decimal part and optional percent sign. Dates, ids and
        // values with units stay text.
        return /^[-+]?\s*[$€£¥]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*%?$/.test(text);
    };
    const columnCount = grid.reduce(
        (max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0,
    );
    const numericColumns = new Set();
    for (let column = 0; column < columnCount; column += 1) {
        let seen = 0;
        let numeric = 0;
        for (let row = 1; row < grid.length; row += 1) {
            const value = Array.isArray(grid[row]) ? grid[row][column] : undefined;
            if (String(value == null ? '' : value).trim() === '') continue;
            seen += 1;
            if (isNumericValue(value)) numeric += 1;
        }
        if (seen > 0 && numeric === seen) numericColumns.add(column);
    }
    const table = document.createElement('table');
    table.className = 'plexisum-data-table';
    table.setAttribute('aria-label', 'Data table');
    const thead = document.createElement('thead');
    const tbody = document.createElement('tbody');
    grid.forEach((row, rIdx) => {
        const tr = document.createElement('tr');
        row.forEach((value, column) => {
            const cell = document.createElement(rIdx === 0 ? 'th' : 'td');
            if (rIdx === 0) cell.scope = 'col';
            if (numericColumns.has(column)) cell.classList.add('is-numeric');
            cell.textContent = value == null ? '' : String(value);
            tr.appendChild(cell);
        });
        (rIdx === 0 ? thead : tbody).appendChild(tr);
    });
    table.append(thead, tbody);
    return table;
    }


    /** Accessible permission matrix in a focus-trapped in-app dialog. */
    function openPermissionMatrixPanel() {
    const opener = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'plexisum-dialog-backdrop';
    const dialog = document.createElement('div');
    dialog.className = 'plexisum-dialog plexisum-permission-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Permission matrix and link sharing');
    dialog.setAttribute('tabindex', '-1');
    dialog.setAttribute('aria-labelledby', 'plexisum-permission-matrix-title');

    const head = document.createElement('div');
    head.className = 'plexisum-dialog-head';
    const heading = document.createElement('strong');
    heading.id = 'plexisum-permission-matrix-title';
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
    heading.textContent = 'Permissions';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn plexisum-dialog-close';
    closeBtn.setAttribute('aria-label', 'Close permission matrix');
    closeBtn.textContent = '×';
    head.append(heading, closeBtn);

    const body = document.createElement('div');
    body.className = 'plexisum-dialog-body';
    const actionsEl = document.createElement('div');
    actionsEl.className = 'plexisum-dialog-actions';
    dialog.append(head, body, actionsEl);
    backdrop.appendChild(dialog);
    root.appendChild(backdrop);

    let closed = false;
    const releaseTrap = api.trapFocus(dialog);
    // The opener is a sibling of the backdrop. Move focus into the dialog
    // before hiding the page behind it, otherwise the still-focused opener is
    // left inside inert + aria-hidden content. The shared setter's restore is
    // idempotent and close() is guarded, so every dismissal path releases it
    // exactly once.
    let restoreInert = () => {};
    let inertActivated = false;
    const activateInert = () => {
        if (inertActivated) return;
        inertActivated = true;
        restoreInert = inertDialogSiblings(backdrop);
    };
    const close = () => {
        if (closed) return;
        closed = true;
        releaseTrap();
        restoreInert();
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
    dialog.__onCancel = close;
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) close(); });

    let linkPermissions = [];
    let linkUrl = '';
    const tableHost = document.createElement('div');
    tableHost.className = 'plexisum-permission-table-host';
    body.appendChild(tableHost);

    const renderMatrix = () => {
        const model = permissionMatrixModel(state.grants || [], state.ranges || [], linkPermissions);
        const table = document.createElement('table');
        table.className = 'plexisum-permission-table';
        // The table needs its own accessible name so assistive tech can
        // identify it independently of the surrounding dialog (mirrors the
        // PlexiStash permission matrix).
        table.setAttribute('aria-label', 'Permission matrix');
        const headRow = document.createElement('tr');
        const corner = document.createElement('th');
        corner.scope = 'col';
        corner.textContent = 'Subject';
        headRow.appendChild(corner);
        for (const action of model.actions) {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = action[0].toUpperCase() + action.slice(1);
            headRow.appendChild(th);
        }
        const thead = document.createElement('thead');
        thead.appendChild(headRow);
        const tbody = document.createElement('tbody');
        for (const row of model.rows) {
            const tr = document.createElement('tr');
            const rowHead = document.createElement('th');
            rowHead.scope = 'row';
            rowHead.textContent = row.label;
            tr.appendChild(rowHead);
            for (const cell of row.cells) {
                const td = document.createElement('td');
                td.className = cell.allowed ? 'is-allowed' : 'is-denied';
                const mark = document.createElement('input');
                mark.type = 'checkbox';
                mark.checked = cell.allowed;
                mark.disabled = true;
                mark.setAttribute('aria-label', cell.label);
                td.appendChild(mark);
                tr.appendChild(td);
            }
            tbody.appendChild(tr);
        }
        table.append(thead, tbody);
        tableHost.replaceChildren(table);
    };

    const linkForm = document.createElement('div');
    linkForm.className = 'plexisum-builder-form';
    const perm = document.createElement('select');
    perm.setAttribute('aria-label', 'Link permission');
    perm.innerHTML = PERMISSION_ACTIONS.map((action) => `<option value="${action}">${action}</option>`).join('');
    const expiry = document.createElement('input');
    expiry.type = 'number';
    expiry.min = '1';
    expiry.max = String(SHARE_EXPIRY_MAX_DAYS);
    expiry.value = '7';
    expiry.setAttribute('aria-label', 'Link expiry in days');
    expiry.id = 'plexisum-share-expiry-days';
    // The error lives only on this dialog instance, which is built fresh each
    // time the panel opens, so a stale message cannot survive an account or
    // workbook switch. The shared field-error helper links it to the input,
    // announces it and moves focus there; it clears on the first correction.
    const expiryError = document.createElement('div');
    expiryError.className = 'error-message';
    expiryError.id = 'plexisum-share-expiry-error';
    expiryError.setAttribute('aria-live', 'polite');
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'btn btn-primary btn-sm';
    create.textContent = 'Create link';
    linkForm.append(perm, expiry, expiryError, create);
    body.appendChild(linkForm);

    const linkResult = document.createElement('div');
    linkResult.className = 'plexisum-link-result';
    body.appendChild(linkResult);
    const renderLink = () => {
        linkResult.innerHTML = '';
        linkForm.querySelectorAll('.plexisum-link-action').forEach((el) => el.remove());
        if (!linkUrl) return;
        const field = document.createElement('input');
        field.type = 'text';
        field.readOnly = true;
        field.value = linkUrl;
        field.setAttribute('aria-label', 'Shareable link');
        const copy = createShareLinkCopyButton(linkUrl);
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.className = 'btn btn-danger btn-sm plexisum-link-action';
        revoke.textContent = 'Revoke link';
        revoke.addEventListener('click', async () => {
            const ok = await api.showConfirm({
                title: 'Revoke link?',
                message: 'Anyone using this link will lose access immediately.',
                confirmLabel: 'Revoke',
                danger: true,
            });
            if (!ok) return;
            linkUrl = '';
            linkPermissions = [];
            renderMatrix();
            renderLink();
        });
        linkForm.append(copy, revoke);
        linkResult.appendChild(field);
    };

    create.addEventListener('click', () => {
        // Clear any previous message first so a corrected re-submit cannot
        // leave a stale inline error behind.
        clearFieldError(expiry.id, expiryError.id);
        const validation = validateShareExpiryDays(expiry.value);
        if (!validation.ok) {
            flagFieldError(expiry.id, expiryError.id, validation.error);
            return;
        }
        const days = validation.value;
        const origin = window.location?.origin || '';
        linkPermissions = [perm.value];
        linkUrl = `${origin}/suite/sum/share/${encodeURIComponent(state.workbookId)}?p=${encodeURIComponent(perm.value)}&e=${days}`;
        renderMatrix();
        renderLink();
        api.setStatus('Share link created', 'success');
    });

    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn btn-secondary btn-sm';
    done.textContent = 'Done';
    done.addEventListener('click', close);
    actionsEl.appendChild(done);

    renderMatrix();
    linkForm.querySelector('select')?.focus();
    activateInert();
    }

    Object.assign(api, { openVersionsPanel, openSharePanel, renderGrantList, loadGrants, openRangePanel, renderRangeList, parseRangeBounds, loadRanges, readRangeData, renderTable, openPermissionMatrixPanel });
}
