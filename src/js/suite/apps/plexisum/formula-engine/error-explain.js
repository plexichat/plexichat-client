/**
 * Human-friendly explanations for spreadsheet formula errors.
 *
 * An error cell in the grid is only a token such as ``#DIV/0!``. This module
 * turns that token into a title, a plain-language cause list, suggested fixes
 * and — crucially — a list of the specific cells in the formula that could be
 * responsible. Each cause is a jump target so the user can go straight to the
 * offending cell instead of hunting through the sheet.
 *
 * The module is DOM-light and import-safe: ``renderErrorTooltip`` and
 * ``attachFormulaErrorTooltips`` are the only functions that touch the DOM.
 */

let nextFormulaTooltipId = 0;

/**
 * Edge-aware placement for the fixed formula-error tooltip.
 *
 * show() used to write left = Math.min(cell.right, innerWidth - 340) and
 * top = cell.bottom + 4 unconditionally. The top had no upper bound and no
 * flip, so an error in a cell near the bottom of the viewport drew the whole
 * explanation below the fold with its cause list and jump links unreachable.
 * The horizontal clamp used a hard-coded 340px guess and had no lower bound.
 *
 * Keep the anchored right/below look when it fits, flip above the cell when
 * that has room, and otherwise clamp the measured tooltip inside the
 * viewport. Plain numbers in / plain numbers out so the edge cases are
 * testable without constructing a DOM.
 *
 * @param {{right:number, top:number, bottom:number}} cell - Cell viewport rect.
 * @param {{width:number, height:number}} tooltip - Measured tooltip size.
 * @param {{width:number, height:number}} viewport - Available viewport size.
 * @param {number} [gap=4] - Gap kept from the cell in the common case.
 * @param {number} [margin=8] - Minimum inset from a viewport edge.
 * @returns {{left:number, top:number}}
 */
export function resolveFormulaErrorTooltipPosition(cell, tooltip, viewport, gap = 4, margin = 8) {
    const num = (value) => (Number.isFinite(value) ? value : 0);
    const cRight = num(cell?.right);
    const cTop = num(cell?.top);
    const cBottom = num(cell?.bottom);
    const tWidth = num(tooltip?.width);
    const tHeight = num(tooltip?.height);
    const vWidth = num(viewport?.width);
    const vHeight = num(viewport?.height);
    const g = num(gap);
    const inset = Math.max(0, num(margin));

    // Horizontal: keep the old left = cell.right placement when it fits, then
    // clamp both edges against the tooltip's real width.
    const maxLeft = Math.max(inset, vWidth - tWidth - inset);
    const left = Math.min(Math.max(cRight, inset), maxLeft);

    // Vertical: prefer below the cell, flip above when that has room, and
    // clamp as a last resort so no part of the tooltip is clipped.
    const maxTop = Math.max(inset, vHeight - tHeight - inset);
    const belowTop = cBottom + g;
    if (Number.isFinite(belowTop) && belowTop + tHeight <= vHeight - inset) {
        return { left, top: belowTop };
    }
    const aboveTop = cTop - tHeight - g;
    if (Number.isFinite(aboveTop) && aboveTop >= inset) {
        return { left, top: Math.min(aboveTop, maxTop) };
    }
    return { left, top: Math.min(Math.max(belowTop, inset), maxTop) };
}

