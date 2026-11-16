/** Charts, pivots, sparklines and the saved-features browser. */

import { cellAddress, displayValue } from './helpers.js';
import { createSumFeature, deleteSumFeature, listSumFeatures } from '../../../../api/sum.js';
import { ChartEngine } from '../charts.js';
import { PivotTableEngine, autoConfigurePivot, pivotToGrid } from '../pivot.js';
import { createSparkline } from '../sparklines.js';


/** Stable step labels for the chart wizard; exported for tests and a11y. */
export const CHART_WIZARD_STEPS = ['Data', 'Style', 'Preview'];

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
            titleInput.addEventListener('input', () => { config.title = titleInput.value; drawPreview(); });
            const colorInput = document.createElement('input');
            colorInput.type = 'color';
            colorInput.value = config.color;
            colorInput.setAttribute('aria-label', 'Chart color');
            colorInput.addEventListener('input', () => { config.color = colorInput.value; drawPreview(); });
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
    const { data, rowStart, columnStart, rowEnd, columnEnd } = api.readRangeData();
    const { body } = api.makePanel('Pivot table');
    const hint = document.createElement('p');
    hint.className = 'plexisum-panel-hint';
    hint.textContent = `Range ${api.selectedRangeLabel()} · first row is used as headers.`;
    body.appendChild(hint);
    const engine = new PivotTableEngine();
    let config = autoConfigurePivot(data);
    const stage = document.createElement('div');
    stage.className = 'plexisum-pivot-stage';
    body.appendChild(stage);
    const render = () => {
        if (!data.length || !config.values.length) {
            stage.innerHTML = '';
            const empty = document.createElement('p');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'Select a range with at least one header row and one numeric column.';
            stage.appendChild(empty);
            return;
        }
        stage.replaceChildren(api.renderTable(pivotToGrid(engine.create(data, config))));
    };
    render();
    if (config.values.length) {
        const agg = document.createElement('select');
        agg.setAttribute('aria-label', 'Aggregation');
        agg.innerHTML = ['sum', 'count', 'avg', 'min', 'max']
            .map((a) => `<option value="${a}"${config.values[0].agg === a ? ' selected' : ''}>${a.toUpperCase()}</option>`)
            .join('');
        agg.addEventListener('change', () => {
            config = { ...config, values: config.values.map((v) => ({ ...v, agg: agg.value })) };
            render();
        });
        body.insertBefore(agg, stage);
    }
    api.appendSaveButton(body, 'Save pivot', () => ({
        featureType: 'pivot',
        definition: {
            rows: config.rows || [],
            columns: config.columns || [],
            values: config.values || [],
            range: `${cellAddress(rowStart, columnStart)}:${cellAddress(rowEnd, columnEnd)}`,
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

    function featureLabel(type) {
    const labels = {
        chart: 'Chart',
        pivot: 'Pivot table',
        sparkline: 'Sparklines',
        named_range: 'Named range',
        scenario: 'Scenario',
    };
    if (labels[type]) return labels[type];
    return String(type || 'Feature')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());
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
    return { panel, body };
    }

    Object.assign(api, { openChartPanel, openPivotPanel, openSparklinePanel, openFeaturesPanel, readRangeCells, renderFeaturePreview, featureLabel, saveFeature, appendSaveButton, selectedRangeLabel, makePanel });
}
