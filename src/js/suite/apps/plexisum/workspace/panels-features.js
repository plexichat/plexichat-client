/** Charts, pivots, sparklines and the saved-features browser. */

import { cellAddress, displayValue } from './helpers.js';
import { createSumFeature, deleteSumFeature, listSumFeatures } from '../../../../api/sum.js';
import { ChartEngine } from '../charts.js';
import { PivotTableEngine, autoConfigurePivot, pivotToGrid } from '../pivot.js';
import { createSparkline } from '../sparklines.js';
// Pivot field names come from (possibly shared) sheet headers and are
// interpolated into `<option value="...">` markup. Use the statically imported,
// immutable escaper — never the mutable `window.escapeHtml` bridge, which DOM
// clobbering or another page script can replace with an identity function and
// turn the field picker into a stored-XSS sink.
import { escapeHtml } from '../../../../ui/sanitize.js';
import { captureRebuildFocus, restoreRebuildFocus } from '../../../../ui/rebuild-focus.js';


/** Escape a field name before it is interpolated into picker markup. */
function escapeFieldName(value) {
    return escapeHtml(value);
}


/** Stable step labels for the chart wizard; exported for tests and a11y. */
export const CHART_WIZARD_STEPS = ['Data', 'Style', 'Preview'];

/**
 * Saved-feature labels are built once, not once per card. openFeaturesPanel()
 * used to construct this five-entry map (and, for unknown types, run two regex
 * replacements) inside featureLabel() for every row of the saved-features list,
 * even though every row draws from the same handful of type strings. Build the
 * map lazily on first lookup and memoize fallback labels in a bounded Map.
 * Both are pure functions of their input, so a hit can never return stale or
 * cross-workbook data; unique server-supplied types cannot grow the memo past
 * the cap.
 */
export const FEATURE_LABEL_MEMO_CAP = 256;
export const featureLabelStats = { builds: 0, misses: 0, hits: 0 };
let _featureLabels = null;
const _featureLabelMemo = new Map();

/** Diagnostic/maintenance seam: drop the hoisted table + memo, reset counters. */
export function resetFeatureLabelStats() {
    _featureLabels = null;
    _featureLabelMemo.clear();
    featureLabelStats.builds = 0;
    featureLabelStats.misses = 0;
    featureLabelStats.hits = 0;
}

function _buildFeatureLabels() {
    featureLabelStats.builds += 1;
    return Object.freeze({
        chart: 'Chart',
        pivot: 'Pivot table',
        sparkline: 'Sparklines',
        named_range: 'Named range',
        scenario: 'Scenario',
    });
}

/** Human-readable label for one saved-feature type. */
export function featureLabel(type) {
    if (_featureLabels === null) _featureLabels = _buildFeatureLabels();
    const key = String(type || 'Feature');
    if (Object.prototype.hasOwnProperty.call(_featureLabels, key)) return _featureLabels[key];
    const hit = _featureLabelMemo.get(key);
    if (hit !== undefined) {
        featureLabelStats.hits += 1;
        return hit;
    }
    featureLabelStats.misses += 1;
    const label = key.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
    if (_featureLabelMemo.size >= FEATURE_LABEL_MEMO_CAP) _featureLabelMemo.clear();
    _featureLabelMemo.set(key, label);
    return label;
}


/** Extract the header field names from a header-first data grid. */
export function pivotFields(data) {
    if (!Array.isArray(data) || !data.length) return [];
    return data[0].map((header, index) => String(header || `Column ${index + 1}`));
}

/** Convert builder buckets into the PivotTableEngine config shape. */
export function pivotConfigFromBuckets(buckets = {}) {
    const values = (Array.isArray(buckets.values) ? buckets.values : []).map((entry) => ({
        field: entry.field,
        agg: ['sum', 'count', 'avg', 'min', 'max'].includes(entry.agg) ? entry.agg : 'sum',
    }));
    const filters = {};
    for (const entry of (Array.isArray(buckets.filters) ? buckets.filters : [])) {
        if (entry.field && entry.value !== '') filters[entry.field] = entry.value;
    }
    return {
        rows: (Array.isArray(buckets.rows) ? buckets.rows : []).map((entry) => entry.field),
        columns: (Array.isArray(buckets.columns) ? buckets.columns : []).map((entry) => entry.field),
        values,
        filters,
    };
}