/** Error metadata shared by every surface (desktop, local viewer, tooltips). */
export const FORMULA_ERRORS = {
    '#REF!': {
        title: 'Invalid cell reference',
        summary: 'The formula points to a cell that no longer exists.',
        causes: [
            'A row or column referenced by the formula was deleted.',
            'A referenced sheet was renamed or removed.',
            'The formula was copied and a relative reference moved off the sheet.',
        ],
        fixes: [
            'Undo the delete (Ctrl+Z) to restore the referenced cell.',
            'Edit the formula so it points at the cell you meant.',
            'Recreate the sheet under its original name.',
        ],
    },
    '#VALUE!': {
        title: 'Wrong value type',
        summary: 'A value used in the calculation has the wrong type.',
        causes: [
            'A referenced cell contains text where a number was expected.',
            'A date or boolean was passed to a function that needs a number.',
            'Text was supplied directly inside a numeric operation.',
        ],
        fixes: [
            'Convert the referenced text to a number (VALUE or VALUE-style coercion).',
            'Point the formula at a cell that holds a number.',
            'Wrap the text argument with VALUE() or quote it correctly.',
        ],
    },
    '#DIV/0!': {
        title: 'Division by zero',
        summary: 'The formula divides by zero or by an empty cell.',
        causes: [
            'The divisor is the literal 0.',
            'A referenced divisor cell is blank.',
            'A referenced divisor cell evaluates to zero.',
        ],
        fixes: [
            'Enter a non-zero value in the divisor cell.',
            'Guard the division with IF: =IF(B1=0,0,A1/B1).',
            'Use IFERROR to show a friendly value instead of the error.',
        ],
    },
    '#NAME?': {
        title: 'Unrecognised name',
        summary: 'The formula contains a function or name the engine cannot resolve.',
        causes: [
            'The function name is misspelled.',
            'A named range was deleted or renamed.',
            'Text inside the formula is missing its surrounding quotes.',
        ],
        fixes: [
            'Check the spelling against the function list.',
            'Recreate the named range or update the formula.',
            'Quote literal text with double quotes.',
        ],
    },
    '#N/A': {
        title: 'Value not available',
        summary: 'A lookup could not find a matching value.',
        causes: ['The lookup value does not exist in the search range.', 'The lookup range is empty or misaligned.'],
        fixes: ['Check the lookup value for typos.', 'Wrap the lookup in IFERROR or IFNA to handle missing matches.'],
    },
    '#NUM!': {
        title: 'Invalid number',
        summary: 'A number in the formula is not valid for the operation.',
        causes: ['A function received a number outside its permitted range.', 'An iterative calculation did not converge.'],
        fixes: ['Check the numeric arguments.', 'Use a starting value that allows the calculation to converge.'],
    },
    '#NULL!': {
        title: 'Null intersection',
        summary: 'Two ranges were intersected where they do not overlap.',
        causes: ['A range operator (space) joins two disjoint ranges.'],
        fixes: ['Use a comma (union) instead of a space, or make the ranges overlap.'],
    },
};

const ERROR_RE = /^\s*#(REF!|VALUE!|DIV\/0!|NAME\?|N\/A|NUM!|NULL!)\s*$/i;

/** Accept an error string or an error-shaped object; return a canonical code. */
export function normalizeFormulaError(value) {
    if (typeof value === 'string') {
        const match = value.match(ERROR_RE);
        return match ? `#${match[1].toUpperCase()}` : null;
    }
    if (value && typeof value === 'object') {
        const raw = value.error ?? value.code ?? value.value;
        if (typeof raw === 'string') return normalizeFormulaError(raw);
    }
    return null;
}

/** Convert a column label (A, AA) to a zero-based index, or -1 when invalid. */
export function columnLabelToIndex(label) {
    const text = String(label || '').toUpperCase();
    if (!/^[A-Z]{1,3}$/.test(text)) return -1;
    let index = 0;
    for (const char of text) index = index * 26 + (char.charCodeAt(0) - 64);
    const column = index - 1;
    // Spreadsheet columns stop at XFD (16383); anything larger is not a real
    // reference and must not be offered as a jump target.
    return column <= 16383 ? column : -1;
}

/** Parse "A1", "$A$1" or "Sheet1!A1" into zero-based coordinates. */
export function parseCellRef(ref) {
    const match = String(ref || '').trim().match(/^(?:'([^']+)'!|([A-Za-z_][A-Za-z0-9_]*)!)?\$?([A-Za-z]{1,3})\$?(\d+)$/);
    if (!match) return null;
    const column = columnLabelToIndex(match[3]);
    const row = Number(match[4]) - 1;
    if (column < 0 || row < 0) return null;
    return { sheet: match[1] || match[2] || null, row, column, ref: match[0] };
}

function reasonForCell(cell) {
    if (!cell) return 'The cell is blank';
    if (cell.value_type === 'text' || typeof cell.value === 'string') return 'The cell contains text, not a number';
    return 'This cell may be the source of the error';
}

/**
 * Locate the references in ``formula`` most likely responsible for ``code``.
 * @param {string} formula - formula text (with or without a leading '=')
 * @param {string} code - a canonical error code
 * @param {Object} [context]
 * @param {(row:number,column:number)=>Object} [context.getCell]
 * @returns {Array<{ref:string,row:?number,column:?number,reason:string}>}
 */
