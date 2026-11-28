/**
 * Cross-sheet find & replace for the local PlexiSum viewer.
 *
 * The heavy lifting is pure (matcher construction, match collection, preview
 * and replacement planning) so it is easy to test. ``renderSearchReplacePanel``
 * owns only DOM wiring, and ``installSearchReplace`` hooks the panel into the
 * local viewer's API: it reads every sheet's cells, offers a scope selector,
 * shows the full match list with a live before/after preview, and lets a match
 * jump straight to its sheet and cell.
 */

import { flagFieldError, clearFieldError } from '../../../../app/form-field-errors.js';

const MAX_MATCHES = 2000;
const MAX_PREVIEW = 100;

/**
 * Bounded cache of the working RegExp used by the regex-mode match/replace
 * paths. `findMatches()` calls `matchPositions()` once per cell, and the old
 * code compiled a brand-new RegExp from `matcher.regex.source` for every one
 * of those rows (and again for every match in `planReplacements()`). The query
 * text is fixed for a whole find/replace pass, so the compiled expression is
 * shared by source+flags and its lastIndex is reset before each exec/replace.
 * FIFO-bounded so a stream of unique patterns cannot grow it without limit.
 * Exposed as a factory so reuse and the bound can be asserted deterministically
 * under bare Node, mirroring suite/launcher/highlight.js.
 */
export const DEFAULT_REGEX_CACHE_LIMIT = 16;

export function createSearchRegexCache(limit = DEFAULT_REGEX_CACHE_LIMIT) {
    const max = Math.max(1, Math.floor(Number(limit) || DEFAULT_REGEX_CACHE_LIMIT));
    const map = new Map();
    let hits = 0;
    let misses = 0;
    let evictions = 0;

    return {
        regexFor(matcher) {
            const source = matcher && matcher.regex ? String(matcher.regex.source) : '';
            const flags = matcher && matcher.regex ? String(matcher.regex.flags) : '';
            const key = JSON.stringify([source, flags]);
            let expression = map.get(key);
            if (expression !== undefined) {
                hits += 1;
                return expression;
            }
            misses += 1;
            expression = new RegExp(source, flags.includes('g') ? flags : `${flags}g`);
            map.set(key, expression);
            while (map.size > max) {
                map.delete(map.keys().next().value);
                evictions += 1;
            }
            return expression;
        },
        clear() {
            map.clear();
            hits = 0;
            misses = 0;
            evictions = 0;
        },
        get size() { return map.size; },
        get stats() { return { hits, misses, evictions, size: map.size, limit: max }; },
    };
}

let sharedRegexCache = null;
export function getSearchRegexCache() {
    if (!sharedRegexCache) sharedRegexCache = createSearchRegexCache();
    return sharedRegexCache;
}

/** Normalize user options and compile the matcher, reporting regex errors. */
export function buildMatcher(options = {}) {
    const text = String(options.text ?? '');
    if (!text) return { error: 'Enter text (or a pattern) to find.' };
    const matchCase = options.matchCase === true;
    const wholeWord = options.wholeWord === true;
    const useRegex = options.useRegex === true;
    if (useRegex) {
        try {
            const regex = new RegExp(text, matchCase ? 'g' : 'gi');
            return { regex, matchCase, wholeWord, useRegex, text };
        } catch (error) {
            return { error: `Invalid regular expression: ${error.message}` };
        }
    }
    const needle = matchCase ? text : text.toLowerCase();
    return { needle, matchCase, wholeWord, useRegex: false, text };
}

/** Find every occurrence of the query inside one string. */
export function matchPositions(value, matcher) {
    const text = String(value ?? '');
    if (!text) return [];
    if (matcher.useRegex) {
        const regex = getSearchRegexCache().regexFor(matcher);
        regex.lastIndex = 0;
        const positions = [];
        let match;
        let guard = 0;
        while ((match = regex.exec(text)) !== null && guard < MAX_MATCHES) {
            positions.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
            if (match[0].length === 0) regex.lastIndex += 1;
            guard += 1;
        }
        return positions;
    }
    const haystack = matcher.matchCase ? text : text.toLowerCase();
    const positions = [];
    let from = 0;
    while (positions.length < MAX_MATCHES) {
        const index = haystack.indexOf(matcher.needle, from);
        if (index < 0) break;
        const end = index + matcher.needle.length;
        if (!matcher.wholeWord || isWholeWord(text, index, end)) {
            positions.push({ start: index, end, text: text.slice(index, end) });
        }
        from = index + Math.max(1, matcher.needle.length);
    }
    return positions;
}