export function installFeaturePanels(ctx) {
    const { state, root, api } = ctx;

    function openChartPanel() {
    const { data: selectedData } = api.readRangeData();
    const { body } = api.makePanel('Chart wizard');
    const config = { type: 'column', title: state.title, color: '#4a90d9' };
    let range = api.selectedRangeLabel();
    let step = 0;

    const indicator = document.createElement('div');
    indicator.className = 'plexisum-wizard-steps';
    indicator.setAttribute('aria-label', 'Chart wizard steps');
    body.appendChild(indicator);
    const stepBody = document.createElement('div');
    stepBody.className = 'plexisum-wizard-step';
    body.appendChild(stepBody);
    const preview = document.createElement('div');
    preview.className = 'plexisum-chart-stage plexisum-wizard-preview';
    body.appendChild(preview);
    const nav = document.createElement('div');
    nav.className = 'plexisum-wizard-nav';
    body.appendChild(nav);

    const chartData = () => {
        const cells = typeof api.readRangeCells === 'function' ? api.readRangeCells(range) : null;
        return Array.isArray(cells) && cells.length ? cells : selectedData;
    };
    const drawPreview = () => {
        preview.innerHTML = new ChartEngine().create(chartData(), {
            type: config.type,
            title: config.title,
            color: config.color,
            width: 360,
            height: 220,
        });
    };

    const render = () => {
        indicator.innerHTML = '';
        CHART_WIZARD_STEPS.forEach((label, index) => {
            const chip = document.createElement('span');
            chip.className = `plexisum-wizard-step-chip${index === step ? ' is-active' : ''}${index < step ? ' is-done' : ''}`;
            chip.textContent = `${index + 1}. ${label}`;
            chip.setAttribute('aria-current', index === step ? 'step' : 'false');
            indicator.appendChild(chip);
        });

        stepBody.innerHTML = '';
        if (step === 0) {
            const hint = document.createElement('p');
            hint.className = 'plexisum-panel-hint';
            hint.textContent = 'Choose the data range. The first row is used as headers.';
            const field = document.createElement('input');
            field.type = 'text';
            field.className = 'plexisum-wizard-range';
            field.value = range;
            field.setAttribute('aria-label', 'Chart data range');
            field.addEventListener('input', () => {
                range = field.value;
                drawPreview();
            });
            const pick = document.createElement('button');
            pick.type = 'button';
            pick.className = 'btn btn-secondary btn-sm';
            pick.textContent = 'Pick on grid…';
            pick.addEventListener('click', async () => {
                const start = await api.showCellPicker({ title: 'Chart range — first cell', value: 'A1' });
                if (!start) return;
                const end = await api.showCellPicker({ title: 'Chart range — last cell', value: start });
                if (!end) return;
                range = `${start}:${end}`;
                field.value = range;
                drawPreview();
            });
            stepBody.append(hint, field, pick);
        } else if (step === 1) {
            const typeSel = document.createElement('select');
            typeSel.setAttribute('aria-label', 'Chart type');
            typeSel.innerHTML = ['column', 'bar', 'line', 'area', 'pie', 'donut']
                .map((type) => `<option value="${type}"${config.type === type ? ' selected' : ''}>${type[0].toUpperCase()}${type.slice(1)}</option>`)
                .join('');
            typeSel.addEventListener('change', () => { config.type = typeSel.value; drawPreview(); });
            const titleInput = document.createElement('input');
            titleInput.type = 'text';
            titleInput.value = config.title;
            titleInput.setAttribute('aria-label', 'Chart title');
            let previewTimer = null;
            const schedulePreview = () => {
                clearTimeout(previewTimer);
                previewTimer = setTimeout(drawPreview, 100);
            };
            titleInput.addEventListener('input', () => { config.title = titleInput.value; schedulePreview(); });
            const colorInput = document.createElement('input');
            colorInput.type = 'color';
            colorInput.value = config.color;
            colorInput.setAttribute('aria-label', 'Chart color');
            colorInput.addEventListener('input', () => { config.color = colorInput.value; schedulePreview(); });
            stepBody.append(typeSel, titleInput, colorInput);
        } else {
            const summary = document.createElement('p');
            summary.className = 'plexisum-panel-hint';
            summary.textContent = `${config.type} chart · ${range} · preview updates live as you change earlier steps.`;
            stepBody.appendChild(summary);
        }

        nav.innerHTML = '';
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'btn btn-secondary btn-sm';
        back.textContent = 'Back';
        back.setAttribute('aria-label', 'Previous wizard step');
        back.disabled = step === 0;
        back.addEventListener('click', () => { step -= 1; render(); });
        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'btn btn-primary btn-sm';
        next.textContent = step === CHART_WIZARD_STEPS.length - 1 ? 'Done' : 'Next';
        next.setAttribute('aria-label', 'Next wizard step');
        next.disabled = step === CHART_WIZARD_STEPS.length - 1;
        next.addEventListener('click', () => { step += 1; render(); });
        nav.append(back, next);
        drawPreview();
    };
    render();

    api.appendSaveButton(body, 'Save chart', () => ({
        featureType: 'chart',
        definition: {
            type: config.type,
            title: config.title,
            color: config.color,
            range,
        },
    }));
    }
    function openPivotPanel() {
    const { data: selectedData } = api.readRangeData();
    const { body } = api.makePanel('Pivot table builder');
    const hint = document.createElement('p');
    hint.className = 'plexisum-panel-hint';
    hint.textContent = 'Assign fields to rows, columns, values and filters. The table updates live.';
    body.appendChild(hint);

    const data = () => {
        const cells = typeof api.readRangeCells === 'function' ? api.readRangeCells(api.selectedRangeLabel()) : null;
        return Array.isArray(cells) && cells.length ? cells : selectedData;
    };
    const fields = pivotFields(data());
    const suggested = autoConfigurePivot(data());
    const buckets = {
        rows: (suggested.rows || []).map((field) => ({ field })),
        columns: (suggested.columns || []).map((field) => ({ field })),
        values: (suggested.values || []).map((value) => ({ field: value.field, agg: value.agg || 'sum' })),
        filters: [],
    };

    const builder = document.createElement('div');
    builder.className = 'plexisum-pivot-builder';
    body.appendChild(builder);
    const preview = document.createElement('div');
    preview.className = 'plexisum-pivot-stage';
    preview.setAttribute('tabindex', '0');
    preview.setAttribute('role', 'region');
    preview.setAttribute('aria-label', 'Pivot table preview');
    body.appendChild(preview);

    const engine = new PivotTableEngine();
    const render = () => {
        // render() clears builder.innerHTML on every state change (add/remove
        // field, aggregation edit). The filter-value inputs live inside that
        // host, so rebuild them from the model and then hand focus + caret
        // back to the same logical filter instead of dropping them to <body>.
        const focusState = captureRebuildFocus(document);
        builder.innerHTML = '';
        const bucketDefs = [
            { key: 'rows', label: 'Rows' },
            { key: 'columns', label: 'Columns' },
            { key: 'values', label: 'Values' },
            { key: 'filters', label: 'Filters' },
        ];
        for (const def of bucketDefs) {
            const row = document.createElement('div');
            row.className = 'plexisum-pivot-bucket';
            const label = document.createElement('strong');
            label.textContent = def.label;
            row.appendChild(label);
            for (const [index, entry] of buckets[def.key].entries()) {
                const chip = document.createElement('span');
                chip.className = 'plexisum-builder-chip';
                chip.textContent = entry.field;
                if (def.key === 'values' || def.key === 'filters') {
                    const control = document.createElement(def.key === 'values' ? 'select' : 'input');
                    if (def.key === 'values') {
                        control.setAttribute('aria-label', `Aggregation for ${entry.field}`);
                        control.innerHTML = ['sum', 'count', 'avg', 'min', 'max']
                            .map((a) => `<option value="${a}"${entry.agg === a ? ' selected' : ''}>${a.toUpperCase()}</option>`)
                            .join('');
                        control.addEventListener('change', () => {
                            buckets.values[index].agg = control.value;
                            render();
                        });
                    } else {
                        control.type = 'text';
                        control.placeholder = 'value';
                        control.value = entry.value || '';
                        control.setAttribute('aria-label', `Filter value for ${entry.field}`);
                        // Stable identity: the rebuilt input must be found by
                        // restoreRebuildFocus() even though the node is new.
                        control.setAttribute('data-rebuild-key', `pivot-filter-value-${def.key}-${index}`);
                        control.addEventListener('input', () => {
                            buckets.filters[index].value = control.value;
                            renderPreview();
                        });
                    }
                    chip.appendChild(control);
                }
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'icon-btn';
                remove.setAttribute('aria-label', `Remove ${entry.field} from ${def.label}`);
                remove.textContent = '×';
                remove.addEventListener('click', () => {
                    buckets[def.key].splice(index, 1);
                    render();
                });
                chip.appendChild(remove);
                row.appendChild(chip);
            }
            const select = document.createElement('select');
            select.setAttribute('aria-label', `Add field to ${def.label}`);
            select.innerHTML = `<option value="">Add field…</option>${fields
                .filter((field) => !buckets[def.key].some((entry) => entry.field === field))
                .map((field) => `<option value="${escapeFieldName(field)}">${escapeFieldName(field)}</option>`).join('')}`;
            select.addEventListener('change', () => {
                if (!select.value) return;
                buckets[def.key].push({ field: select.value, agg: 'sum', value: '' });
                render();
            });
            row.appendChild(select);
            builder.appendChild(row);
        }
        restoreRebuildFocus(focusState, document, builder);
        renderPreview();
    };

    const renderPreview = () => {
        const config = pivotConfigFromBuckets(buckets);
        const source = data();
        if (!source.length || !config.values.length) {
            preview.innerHTML = '';
            const empty = document.createElement('p');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'Select at least one numeric value field to build a pivot table.';
            preview.appendChild(empty);
            return;
        }
        preview.replaceChildren(api.renderTable(pivotToGrid(engine.create(source, config))));
    };
    render();

    api.appendSaveButton(body, 'Save pivot', () => ({
        featureType: 'pivot',
        definition: {
            ...pivotConfigFromBuckets(buckets),
            range: api.selectedRangeLabel(),
        },
    }));
    }
    function openSparklinePanel() {
    const { data, rowStart, columnStart, rowEnd, columnEnd } = api.readRangeData();
    const { body } = api.makePanel('Sparklines');
    const hint = document.createElement('p');
    hint.className = 'plexisum-panel-hint';
    hint.textContent = `Range ${api.selectedRangeLabel()} · one sparkline per row across its numeric cells.`;
    body.appendChild(hint);
    const typeSel = document.createElement('select');
    typeSel.setAttribute('aria-label', 'Sparkline type');
    typeSel.innerHTML = ['line', 'column', 'winloss']
        .map((type) => `<option value="${type}">${type[0].toUpperCase()}${type.slice(1)}</option>`)
        .join('');
    body.appendChild(typeSel);
    const stage = document.createElement('div');
    stage.className = 'plexisum-sparkline-stage';
    body.appendChild(stage);
    const render = () => {
        stage.innerHTML = '';
        const svgs = [];
        for (const row of data) {
            const values = row
                .map((value) => (value === '' ? null : Number(value)))
                .filter((value) => value !== null && Number.isFinite(value));
            if (values.length) {
                svgs.push(createSparkline(values, { type: typeSel.value, width: 340, height: 24 }));
            }
        }
        if (!svgs.length) {
            const empty = document.createElement('p');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'No numeric values in the selected range.';
            stage.appendChild(empty);
            return;
        }
        for (const svg of svgs) {
            const wrap = document.createElement('div');
            wrap.className = 'plexisum-sparkline-row';
            wrap.innerHTML = svg;
            stage.appendChild(wrap);
        }
    };
    typeSel.addEventListener('change', render);
    render();
    api.appendSaveButton(body, 'Save sparklines', () => ({
        featureType: 'sparkline',
        definition: {
            type: typeSel.value,
            range: `${cellAddress(rowStart, columnStart)}:${cellAddress(rowEnd, columnEnd)}`,
        },
    }));
    }

    async function openFeaturesPanel() {
    const { body } = api.makePanel('Saved features');
    const list = document.createElement('div');
    list.className = 'plexisum-feature-list';
    body.appendChild(list);
    const result = await listSumFeatures(state.workbookId);
    const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
    if (!features.length) {
        const empty = document.createElement('p');
        empty.className = 'plexisum-panel-empty';
        empty.textContent = 'No saved features yet.';
        list.appendChild(empty);
        return;
    }
    for (const feature of features) {
        const card = document.createElement('div');
        card.className = 'plexisum-feature-card';
        const head = document.createElement('div');
        head.className = 'plexisum-feature-head';
        const label = document.createElement('strong');
        label.textContent = api.featureLabel(feature.feature_type);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'icon-btn';
        del.textContent = '×';
        del.setAttribute('aria-label', `Delete ${feature.feature_type}`);
        del.addEventListener('click', async () => {
            const res = await deleteSumFeature(state.workbookId, feature.id);
            if (res?.error) {
                window.showToast(`Could not delete: ${res.error.message || 'request failed'}`, 'error');
            } else {
                card.remove();
                window.showToast('Deleted', 'success');
            }
        });
        head.append(label, del);
        card.appendChild(head);
        api.renderFeaturePreview(feature, card);
        list.appendChild(card);
    }
    }

    function readRangeCells(rangeText) {
    const bounds = api.parseRangeBounds(rangeText);
    if (!bounds) return null;
    const data = [];
    for (let r = bounds.rowStart; r < bounds.rowEnd; r += 1) {
        const row = [];
        for (let c = bounds.columnStart; c < bounds.columnEnd; c += 1) {
            const cell = state.cells.get(api.cellKey(r, c));
            row.push(cell ? displayValue(cell) : '');
        }
        data.push(row);
    }
    return data;
    }

    function renderFeaturePreview(feature, card) {
    const definition = feature.definition || {};
    const range = definition.range;
    const data = range ? api.readRangeCells(range) : null;
    const stage = document.createElement('div');
    if (feature.feature_type === 'chart' && data) {
        stage.className = 'plexisum-chart-stage';
        stage.innerHTML = new ChartEngine().create(data, {
            type: definition.type || 'column',
            title: definition.title || state.title,
            width: 340,
            height: 200,
        });
    } else if (feature.feature_type === 'pivot' && data) {
        stage.className = 'plexisum-pivot-stage';
        stage.setAttribute('tabindex', '0');
        stage.setAttribute('role', 'region');
        stage.setAttribute('aria-label', 'Pivot table preview');
        const config = {
            rows: definition.rows || [],
            columns: definition.columns || [],
            values: definition.values || [],
        };
        const engine = new PivotTableEngine();
        if (config.values.length) {
            stage.replaceChildren(api.renderTable(pivotToGrid(engine.create(data, config))));
        } else {
            stage.replaceChildren(api.renderTable(pivotToGrid(engine.create(data, autoConfigurePivot(data)))));
        }
    } else if (feature.feature_type === 'sparkline' && data) {
        stage.className = 'plexisum-sparkline-stage';
        for (const row of data) {
            const values = row
                .map((value) => (value === '' ? null : Number(value)))
                .filter((value) => value !== null && Number.isFinite(value));
            if (values.length) {
                const wrap = document.createElement('div');
                wrap.className = 'plexisum-sparkline-row';
                wrap.innerHTML = createSparkline(values, { type: definition.type || 'line', width: 320, height: 22 });
                stage.appendChild(wrap);
            }
        }
    } else if (feature.feature_type === 'named_range') {
        const note = document.createElement('p');
        note.className = 'plexisum-panel-hint';
        note.textContent = `${definition.name || '?'} → ${definition.range || '?'}`;
        stage.appendChild(note);
    } else if (feature.feature_type === 'scenario') {
        const note = document.createElement('p');
        note.className = 'plexisum-panel-hint';
        const cells = definition.cells || [];
        note.textContent = `${cells.length} cell${cells.length === 1 ? '' : 's'} snapshot`;
        stage.appendChild(note);
    } else {
        const note = document.createElement('p');
        note.className = 'plexisum-panel-hint';
        note.textContent = range
            ? `Range ${range} is outside the loaded viewport.`
            : 'Definition saved without a data range.';
        stage.appendChild(note);
    }
    card.appendChild(stage);
    }


    async function saveFeature(featureType, definition) {
    try {
        await createSumFeature(state.workbookId, {
            feature_type: featureType,
            definition,
            sheet_id: state.activeSheetId,
        });
        window.showToast('Saved', 'success');
    } catch (err) {
        window.showToast(err?.detail || err?.message || 'Could not save', 'error');
    }
    }

    function appendSaveButton(body, label, definitionGetter) {
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-primary btn-sm';
    save.textContent = label;
    save.addEventListener('click', () => void api.saveFeature(definitionGetter().featureType, definitionGetter().definition));
    body.appendChild(save);
    }

    function selectedRangeLabel() {
    const { data, rowStart, columnStart, rowEnd, columnEnd } = api.readRangeData();
    if (data.length === 1 && data[0].length === 1) {
        return cellAddress(rowStart, columnStart);
    }
    return `${cellAddress(rowStart, columnStart)}:${cellAddress(rowEnd, columnEnd)}`;
    }

    function makePanel(title) {
    const panel = document.createElement('div');
    panel.className = 'plexisum-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    const head = document.createElement('div');
    head.className = 'plexisum-panel-head';
    const label = document.createElement('strong');
    label.setAttribute('role', 'heading');
    label.setAttribute('aria-level', '2');
    label.textContent = title;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-btn plexisum-panel-close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '×';
    close.addEventListener('click', () => panel.remove());
    head.append(label, close);
    const body = document.createElement('div');
    body.className = 'plexisum-panel-body';
    panel.append(head, body);
    root.appendChild(panel);
    // Toolbar buttons (Chart, Data tools, ...) open these panels by
    // click, but focus stayed on the trigger: keyboard users could not
    // reach the Close control or any panel field without a long Tab tour
    // of the workspace. Land focus on Close as soon as a panel opens.
    close.focus?.();
    return { panel, body };
    }

    Object.assign(api, { openChartPanel, openPivotPanel, openSparklinePanel, openFeaturesPanel, readRangeCells, renderFeaturePreview, featureLabel, saveFeature, appendSaveButton, selectedRangeLabel, makePanel });
}