/**
 * findCauseRefs() builds the cause list for every error-cell explanation:
 * hover, focus and keyboard traversal of any error cell in the grid, plus the
 * client-formulas explainError() entry point. It used to compile up to four
 * fresh /g expressions on each call. The scanners depend only on the error
 * code, never on user, sheet or workbook data, so build the three distinct
 * expressions once, lazily, and share them. Global regexes carry lastIndex
 * state, so every use resets it before scanning; the bundle is created exactly
 * once and can never grow.
 */
let _causeRefRegexes = null;
export const causeRefRegexStats = { builds: 0 };

export function getCauseRefRegexes() {
    if (_causeRefRegexes === null) {
        _causeRefRegexes = {
            refError: /(?:'[^']+'|[A-Za-z_]\w*!)?([A-Za-z]{1,3}\d+)?#REF!/g,
            divisor: /\/\s*(\$?[A-Za-z]{1,3}\$?\d+|0\b|\([^)]*\))/g,
            cellRef: /\$?([A-Za-z]{1,3})\$?(\d+)/g,
        };
        causeRefRegexStats.builds += 1;
    }
    return _causeRefRegexes;
}

/** Diagnostics/maintenance seam: drop the shared regexes and reset the counter. */
export function clearCauseRefRegexes() {
    _causeRefRegexes = null;
    causeRefRegexStats.builds = 0;
}

export function findCauseRefs(formula, code, context = {}) {
    const text = String(formula || '');
    const refs = [];
    const getCell = typeof context.getCell === 'function' ? context.getCell : null;

    if (code === '#REF!') {
        const pattern = getCauseRefRegexes().refError;
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            const parsed = match[1] ? parseCellRef(match[1]) : null;
            refs.push({
                ref: parsed?.ref || '#REF!',
                row: parsed ? parsed.row : null,
                column: parsed ? parsed.column : null,
                reason: 'This reference is broken — a row, column or sheet it pointed to is gone',
            });
        }
        if (!refs.length) {
            refs.push({ ref: '#REF!', row: null, column: null, reason: 'The broken reference is inside the formula itself' });
        }
        return refs.slice(0, 25);
    }

    if (code === '#DIV/0!') {
        const pattern = getCauseRefRegexes().divisor;
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            const parsed = parseCellRef(match[1]);
            if (parsed) {
                refs.push({ ...parsed, reason: `Divisor ${parsed.ref} is blank or zero` });
            } else {
                refs.push({ ref: match[1], row: null, column: null, reason: 'This divisor evaluates to zero' });
            }
        }
        return refs.slice(0, 25);
    }

    if (code === '#VALUE!') {
        const pattern = getCauseRefRegexes().cellRef;
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            const row = Number(match[2]) - 1;
            const column = columnLabelToIndex(match[1]);
            if (row < 0 || column < 0) continue;
            const cell = getCell ? getCell(row, column) : null;
            // When the grid is available, report only cells that could
            // actually be the wrong type — numeric cells are not a plausible
            // cause of #VALUE! and would just add noise to the tooltip.
            if (getCell) {
                const risky = !cell
                    || cell.value_type === 'text'
                    || cell.value_type === 'blank'
                    || cell.value_type === 'error'
                    || typeof cell.value === 'string';
                if (!risky) continue;
            }
            refs.push({
                ref: match[0],
                row,
                column,
                reason: reasonForCell(cell),
            });
        }
        return refs.slice(0, 25);
    }

    // Other errors do not have a reliable single-cell cause; surface any refs
    // in the formula so the user still has a useful starting point.
    const pattern = getCauseRefRegexes().cellRef;
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
        const parsed = parseCellRef(match[0]);
        if (parsed) refs.push({ ...parsed, reason: 'Referenced by the failing formula' });
    }
    return refs.slice(0, 25);
}

/**
 * Build a full explanation for an error value.
 * @param {*} value - an error string or an object carrying ``error``/``code``
 * @param {Object} [context] - ``formula``, ``cell`` and ``getCell`` hook
 */
export function explainFormulaError(value, context = {}) {
    const code = normalizeFormulaError(value);
    if (!code) return null;
    const meta = FORMULA_ERRORS[code] || {
        title: 'Formula error',
        summary: 'The formula could not be evaluated.',
        causes: [],
        fixes: ['Check the formula for mistakes.'],
    };
    const formula = context.formula || (value && value.formula) || '';
    return {
        code,
        title: meta.title,
        summary: meta.summary,
        causes: [...meta.causes],
        fixes: [...meta.fixes],
        formula,
        cell: context.cell || null,
        causeRefs: findCauseRefs(formula, code, context),
    };
}

