/**
 * PlexiSum live-workspace conflict surfaces.
 *
 * The live (Univer) workspace surfaces a write conflict — a 409 that survived
 * the single revision retry on cell ops, CSV/XLSX import, or workbook upload —
 * as a persistent banner offering to reload the authoritative server copy.
 * This mirrors the local viewer's merge-conflict banner. The DOM lives here so
 * it can be unit-tested without pulling in the whole workspace.
 *
 * For conflicts that carry actual cell data, ``buildCellDiff`` produces a
 * per-cell side-by-side diff and ``renderConflictResolver`` lets the user
 * accept a value cell by cell while every decision is written to an audit
 * trail. All the decision logic is pure and exported for focused tests.
 *
 * @param {{message: string, onReload?: Function, onDismiss?: Function}} [options]
 * @returns {HTMLElement} a ``.plexisum-conflict-banner`` element (hidden until
 *   the workspace adds ``is-open``).
 */
export function renderConflictBanner({ message, onReload, onDismiss } = {}) {
    const banner = document.createElement('div');
    banner.className = 'plexisum-conflict-banner';
    banner.setAttribute('role', 'alert');
    banner.setAttribute('aria-live', 'assertive');

    const copy = document.createElement('span');
    copy.className = 'plexisum-conflict-copy';
    copy.textContent = message;
    banner.appendChild(copy);

    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'btn btn-secondary btn-sm';
    reload.textContent = 'Reload from server';
    reload.setAttribute('aria-label', 'Reload the workbook from the server');
    reload.addEventListener('click', () => onReload?.());
    banner.appendChild(reload);

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'icon-btn plexisum-conflict-dismiss';
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', 'Dismiss conflict notice');
    dismiss.addEventListener('click', () => onDismiss?.());
    banner.appendChild(dismiss);

    return banner;
}

// ── per-cell conflict diffing ────────────────────────────────────────────────

function columnLabel(index) {
    let label = '';
    let n = Number(index) + 1;
    while (n > 0) {
        const remainder = (n - 1) % 26;
        label = String.fromCharCode(65 + remainder) + label;
        n = Math.floor((n - 1) / 26);
    }
    return label;
}

/** Human-readable text for a cell (formula, computed error or raw value). */
export function cellDisplayText(cell) {
    if (!cell) return '(empty)';
    if (cell.value_type === 'formula') {
        const computed = cell.computed;
        if (computed && typeof computed === 'object' && computed.error != null) return String(computed.error);
        if (computed !== undefined && computed !== null) return String(computed);
        return cell.formula ? `=${cell.formula}` : '(empty)';
    }
    if (cell.value_type === 'blank' || cell.value == null || cell.value === '') return '(empty)';
    if (cell.value_type === 'boolean') return cell.value ? 'TRUE' : 'FALSE';
    return String(cell.value);
}

/** Canonical signature used to decide whether two cell versions differ. */
function signature(cell) {
    if (!cell) return 'null';
    return JSON.stringify([
        cell.value_type ?? null,
        cell.value ?? null,
        cell.formula ?? null,
        cell.style ?? null,
    ]);
}

function toCellArray(cells) {
    if (!cells) return [];
    if (Array.isArray(cells)) return cells.filter(Boolean);
    if (typeof cells.values === 'function') return [...cells.values()].filter(Boolean);
    return [];
}

/** Coordinates from a cell, supporting the workspace's packed numeric keys. */
function coordinates(cell, key, columnsPerRow = 16_384) {
    if (cell && Number.isFinite(Number(cell.row)) && Number.isFinite(Number(cell.column))) {
        return { row: Number(cell.row), column: Number(cell.column) };
    }
    const numeric = Number(key);
    if (Number.isFinite(numeric)) {
        return { row: Math.floor(numeric / columnsPerRow), column: numeric % columnsPerRow };
    }
    const text = String(key ?? '');
    const sep = text.indexOf(':');
    if (sep >= 0) return { row: Number(text.slice(0, sep)), column: Number(text.slice(sep + 1)) };
    return { row: NaN, column: NaN };
}

/**
 * Build the per-cell side-by-side diff between a local (optimistic) cell map
 * and the authoritative server cell list. Only cells whose signatures differ
 * are conflicts; a cell present on one side only is a conflict too.
 *
 * @param {Map|Array} localCells
 * @param {Map|Array} serverCells
 * @returns {Array<{key:string,row:number,column:number,address:string,local:*,server:*,localText:string,serverText:string}>}
 */