function isWordChar(char) {
    return /[A-Za-z0-9_]/.test(char || '');
}

function isWholeWord(text, start, end) {
    return !isWordChar(text[start - 1]) && !isWordChar(text[end]);
}

/** Text actually searched for a cell (the formula text for formula cells). */
export function searchableText(cell) {
    if (!cell) return '';
    if (cell.value_type === 'formula' && cell.formula) return `=${cell.formula}`;
    if (cell.computed && typeof cell.computed === 'object' && cell.computed.error) return cell.computed.error;
    return cell.value == null ? '' : String(cell.value);
}

function eachCell(sheet, visit) {
    const cells = sheet?.cells;
    if (!cells) return;
    if (typeof cells.forEach === 'function' && typeof cells.entries !== 'function') {
        cells.forEach((cell, key) => visit(key, cell));
        return;
    }
    const pairs = typeof cells.entries === 'function' ? [...cells.entries()] : cells.map((cell, i) => [i, cell]);
    for (const [key, cell] of pairs) visit(key, cell);
}

function coordinatesFromKey(key, cell) {
    if (cell && Number.isFinite(Number(cell.row)) && Number.isFinite(Number(cell.column))) {
        return { row: Number(cell.row), column: Number(cell.column) };
    }
    const numeric = Number(key);
    if (Number.isFinite(numeric)) {
        return { row: Math.floor(numeric / 16384), column: numeric % 16384 };
    }
    const text = String(key);
    const sep = text.indexOf(':');
    return { row: Number(text.slice(0, sep)), column: Number(text.slice(sep + 1)) };
}

function columnLabel(index) {
    let label = '';
    let n = index + 1;
    while (n > 0) {
        label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
        n = Math.floor((n - 1) / 26);
    }
    return label;
}

/**
 * Collect matches across the selected sheets.
 *
 * @param {Object} options
 * @param {Array<{id:string,name:string,cells:Map|Array}>} options.sheets
 * @param {string|Array} [options.scope] - 'active', 'all' or sheet ids
 * @param {string|number} [options.activeSheetId]
 * @param {Object} options.query - output of ``buildMatcher``
 * @returns {Array<{sheetId:string,sheetName:string,row:number,column:number,address:string,value:string,matches:Array}>}
 */
export function findMatches({ sheets = [], scope = 'all', activeSheetId = null, query = {} } = {}) {
    if (query.error) return [];
    let selected = sheets;
    if (scope === 'active') selected = sheets.filter((sheet) => String(sheet.id) === String(activeSheetId));
    else if (Array.isArray(scope)) selected = sheets.filter((sheet) => scope.map(String).includes(String(sheet.id)));
    else if (scope !== 'all') selected = sheets.filter((sheet) => String(sheet.id) === String(scope));

    const results = [];
    for (const sheet of selected) {
        eachCell(sheet, (key, cell) => {
            if (!cell || results.length >= MAX_MATCHES) return;
            const text = searchableText(cell);
            const positions = matchPositions(text, query);
            if (!positions.length) return;
            const { row, column } = coordinatesFromKey(key, cell);
            results.push({
                sheetId: sheet.id,
                sheetName: sheet.name || 'Sheet',
                row,
                column,
                key,
                address: `${columnLabel(column)}${row + 1}`,
                value: text,
                matches: positions,
            });
        });
    }
    results.sort((a, b) => String(a.sheetId).localeCompare(String(b.sheetId)) || a.row - b.row || a.column - b.column);
    return results;
}

/** Apply a replacement to one matched string. */
export function replaceText(value, replacement, query) {
    const text = String(value ?? '');
    const to = String(replacement ?? '');
    if (!query.error && query.useRegex) {
        const regex = getSearchRegexCache().regexFor(query);
        regex.lastIndex = 0;
        return text.replace(regex, to);
    }
    if (!query.error && query.wholeWord) {
        // Reuse matchPositions to keep whole-word semantics identical.
        const positions = matchPositions(text, query);
        let out = '';
        let last = 0;
        for (const position of positions) {
            out += text.slice(last, position.start) + to;
            last = position.end;
        }
        return out + text.slice(last);
    }
    const needle = query.matchCase ? query.needle : query.needle.toLowerCase();
    const haystack = query.matchCase ? text : text.toLowerCase();
    let out = '';
    let last = 0;
    let index;
    while ((index = haystack.indexOf(needle, last)) >= 0) {
        out += text.slice(last, index) + to;
        last = index + needle.length;
    }
    return out + text.slice(last);
}

