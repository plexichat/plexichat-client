/** Conditional-format evaluation plus the filter criterion helpers. */

import { FILTER_OPERATORS, columnLabel, formatDisplay, parseCellAddress } from './helpers.js';

export function installConditionalFormatting({ state, api }) {
function usedRange() {
    let minRow = Infinity;
    let maxRow = -1;
    let minCol = Infinity;
    let maxCol = -1;
    for (const [key, cell] of state.cells) {
        if (!cell) continue;
        const isBlank = cell.value_type === 'blank' && cell.value == null && !cell.formula;
        if (isBlank) continue;
        const { row, column } = api.parseCellKey(key);
        minRow = Math.min(minRow, row);
        maxRow = Math.max(maxRow, row);
        minCol = Math.min(minCol, column);
        maxCol = Math.max(maxCol, column);
    }
    if (maxRow < 0) return { minRow: 0, maxRow: 0, minCol: 0, maxCol: 0 };
    return { minRow, maxRow, minCol, maxCol };
}

function applyConditionalFormats() {
    const rules = state.conditionalFormats || [];
    if (!rules.length) return;
    const sorted = [...rules].sort((a, b) => Number(a.row_start) - Number(b.row_start));
    const styleCache = new Map();
    // Duplicate rules are inherently cross-cell: count normalized values
    // within each duplicate rule's range once, then a cell matches when
    // its value appears more than once in that range. Blank cells are
    // never "duplicates" (Excel semantics).
    const duplicateCounts = new Map();
    for (const rule of sorted) {
        if (String(rule.rule_type) !== 'duplicate') continue;
        const counts = new Map();
        state.cells.forEach((cellData, key) => {
            const { row, column } = api.parseCellKey(key);
            if (
                row < Number(rule.row_start) || row >= Number(rule.row_end)
                || column < Number(rule.column_start) || column >= Number(rule.column_end)
            ) return;
            const value = cellData.value_type === 'formula' ? cellData.computed : cellData.value;
            if (value == null || value === '') return;
            const normalized = String(value);
            counts.set(normalized, (counts.get(normalized) || 0) + 1);
        });
        duplicateCounts.set(rule.id, counts);
    }
    state.cells.forEach((cellData, key) => {
        const { row, column } = api.parseCellKey(key);
        for (const rule of sorted) {
            if (
                row < Number(rule.row_start) || row >= Number(rule.row_end)
                || column < Number(rule.column_start) || column >= Number(rule.column_end)
            ) continue;
            const value = cellData.value_type === 'formula' ? cellData.computed : cellData.value;
            const matches = api.conditionalRuleMatches(rule, value, duplicateCounts.get(rule.id));
            if (!matches) continue;
            const merged = { ...(cellData.style || {}), ...(rule.style || {}) };
            styleCache.set(key, merged);
            break;
        }
    });
    state.conditionalStyleCache = styleCache;
}

function conditionalRuleMatches(rule, value, duplicateCounts) {
    const ruleType = rule.rule_type;
    const criteria = rule.criteria || {};
    if (ruleType === 'blank') {
        return value == null || value === '';
    }
    if (ruleType === 'duplicate') {
        if (!duplicateCounts || value == null || value === '') return false;
        return (duplicateCounts.get(String(value)) || 0) > 1;
    }
    if (ruleType === 'text_contains') {
        const needle = String(criteria.text ?? '').toLowerCase();
        return value != null && String(value).toLowerCase().includes(needle);
    }
    if (ruleType === 'cell_value') {
        const operator = criteria.operator || 'gt';
        const target = Number(criteria.value);
        const number = Number(value);
        if (Number.isNaN(number) || Number.isNaN(target)) return false;
        if (operator === 'gt') return number > target;
        if (operator === 'gte') return number >= target;
        if (operator === 'lt') return number < target;
        if (operator === 'lte') return number <= target;
        if (operator === 'eq') return number === target;
        if (operator === 'neq') return number !== target;
        return false;
    }
    return false;
}

function parseFilterColumn(input) {
    const raw = String(input ?? '').trim();
    if (!raw) return null;
    // "B", "B1", or a raw 1-based number like "2".
    if (/^\d+$/.test(raw)) {
        const oneBased = Number(raw);
        return oneBased >= 1 ? oneBased - 1 : null;
    }
    const parsed = parseCellAddress(/^[A-Z]+$/i.test(raw) ? `${raw}1` : raw);
    return parsed ? parsed.column : null;
}

function filterDescription(criterion) {
    const operator = FILTER_OPERATORS.find((o) => o.value === criterion.operator);
    const label = operator ? operator.label : criterion.operator;
    const column = columnLabel(Number(criterion.column));
    if (!operator || !operator.needsValue) return `${column} ${label}`;
    return `${column} ${label} "${formatDisplay(criterion.value)}"`;
}

    Object.assign(api, { usedRange, applyConditionalFormats, conditionalRuleMatches, parseFilterColumn, filterDescription });
}