export function buildCellDiff(localCells, serverCells) {
    const index = (cells) => {
        const map = new Map();
        const pairs = Array.isArray(cells)
            ? cells.filter(Boolean).map((cell) => [cell.row * 16_384 + cell.column, cell])
            : (cells && typeof cells.entries === 'function' ? [...cells.entries()] : []);
        for (const [key, cell] of pairs) {
            if (!cell) continue;
            const { row, column } = coordinates(cell, key);
            if (!Number.isFinite(row) || !Number.isFinite(column)) continue;
            map.set(`${row}:${column}`, { row, column, cell });
        }
        return map;
    };
    const local = index(localCells);
    const server = index(serverCells);
    const conflicts = [];
    for (const key of new Set([...local.keys(), ...server.keys()])) {
        const l = local.get(key);
        const s = server.get(key);
        if (signature(l?.cell) === signature(s?.cell)) continue;
        const { row, column } = l || s;
        conflicts.push({
            key,
            row,
            column,
            address: `${columnLabel(column)}${row + 1}`,
            local: l?.cell || null,
            server: s?.cell || null,
            localText: cellDisplayText(l?.cell),
            serverText: cellDisplayText(s?.cell),
        });
    }
    conflicts.sort((a, b) => a.row - b.row || a.column - b.column);
    return conflicts;
}

// ── audit trail ──────────────────────────────────────────────────────────────

/**
 * An append-only decision log. The clock and actor are injectable so tests and
 * callers can produce deterministic entries.
 */
export function createAuditTrail({ actor = 'local-user', now = () => Date.now() } = {}) {
    const entries = [];
    return {
        record({ key, action, detail = null, cell = null }) {
            const entry = {
                seq: entries.length + 1,
                timestamp: now(),
                actor,
                key,
                action,
                detail,
                cell,
            };
            entries.push(entry);
            return { ...entry };
        },
        entries() {
            return entries.map((entry) => ({ ...entry }));
        },
        undoLast() {
            return entries.pop() || null;
        },
        get size() {
            return entries.length;
        },
        serialize() {
            return JSON.stringify(entries);
        },
    };
}

/** Pick a resolved cell version for one conflict. */
export function resolveCell(conflict, choice, audit = null) {
    const action = ['local', 'server', 'both'].includes(choice) ? choice : 'server';
    let cell;
    if (action === 'local') cell = conflict.local || null;
    else if (action === 'server') cell = conflict.server || null;
    else {
        // "Both" keeps the server value and appends the local text so neither
        // editor's contribution is silently lost.
        const base = conflict.server ? { ...conflict.server } : {};
        base.value = conflict.serverText === '(empty)' ? conflict.localText : `${conflict.serverText}\n${conflict.localText}`;
        base.value_type = 'text';
        base.formula = null;
        cell = base;
    }
    audit?.record({
        key: conflict.key,
        action,
        detail: conflict.address,
        cell: cell ? { value_type: cell.value_type ?? null, value: cell.value ?? null } : null,
    });
    return cell;
}

/**
 * Turn a mapping of ``key -> choice`` into resolved cells plus the audit log.
 * @returns {{cells: Array, audit: Array}}
 */
export function applyConflictDecisions(conflicts, choices = {}, audit = null) {
    const cells = [];
    for (const conflict of conflicts) {
        const choice = choices[conflict.key] || 'server';
        const cell = resolveCell(conflict, choice, audit);
        if (!cell) continue;
        cells.push({
            row: conflict.row,
            column: conflict.column,
            ...cell,
        });
    }
    cells.sort((a, b) => a.row - b.row || a.column - b.column);
    return { cells, audit: audit ? audit.entries() : [] };
}

// ── side-by-side resolver UI ─────────────────────────────────────────────────

/**
 * Render the conflict resolver dialog. Decisions default to "server" (the
 * authoritative copy) so applying without touching anything is always safe.
 *
 * @param {Object} options
 * @param {Array} options.conflicts - output of ``buildCellDiff``
 * @param {Function} [options.onResolve] - receives ``(decisions, auditEntries)``
 * @param {Function} [options.onCancel]
 * @param {Object} [options.audit] - a ``createAuditTrail`` instance
 * @returns {HTMLElement} the overlay element (append it to the DOM to show)
 */