/** Build a before/after preview without mutating any cell. */
export function buildReplacePreview(matches, replacement, query) {
    return matches.slice(0, MAX_PREVIEW).map((match) => ({
        sheetId: match.sheetId,
        sheetName: match.sheetName,
        address: match.address,
        before: match.value,
        after: replaceText(match.value, replacement, query),
    }));
}

/**
 * Plan the cell writes for a replace-all operation. Does not mutate anything;
 * the caller applies the plan through the viewer's write path.
 */
export function planReplacements(matches, replacement, query) {
    const plan = [];
    for (const match of matches) {
        const value = replaceText(match.value, replacement, query);
        if (value === match.value) continue;
        plan.push({
            sheetId: match.sheetId,
            row: match.row,
            column: match.column,
            value,
            value_type: 'text',
        });
    }
    return plan;
}

/**
 * Render the search & replace panel. The caller supplies callbacks that do
 * the actual cell reads/writes; ``setMatches`` refreshes the list and preview.
 */
export function renderSearchReplacePanel({
    sheets = [], activeSheetId = null, options = {},
    onFind, onReplace, onJump, onClose,
} = {}) {
    const panel = document.createElement('div');
    panel.className = 'plexisum-search-replace';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Find and replace across sheets');

    const dialog = document.createElement('div');
    dialog.className = 'psch-dialog';
    panel.appendChild(dialog);

    const heading = document.createElement('div');
    heading.className = 'psch-heading';
    const title = document.createElement('h2');
    title.textContent = 'Find & replace';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-btn psch-close';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close find and replace');
    heading.append(title, close);
    dialog.appendChild(heading);

    const fields = document.createElement('div');
    fields.className = 'psch-fields';
    const findLabel = document.createElement('label');
    findLabel.textContent = 'Find';
    const find = document.createElement('input');
    find.type = 'text';
    find.className = 'psch-find';
    find.id = 'psch-find-input';
    find.setAttribute('aria-label', 'Find');
    find.value = options.text || '';
    findLabel.appendChild(find);
    const replaceLabel = document.createElement('label');
    replaceLabel.textContent = 'Replace with';
    const replace = document.createElement('input');
    replace.type = 'text';
    replace.className = 'psch-replace';
    replace.setAttribute('aria-label', 'Replace with');
    replace.value = options.replacement || '';
    replaceLabel.appendChild(replace);
    fields.append(findLabel, replaceLabel);
    dialog.appendChild(fields);
    // In-context error node for the shared field-error helper: validation
    // failures are linked to the Find control instead of only landing in
    // the polite results status region.
    const findError = document.createElement('div');
    findError.id = 'psch-find-error';
    findError.className = 'psch-find-error';
    dialog.appendChild(findError);

    const optionsRow = document.createElement('div');
    optionsRow.className = 'psch-options';
    const toggles = [];
    for (const [key, label, className] of [
        ['matchCase', 'Match case', 'psch-case'],
        ['wholeWord', 'Whole word', 'psch-word'],
        ['useRegex', 'Regular expression', 'psch-regex'],
    ]) {
        const toggle = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = className;
        checkbox.checked = options[key] === true;
        toggle.append(checkbox, document.createTextNode(` ${label}`));
        optionsRow.appendChild(toggle);
        toggles.push([key, checkbox]);
    }
    const scopeLabel = document.createElement('label');
    scopeLabel.textContent = 'Scope ';
    const scope = document.createElement('select');
    scope.className = 'psch-scope';
    scope.setAttribute('aria-label', 'Search scope');
    const addOption = (label, value) => {
        const option = document.createElement('option');
        option.textContent = label;
        option.value = value;
        scope.appendChild(option);
    };
    addOption('Active sheet', 'active');
    addOption('All sheets', 'all');
    for (const sheet of sheets) {
        addOption(sheet.name || 'Sheet', String(sheet.id));
    }
    scope.value = options.scope || 'all';
    scopeLabel.appendChild(scope);
    optionsRow.appendChild(scopeLabel);
    dialog.appendChild(optionsRow);

    const actions = document.createElement('div');
    actions.className = 'psch-actions';
    const findBtn = document.createElement('button');
    findBtn.type = 'button';
    findBtn.className = 'btn btn-primary btn-sm psch-find-btn';
    findBtn.textContent = 'Find all';
    const replaceOne = document.createElement('button');
    replaceOne.type = 'button';
    replaceOne.className = 'btn btn-secondary btn-sm psch-replace-one';
    replaceOne.textContent = 'Replace';
    const replaceAll = document.createElement('button');
    replaceAll.type = 'button';
    replaceAll.className = 'btn btn-secondary btn-sm psch-replace-all';
    replaceAll.textContent = 'Replace all';
    actions.append(findBtn, replaceOne, replaceAll);
    dialog.appendChild(actions);

    const status = document.createElement('div');
    status.className = 'psch-status';
    // The match count is rewritten on every Find, Replace and Replace all.
    // Keep ONE persistent polite status region so AT observes each change,
    // and route the count write through setStatus() so an identical repaint
    // cannot re-announce stale count text.
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
    status.textContent = 'Enter a query and choose Find all.';

    function setStatus(message) {
        const text = message == null ? '' : String(message);
        if (status.textContent !== text) status.textContent = text;
    }
    dialog.appendChild(status);

    const matchWrap = document.createElement('div');
    matchWrap.className = 'psch-results';
    const matchTitle = document.createElement('h3');
    matchTitle.textContent = 'Matches';
    const list = document.createElement('ul');
    list.className = 'psch-match-list';
    matchWrap.append(matchTitle, list);
    dialog.appendChild(matchWrap);

    const previewWrap = document.createElement('div');
    previewWrap.className = 'psch-preview';
    const previewTitle = document.createElement('h3');
    previewTitle.textContent = 'Preview';
    const previewTable = document.createElement('table');
    previewTable.className = 'psch-preview-table';
    previewTable.setAttribute('aria-label', 'Find and replace preview');
    previewWrap.append(previewTitle, previewTable);
    dialog.appendChild(previewWrap);

    let currentMatches = [];
    let query = {};

    function getOptions() {
        const out = { text: find.value, replacement: replace.value, scope: scope.value };
        for (const [key, checkbox] of toggles) out[key] = checkbox.checked;
        return out;
    }

    function setMatches(matches, activeQuery = query) {
        currentMatches = matches;
        query = activeQuery;
        clearFieldError(find.id, findError.id);
        const count = matches.length;
        setStatus(count
            ? `${count} match${count === 1 ? '' : 'es'} across ${new Set(matches.map((m) => String(m.sheetId))).size} sheet(s)`
            : 'No matches found.');
        list.innerHTML = '';
        for (const match of matches.slice(0, MAX_PREVIEW)) {
            const item = document.createElement('li');
            item.className = 'psch-match-item';
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'psch-jump';
            button.textContent = `${match.sheetName}!${match.address}`;
            button.setAttribute('aria-label', `Jump to ${match.sheetName} cell ${match.address}`);
            button.addEventListener('click', () => onJump?.(match));
            const excerpt = document.createElement('span');
            excerpt.className = 'psch-excerpt';
            excerpt.textContent = match.value;
            item.append(button, excerpt);
            list.appendChild(item);
        }
        // Preview
        previewTable.innerHTML = '';
        const thead = document.createElement('thead');
        const headRow = document.createElement('tr');
        for (const label of ['Cell', 'Before', 'After']) {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = label;
            headRow.appendChild(th);
        }
        thead.appendChild(headRow);
        previewTable.appendChild(thead);
        const tbody = document.createElement('tbody');
        for (const row of buildReplacePreview(matches, replace.value, query)) {
            const tr = document.createElement('tr');
            for (const value of [`${row.sheetName}!${row.address}`, row.before, row.after]) {
                const td = document.createElement('td');
                td.textContent = value;
                tr.appendChild(td);
            }
            tbody.appendChild(tr);
        }
        previewTable.appendChild(tbody);
    }

    // Validation failures are announced on the offending control itself:
    // aria-invalid, an aria-describedby link to this assertive inline error,
    // and focus moved to the field; the first correction clears all of it.
    function showFindError(message) {
        flagFieldError(find.id, findError.id, message);
    }

    findBtn.addEventListener('click', () => {
        clearFieldError(find.id, findError.id);
        const result = onFind?.(getOptions());
        if (result && result.error) showFindError(result.error);
    });
    replaceOne.addEventListener('click', () => {
        onReplace?.(currentMatches.slice(0, 1), replace.value, getOptions(), { all: false });
    });
    replaceAll.addEventListener('click', () => {
        onReplace?.(currentMatches, replace.value, getOptions(), { all: true });
    });
    // The × button and Escape must share one close path: remove the panel and
    // notify the caller exactly once. Sibling local-viewer overlays (the export
    // dialog, shortcut help and the shared createDialog helper) are all
    // Escape-dismissible, but this role="dialog" panel only had the × control,
    // so keyboard users had to Tab back to it to dismiss. Escape is ignored
    // while a modifier is held so it never steals a browser/app shortcut.
    function closePanel() {
        panel.remove();
        onClose?.();
    }
    close.addEventListener('click', closePanel);
    panel.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        closePanel();
    });
    find.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            findBtn.click();
        }
    });

    panel.setMatches = setMatches;
    panel.getOptions = getOptions;
    panel.setError = (message) => { showFindError(message); };
    return panel;
}