/**
 * Render the hover tooltip for an explanation. Each cause ref becomes a
 * button that calls ``onJump(ref)`` so the grid can select that cell.
 */
export function renderErrorTooltip(explanation, { onJump } = {}) {
    const tooltip = document.createElement('div');
    tooltip.id = `pserr-tooltip-${++nextFormulaTooltipId}`;
    tooltip.className = 'plexisum-formula-error-tooltip';
    tooltip.setAttribute('role', 'tooltip');

    const code = document.createElement('span');
    code.className = 'pserr-code';
    code.textContent = explanation.code;
    const title = document.createElement('strong');
    title.className = 'pserr-title';
    title.textContent = explanation.title;
    const summary = document.createElement('p');
    summary.className = 'pserr-summary';
    summary.textContent = explanation.summary;
    tooltip.append(code, title, summary);

    if (explanation.causes.length) {
        const why = document.createElement('div');
        why.className = 'pserr-section';
        const whyTitle = document.createElement('span');
        whyTitle.textContent = 'Why it happens';
        const whyList = document.createElement('ul');
        for (const cause of explanation.causes) {
            const li = document.createElement('li');
            li.textContent = cause;
            whyList.appendChild(li);
        }
        why.append(whyTitle, whyList);
        tooltip.appendChild(why);
    }

    if (explanation.fixes.length) {
        const how = document.createElement('div');
        how.className = 'pserr-section';
        const howTitle = document.createElement('span');
        howTitle.textContent = 'How to fix it';
        const howList = document.createElement('ul');
        for (const fix of explanation.fixes) {
            const li = document.createElement('li');
            li.textContent = fix;
            howList.appendChild(li);
        }
        how.append(howTitle, howList);
        tooltip.appendChild(how);
    }

    if (explanation.causeRefs.length) {
        const jump = document.createElement('div');
        jump.className = 'pserr-jumps';
        const jumpTitle = document.createElement('span');
        jumpTitle.textContent = 'Jump to cause';
        jump.appendChild(jumpTitle);
        for (const cause of explanation.causeRefs) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'pserr-jump';
            button.dataset.ref = cause.ref;
            button.textContent = `${cause.ref} — ${cause.reason}`;
            button.setAttribute('aria-label', `Jump to ${cause.ref}`);
            button.addEventListener('click', () => onJump?.(cause));
            jump.appendChild(button);
        }
        tooltip.appendChild(jump);
    }
    return tooltip;
}

/**
 * Wire hover/focus tooltips for error cells inside a grid container. Returns
 * a disposer that removes listeners and any visible tooltip.
 *
 * @param {HTMLElement} container
 * @param {Object} options
 * @param {Map} options.cells - cell map (keyed by ``keyFor`` result)
 * @param {(row:number,column:number)=>Object} [options.getCell]
 * @param {(row:number,column:number)=*> [options.keyFor]
 * @param {(cause:Object)=>void} [options.onJump]
 * @param {()=*> [options.getSelectedCell] - selected cell key/element, used by showSelected()
 */