export function renderConflictResolver({ conflicts = [], onResolve, onCancel, audit = null } = {}) {
    const decisions = new Map(conflicts.map((conflict) => [conflict.key, 'server']));
    const trail = audit || createAuditTrail();
    let localSeq = trail.size;
    // The control that opened the resolver. Dismissing a modal must not drop
    // keyboard focus on <body>; the sibling export dialog restores its opener
    // the same way. Captured before the deferred autofocus moves focus inside.
    const opener = typeof document?.activeElement?.focus === 'function'
        ? document.activeElement
        : null;
    let closed = false;

    const overlay = document.createElement('div');
    overlay.className = 'plexisum-conflict-resolver';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Resolve conflicting cells');

    const dialog = document.createElement('div');
    dialog.className = 'psr-dialog';
    overlay.appendChild(dialog);

    const heading = document.createElement('div');
    heading.className = 'psr-heading';
    const title = document.createElement('h2');
    title.textContent = 'Resolve conflicting cells';
    const subtitle = document.createElement('p');
    subtitle.className = 'psr-subtitle';
    subtitle.textContent = 'Choose which version to keep for each cell. Every choice is recorded.';
    heading.append(title, subtitle);
    dialog.appendChild(heading);

    const bulk = document.createElement('div');
    bulk.className = 'psr-bulk';
    const allLocal = document.createElement('button');
    allLocal.type = 'button';
    allLocal.className = 'btn btn-secondary btn-sm psr-all-local';
    allLocal.textContent = 'Accept all yours';
    const allServer = document.createElement('button');
    allServer.type = 'button';
    allServer.className = 'btn btn-secondary btn-sm psr-all-server';
    allServer.textContent = 'Accept all server';
    const count = document.createElement('span');
    count.className = 'psr-count';
    count.textContent = `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}`;
    bulk.append(allLocal, allServer, count);
    dialog.appendChild(bulk);

    const table = document.createElement('table');
    table.className = 'psr-table';
    table.setAttribute('aria-label', 'Conflicting cells');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of ['Cell', 'Yours (local)', 'Server', 'Keep']) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = label;
        headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    table.appendChild(tbody);
    dialog.appendChild(table);

    const auditList = document.createElement('ol');
    auditList.className = 'psr-audit';
    auditList.setAttribute('aria-label', 'Audit trail');
    dialog.appendChild(auditList);

    const footer = document.createElement('div');
    footer.className = 'psr-footer';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary btn-sm psr-cancel';
    cancel.textContent = 'Cancel';
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'btn btn-primary btn-sm psr-apply';
    apply.textContent = 'Apply resolution';
    footer.append(cancel, apply);
    dialog.appendChild(footer);

    function renderAudit() {
        auditList.innerHTML = '';
        for (const entry of trail.entries()) {
            const item = document.createElement('li');
            item.className = `psr-audit-item is-${entry.action}`;
            item.textContent = `${entry.seq}. ${entry.detail || entry.key} — ${entry.action} (${entry.actor})`;
            auditList.appendChild(item);
        }
    }

    function choose(conflict, choice, record = true) {
        decisions.set(conflict.key, choice);
        const row = [...tbody.children].find((candidate) => candidate.dataset.key === conflict.key);
        if (row) {
            row.querySelectorAll('.psr-choice').forEach((button) => {
                const active = button.dataset.choice === choice;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
            row.classList.toggle('is-local', choice === 'local');
            row.classList.toggle('is-server', choice === 'server');
        }
        if (record) {
            localSeq += 1;
            trail.record({ key: conflict.key, action: choice, detail: conflict.address });
            renderAudit();
        }
    }

    for (const conflict of conflicts) {
        const row = document.createElement('tr');
        row.className = 'psr-row';
        row.dataset.key = conflict.key;
        const address = document.createElement('td');
        address.className = 'psr-address';
        address.textContent = conflict.address;
        const local = document.createElement('td');
        local.className = 'psr-local';
        local.textContent = conflict.localText;
        const server = document.createElement('td');
        server.className = 'psr-server';
        server.textContent = conflict.serverText;
        const actions = document.createElement('td');
        actions.className = 'psr-actions';
        for (const [choice, label] of [['local', 'Yours'], ['server', 'Server'], ['both', 'Both']]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `psr-choice is-${choice}`;
            button.dataset.choice = choice;
            button.textContent = label;
            button.setAttribute('aria-label', `Keep ${label} value for ${conflict.address}`);
            button.addEventListener('click', () => choose(conflict, choice));
            actions.appendChild(button);
        }
        row.append(address, local, server, actions);
        tbody.appendChild(row);
        choose(conflict, 'server', false);
    }
    renderAudit();

    allLocal.addEventListener('click', () => {
        for (const conflict of conflicts) choose(conflict, 'local');
    });
    allServer.addEventListener('click', () => {
        for (const conflict of conflicts) choose(conflict, 'server');
    });
    // Every dismissal path (Cancel, Escape, Apply) goes through close() so the
    // overlay is torn down exactly once and focus returns to the opener.
    function close() {
        if (closed) return;
        closed = true;
        overlay.remove();
        if (opener && opener.isConnected !== false) opener.focus();
    }

    cancel.addEventListener('click', () => {
        close();
        onCancel?.();
    });
    apply.addEventListener('click', () => {
        const resolved = conflicts.map((conflict) => ({
            key: conflict.key,
            row: conflict.row,
            column: conflict.column,
            choice: decisions.get(conflict.key) || 'server',
        }));
        close();
        onResolve?.(resolved, trail.entries());
    });
    // A modal dialog must be dismissible with Escape (APG dialog pattern),
    // exactly like the export dialog and the shared panel primitives. Keep the
    // event from reaching the workbook's own Escape handling behind it.
    overlay.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
        onCancel?.();
    });

    // The resolver is body-appended by its caller, so focus has to wait until
    // the dialog is in the DOM (the same deferred pattern its sibling export
    // dialog uses). Without this, focus stays on the toolbar control that
    // opened the resolver and keyboard/screen-reader users must Tab through
    // the whole page before they can reach or dismiss it. Land on the first
    // focusable control.
    Promise.resolve().then(() => {
        if (overlay.isConnected !== false) allLocal.focus();
    });

    return overlay;
}