/**
 * Hook the panel into a local viewer context. Adds ``api.openSearchReplace``.
 * Sheets other than the active one are read through ``handle.getViewport``.
 */
export function installSearchReplace(ctx) {
    const { state, handle, root, api } = ctx;

    function collectSheets() {
        return state.sheets.map((sheet) => {
            if (String(sheet.id) === String(state.activeSheetId)) {
                return { id: sheet.id, name: sheet.name, cells: state.cells };
            }
            let cells = [];
            try {
                const viewport = handle.getViewport(sheet.id, {
                    rowStart: 0, rowEnd: 1000, columnStart: 0, columnEnd: 50,
                });
                if (viewport && Array.isArray(viewport.cells)) cells = viewport.cells;
            } catch {
                cells = [];
            }
            return { id: sheet.id, name: sheet.name, cells };
        });
    }

    function openSearchReplace() {
        if (root.querySelector('.plexisum-search-replace')) return;
        const sheets = collectSheets();
        let lastMatches = [];
        let lastQuery = {};
        const panel = renderSearchReplacePanel({
            sheets,
            activeSheetId: state.activeSheetId,
            options: { scope: 'all' },
            onFind: (options) => {
                const query = buildMatcher(options);
                if (query.error) {
                    panel.setError(query.error);
                    return { error: query.error };
                }
                lastQuery = query;
                lastMatches = findMatches({
                    sheets: collectSheets(),
                    scope: options.scope,
                    activeSheetId: state.activeSheetId,
                    query,
                });
                panel.setMatches(lastMatches, query);
                return { count: lastMatches.length };
            },
            onJump: (match) => {
                if (String(match.sheetId) !== String(state.activeSheetId)) {
                    state.activeSheetId = match.sheetId;
                    api.loadSheet();
                }
                api.selectCell(match.row, match.column);
                root.focus();
            },
            onReplace: (matches, replacement, options, mode) => {
                const query = lastQuery && !lastQuery.error ? lastQuery : buildMatcher(options);
                if (query.error) {
                    panel.setError(query.error);
                    return 0;
                }
                const targets = mode.all ? matches : matches.slice(0, 1);
                const plan = planReplacements(targets, replacement, query);
                let changed = 0;
                for (const write of plan) {
                    if (String(write.sheetId) === String(state.activeSheetId)) {
                        api.commitCellEdit(write.row, write.column, write.value);
                    } else {
                        handle.setCell(write.sheetId, {
                            row: write.row,
                            column: write.column,
                            value_type: 'text',
                            value: write.value,
                        });
                    }
                    changed += 1;
                }
                if (changed) {
                    state.dirty = true;
                    api.updateDirtyUi?.();
                    window.showToast?.(`Replaced ${changed} cell${changed === 1 ? '' : 's'}`, 'success');
                }
                // Refresh the match list against the freshly collected cells.
                lastMatches = findMatches({
                    sheets: collectSheets(),
                    scope: options.scope,
                    activeSheetId: state.activeSheetId,
                    query,
                });
                panel.setMatches(lastMatches, query);
                return changed;
            },
        });
        root.appendChild(panel);
        // The Find & Replace trigger lives in the toolbar, far from this
        // panel in DOM order. Land focus on the Find field on open so
        // keyboard users can drive and dismiss the dialog without a long
        // Tab tour back to the trigger.
        panel.querySelector('.psch-find')?.focus?.();
    }

    Object.assign(api, { openSearchReplace });
}