export function attachFormulaErrorTooltips(container, { cells, getCell, keyFor, onJump, getSelectedCell } = {}) {
    if (!container) return () => {};
    const keyOf = typeof keyFor === 'function' ? keyFor : (row, column) => row * 16384 + column;
    const readCell = typeof getCell === 'function'
        ? getCell
        : (row, column) => cells?.get(keyOf(row, column));
    let tooltip = null;
    let describedCell = null;
    let describedId = null;
    let docKeydownAttached = false;
    let scrollDismissAttached = false;

    /** Remove the aria-describedby link added for the current tooltip. */
    function unlink() {
        if (!describedCell || !describedId) return;
        const remaining = (describedCell.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter((id) => id && id !== describedId);
        if (remaining.length) describedCell.setAttribute('aria-describedby', remaining.join(' '));
        else describedCell.removeAttribute('aria-describedby');
        describedCell = null;
        describedId = null;
    }

    function onDocumentKeydown(event) {
        if (event.key === 'Escape' && tooltip) hide();
    }

    // The bubble is position:fixed at coordinates taken once from the cell's
    // rect, so scrolling the grid leaves it pinned over unrelated cells (a
    // wheel scroll fires no mouseout). Capture on window catches page and
    // nested grid scrollers alike. A scroll inside the tooltip's own
    // max-height scrollport is the user reading the explanation, not moving
    // its anchor, so it must not dismiss.
    function onViewportScroll(event) {
        if (tooltip && event.target && typeof tooltip.contains === 'function'
            && tooltip.contains(event.target)) return;
        hide();
    }

    function listenForScroll() {
        if (scrollDismissAttached) return;
        window.addEventListener('scroll', onViewportScroll, { capture: true, passive: true });
        scrollDismissAttached = true;
    }

    function stopListeningForScroll() {
        if (!scrollDismissAttached) return;
        window.removeEventListener('scroll', onViewportScroll, { capture: true });
        scrollDismissAttached = false;
    }

    function hide() {
        stopListeningForScroll();
        if (docKeydownAttached) {
            document.removeEventListener('keydown', onDocumentKeydown);
            docKeydownAttached = false;
        }
        unlink();
        if (tooltip) {
            tooltip.remove();
            tooltip = null;
        }
    }

    function show(target) {
        const td = target && target.closest ? target.closest('[data-cell]') : null;
        if (!td) {
            hide();
            return;
        }
        const key = Number(td.dataset.cell);
        const cell = cells?.get(key);
        if (!cell) {
            hide();
            return;
        }
        const errorValue = cell.computed ?? (cell.value_type === 'error' ? cell.value : null);
        if (!normalizeFormulaError(errorValue)) {
            hide();
            return;
        }
        const explanation = explainFormulaError(errorValue, {
            formula: cell.formula,
            cell,
            getCell: readCell,
        });
        if (!explanation) {
            hide();
            return;
        }
        hide();
        tooltip = renderErrorTooltip(explanation, {
            onJump: (cause) => {
                onJump?.(cause);
                hide();
            },
        });
        document.body.appendChild(tooltip);
        listenForScroll();

        // A screen reader focused on the error cell must hear the explanation,
        // not just see it on hover. Link the role="tooltip" bubble with
        // aria-describedby while preserving any descriptions the cell already
        // had, and drop the link again on hide/dispose (WCAG 1.4.13).
        const describedBy = (td.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        if (!describedBy.includes(tooltip.id)) describedBy.push(tooltip.id);
        td.setAttribute('aria-describedby', describedBy.join(' '));
        describedCell = td;
        describedId = tooltip.id;

        // The grid is a single tab stop, so focus often stays on the container
        // while a cell is selected; the trigger-level handler alone cannot see
        // Escape. A document listener makes the tooltip dismissible without
        // moving the pointer or focus, for both hover and focus surfaces.
        if (!docKeydownAttached) {
            document.addEventListener('keydown', onDocumentKeydown);
            docKeydownAttached = true;
        }

        const rect = typeof td.getBoundingClientRect === 'function'
            ? td.getBoundingClientRect()
            : { right: 0, top: 0, bottom: 0 };
        const pos = resolveFormulaErrorTooltipPosition(
            { right: rect.right, top: rect.top, bottom: rect.bottom },
            { width: tooltip.offsetWidth, height: tooltip.offsetHeight },
            { width: globalThis.innerWidth || 0, height: globalThis.innerHeight || 0 },
        );
        tooltip.style.left = `${pos.left}px`;
        tooltip.style.top = `${pos.top}px`;
    }

    function onOver(event) {
        show(event.target);
    }
    function onOut(event) {
        const next = event.relatedTarget;
        if (next && tooltip && tooltip.contains(next)) return;
        hide();
    }
    container.addEventListener('mouseover', onOver);
    container.addEventListener('focusin', onOver);
    container.addEventListener('mouseout', onOut);
    container.addEventListener('focusout', onOut);

    /** Surface the explanation for the current selection (single-tab-stop grid). */
    function showSelected() {
        let target = null;
        if (typeof getSelectedCell === 'function') {
            const selected = getSelectedCell();
            if (selected == null) { hide(); return; }
            if (typeof selected === 'number' || typeof selected === 'string') {
                target = container.querySelector(`[data-cell="${String(selected)}"]`);
            } else if (selected.closest) {
                target = selected.closest('[data-cell]');
            }
        } else {
            target = container.querySelector('.is-selected[data-cell]')
                || container.querySelector('[data-cell][aria-selected="true"]');
        }
        show(target);
    }
    const dispose = () => {
        container.removeEventListener('mouseover', onOver);
        container.removeEventListener('focusin', onOver);
        container.removeEventListener('mouseout', onOut);
        container.removeEventListener('focusout', onOut);
        hide();
    };
    dispose.showSelected = showSelected;
    return dispose;
}
