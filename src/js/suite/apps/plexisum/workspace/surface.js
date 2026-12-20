/**
 * Builds the whole workspace chrome - toolbar, ribbon, format bar, formula bar,
 * column headers, grid host, status bar and sheet tabs - and returns every
 * element it created so the composition root can wire and update them.
 */

import { createIcon, displayValue } from './helpers.js';
import { pinSumWorkbook, setSumWorkbookTemplate } from '../../../../api/sum.js';
import { STYLE_PRESETS } from '../presets.js';
import { setFormatPressed } from './format-aria.js';
import { setTemplateButtonState, templateButtonState } from './template-aria.js';

export function createWorkspaceSurface(container, deps) {
        const { onBack, state, api } = deps;

    const root = document.createElement('section');
    // Shared domain-workspace surface (e2e suite contract) + app styling.
    root.className = 'plexisum-workspace plexisuite-domain-workspace';
    root.setAttribute('aria-label', `${state.title} workbook workspace`);

    const toolbar = document.createElement('div');
    toolbar.className = 'plexisum-toolbar';

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn btn-secondary btn-sm';
    back.append(createIcon('arrow-left'));
    back.appendChild(document.createTextNode(' Back'));
    if (typeof onBack === 'function') back.addEventListener('click', onBack);
    toolbar.appendChild(back);

    const title = document.createElement('strong');
    title.className = 'plexisum-title';
    title.textContent = state.title;
    toolbar.appendChild(title);

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'btn btn-secondary btn-sm';
    pinBtn.setAttribute('aria-label', state.pinned ? 'Unpin workbook' : 'Pin workbook');
    pinBtn.addEventListener('click', () => void togglePin());
    toolbar.appendChild(pinBtn);

    function updatePinButton() {
        pinBtn.innerHTML = '';
        pinBtn.append(createIcon(state.pinned ? 'push-pin' : 'push-pin-simple'));
        pinBtn.appendChild(document.createTextNode(state.pinned ? ' Pinned' : ' Pin'));
        pinBtn.setAttribute('aria-label', state.pinned ? 'Unpin workbook' : 'Pin workbook');
    }

    async function togglePin() {
        const next = !state.pinned;
        const result = await pinSumWorkbook(state.workbookId, next);
        if (result?.error) {
            window.showToast(`Could not ${next ? 'pin' : 'unpin'} workbook: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.pinned = result.pinned === true;
        updatePinButton();
        window.showToast(state.pinned ? 'Workbook pinned' : 'Workbook unpinned', 'success');
    }

    const revision = document.createElement('span');
    revision.className = 'plexisum-revision';
    revision.setAttribute('role', 'status');
    toolbar.appendChild(revision);

    const spacer = document.createElement('span');
    spacer.className = 'plexisum-toolbar-spacer';
    toolbar.appendChild(spacer);

    const csvExport = document.createElement('button');
    csvExport.type = 'button';
    csvExport.className = 'btn btn-secondary btn-sm';
    csvExport.append(createIcon('download-simple'));
    csvExport.appendChild(document.createTextNode(' Export CSV'));
    csvExport.addEventListener('click', () => void api.exportCsv());
    toolbar.appendChild(csvExport);

    const csvImport = document.createElement('button');
    csvImport.type = 'button';
    csvImport.className = 'btn btn-secondary btn-sm';
    csvImport.append(createIcon('upload-simple'));
    csvImport.appendChild(document.createTextNode(' Import CSV'));
    csvImport.addEventListener('click', () => void api.importCsv());
    toolbar.appendChild(csvImport);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'btn btn-secondary btn-sm';
    undoBtn.append(createIcon('arrow-counter-clockwise'));
    undoBtn.appendChild(document.createTextNode(' Undo'));
    undoBtn.title = 'Undo (Ctrl+Z)';
    undoBtn.setAttribute('aria-label', 'Undo (Ctrl+Z)');
    undoBtn.disabled = true;
    undoBtn.addEventListener('click', () => void api.undoLastEdit());
    toolbar.appendChild(undoBtn);

    const redoBtn = document.createElement('button');
    redoBtn.type = 'button';
    redoBtn.className = 'btn btn-secondary btn-sm';
    redoBtn.append(createIcon('arrow-clockwise'));
    redoBtn.appendChild(document.createTextNode(' Redo'));
    redoBtn.title = 'Redo (Ctrl+Shift+Z)';
    redoBtn.setAttribute('aria-label', 'Redo (Ctrl+Shift+Z)');
    redoBtn.disabled = true;
    redoBtn.addEventListener('click', () => void api.redoLastEdit());
    toolbar.appendChild(redoBtn);

    const historyBtn = document.createElement('button');
    historyBtn.type = 'button';
    historyBtn.className = 'btn btn-secondary btn-sm';
    historyBtn.append(createIcon('clock-counter-clockwise'));
    historyBtn.appendChild(document.createTextNode(' History'));
    historyBtn.title = 'Browse the undo/redo history';
    historyBtn.setAttribute('aria-label', 'Edit history');
    historyBtn.addEventListener('click', () => void api.openHistoryPanel());
    toolbar.appendChild(historyBtn);

    const formatRulesBtn = document.createElement('button');
    formatRulesBtn.type = 'button';
    formatRulesBtn.className = 'btn btn-secondary btn-sm';
    formatRulesBtn.append(createIcon('palette'));
    formatRulesBtn.appendChild(document.createTextNode(' Format rules'));
    formatRulesBtn.addEventListener('click', () => void api.openFormatRulesPanel());
    toolbar.appendChild(formatRulesBtn);

    // Freeze panes at the current selection (toggle off when already frozen
    // at that position). The server owns the freeze state; Univer's own
    // freeze commands are also persisted through onPresentationChange.
    const freezeBtn = document.createElement('button');
    freezeBtn.type = 'button';
    freezeBtn.className = 'btn btn-secondary btn-sm';
    freezeBtn.append(createIcon('snowflake'));
    freezeBtn.appendChild(document.createTextNode(' Freeze'));
    freezeBtn.title = 'Freeze rows/columns above and left of the selection';
    freezeBtn.setAttribute('aria-label', 'Freeze panes');
    freezeBtn.addEventListener('click', () => void api.toggleFreeze());
    toolbar.appendChild(freezeBtn);

    // Sort the selected range by the anchor column. The server computes the
    // sort and replies with a new revision; the workspace reloads the
    // viewport so the engine repaints the sorted cells.
    const sortAscBtn = document.createElement('button');
    sortAscBtn.type = 'button';
    sortAscBtn.className = 'btn btn-secondary btn-sm';
    sortAscBtn.append(createIcon('sort-ascending'));
    sortAscBtn.appendChild(document.createTextNode(' Sort A→Z'));
    sortAscBtn.title = 'Sort the selected range by the first column, ascending';
    sortAscBtn.setAttribute('aria-label', 'Sort ascending');
    sortAscBtn.addEventListener('click', () => void api.sortSelection('asc'));
    toolbar.appendChild(sortAscBtn);

    const sortDescBtn = document.createElement('button');
    sortDescBtn.type = 'button';
    sortDescBtn.className = 'btn btn-secondary btn-sm';
    sortDescBtn.append(createIcon('sort-descending'));
    sortDescBtn.appendChild(document.createTextNode(' Sort Z→A'));
    sortDescBtn.title = 'Sort the selected range by the first column, descending';
    sortDescBtn.setAttribute('aria-label', 'Sort descending');
    sortDescBtn.addEventListener('click', () => void api.sortSelection('desc'));
    toolbar.appendChild(sortDescBtn);

    // Auto-fit columns to their content (dynamic formatting). Measures the
    // widest visible value per column and asks the renderer to resize.
    const autoFitBtn = document.createElement('button');
    autoFitBtn.type = 'button';
    autoFitBtn.className = 'btn btn-secondary btn-sm';
    autoFitBtn.append(createIcon('arrows-out-cardinal'));
    autoFitBtn.appendChild(document.createTextNode(' Auto-fit'));
    autoFitBtn.title = 'Resize columns to fit their content';
    autoFitBtn.setAttribute('aria-label', 'Auto-fit columns');
    autoFitBtn.addEventListener('click', () => void api.autoFitColumns());
    toolbar.appendChild(autoFitBtn);

    const chartBtn = document.createElement('button');
    chartBtn.type = 'button';
    chartBtn.className = 'btn btn-secondary btn-sm';
    chartBtn.append(createIcon('chart-bar'));
    chartBtn.appendChild(document.createTextNode(' Chart'));
    chartBtn.title = 'Chart the selected range';
    chartBtn.setAttribute('aria-label', 'Chart the selected range');
    chartBtn.addEventListener('click', () => void api.openChartPanel());
    toolbar.appendChild(chartBtn);

    const pivotBtn = document.createElement('button');
    pivotBtn.type = 'button';
    pivotBtn.className = 'btn btn-secondary btn-sm';
    pivotBtn.append(createIcon('table'));
    pivotBtn.appendChild(document.createTextNode(' Pivot'));
    pivotBtn.title = 'Summarize the selected range as a pivot table';
    pivotBtn.setAttribute('aria-label', 'Pivot table');
    pivotBtn.addEventListener('click', () => void api.openPivotPanel());
    toolbar.appendChild(pivotBtn);

    const sparklineBtn = document.createElement('button');
    sparklineBtn.type = 'button';
    sparklineBtn.className = 'btn btn-secondary btn-sm';
    sparklineBtn.append(createIcon('pulse'));
    sparklineBtn.appendChild(document.createTextNode(' Sparklines'));
    sparklineBtn.title = 'Preview in-cell sparklines for the selected range';
    sparklineBtn.setAttribute('aria-label', 'Sparklines');
    sparklineBtn.addEventListener('click', () => void api.openSparklinePanel());
    toolbar.appendChild(sparklineBtn);

    const featuresBtn = document.createElement('button');
    featuresBtn.type = 'button';
    featuresBtn.className = 'btn btn-secondary btn-sm';
    featuresBtn.append(createIcon('chart-pie'));
    featuresBtn.appendChild(document.createTextNode(' Features'));
    featuresBtn.title = 'Saved charts, pivots, and sparklines';
    featuresBtn.setAttribute('aria-label', 'Saved features');
    featuresBtn.addEventListener('click', () => void api.openFeaturesPanel());
    toolbar.appendChild(featuresBtn);

    const validationBtn = document.createElement('button');
    validationBtn.type = 'button';
    validationBtn.className = 'btn btn-secondary btn-sm';
    validationBtn.append(createIcon('check-square'));
    validationBtn.appendChild(document.createTextNode(' Validation'));
    validationBtn.title = 'Manage data-validation rules for this sheet';
    validationBtn.setAttribute('aria-label', 'Data validation rules');
    validationBtn.addEventListener('click', () => void api.openValidationPanel());
    toolbar.appendChild(validationBtn);

    const commentsBtn = document.createElement('button');
    commentsBtn.type = 'button';
    commentsBtn.className = 'btn btn-secondary btn-sm';
    commentsBtn.append(createIcon('chat-circle'));
    commentsBtn.appendChild(document.createTextNode(' Comments'));
    commentsBtn.title = 'Comments on the selected cell';
    commentsBtn.setAttribute('aria-label', 'Cell comments');
    commentsBtn.addEventListener('click', () => void api.openCommentsPanel());
    toolbar.appendChild(commentsBtn);

    const filterBtn = document.createElement('button');
    filterBtn.type = 'button';
    filterBtn.className = 'btn btn-secondary btn-sm';
    filterBtn.append(createIcon('funnel'));
    filterBtn.appendChild(document.createTextNode(' Filter'));
    filterBtn.title = 'Filter rows by column value';
    filterBtn.setAttribute('aria-label', 'Column filters');
    filterBtn.addEventListener('click', () => void api.openFilterPanel());
    toolbar.appendChild(filterBtn);

    // Data hub: what-if analysis (goal seek, data tables, scenarios), named
    // ranges, and print layout — Excel's Data tab, reachable from one button
    // so the toolbar stays readable.
    const dataBtn = document.createElement('button');
    dataBtn.type = 'button';
    dataBtn.className = 'btn btn-secondary btn-sm';
    dataBtn.append(createIcon('calculator'));
    dataBtn.appendChild(document.createTextNode(' Data'));
    dataBtn.title = 'What-if analysis, named ranges, and print layout';
    dataBtn.setAttribute('aria-label', 'Data tools');
    dataBtn.addEventListener('click', () => void api.openDataHubPanel());
    toolbar.appendChild(dataBtn);

    const readOnlyBanner = document.createElement('div');
    readOnlyBanner.className = 'plexisum-readonly-banner';
    readOnlyBanner.setAttribute('role', 'status');
    readOnlyBanner.style.display = 'none';
    root.appendChild(readOnlyBanner);

    function updatePermissionUi() {
        const canEdit = state.canEdit && !state.busy;
        // loadViewport() re-runs after presence/sync/remote-delta frames and
        // re-enters here with an unchanged permission model. The read-only
        // banner strip is a pure function of state.canEdit, so skip rewriting
        // it when an identical repaint finds the live node still painted. The
        // key lives on the element so a rebuilt surface cannot reuse it; an
        // externally blanked banner forces a repaint. Button/engine state
        // below is still synced on every call (busy toggles affect it).
        const bannerText = state.canEdit
            ? ''
            : 'This workbook is view-only. Ask the owner for edit access to make changes.';
        const bannerDisplay = state.canEdit ? 'none' : 'block';
        const signature = JSON.stringify([bannerText, bannerDisplay]);
        if (readOnlyBanner._readonlyBannerKey !== signature
            || readOnlyBanner.textContent !== bannerText
            || readOnlyBanner.style.display !== bannerDisplay) {
            readOnlyBanner._readonlyBannerKey = signature;
            readOnlyBanner.style.display = bannerDisplay;
            readOnlyBanner.textContent = bannerText;
        }
        // Edit-surface actions are disabled for view-only viewers. The server
        // enforces permissions regardless; this is purely cosmetic.
        const editActions = [
            formatRulesBtn,
            freezeBtn,
            sortAscBtn,
            sortDescBtn,
            validationBtn,
            commentsBtn,
            filterBtn,
            dataBtn,
            templateBtn,
            ...Array.from(formatBar.querySelectorAll('button')),
        ];
        editActions.forEach((button) => {
            if (button && !button.hasAttribute('data-always-enabled')) {
                button.disabled = !canEdit;
            }
        });
        const formulaInput = root.querySelector('.plexisum-formula-input');
        if (formulaInput) formulaInput.disabled = !state.canEdit;
        if (state.canEdit) {
            gridHost.classList.remove('is-readonly');
        } else {
            gridHost.classList.add('is-readonly');
        }
        if (state.univerHandle && typeof state.univerHandle.setReadOnly === 'function') {
            state.univerHandle.setReadOnly(!state.canEdit);
        }
    }

    const snapshotBtn = document.createElement('button');
    snapshotBtn.type = 'button';
    snapshotBtn.className = 'btn btn-secondary btn-sm';
    snapshotBtn.append(createIcon('camera'));
    snapshotBtn.appendChild(document.createTextNode(' Snapshot'));
    snapshotBtn.addEventListener('click', () => void api.takeSnapshot());
    toolbar.appendChild(snapshotBtn);

    const shareBtn = document.createElement('button');
    shareBtn.type = 'button';
    shareBtn.className = 'btn btn-secondary btn-sm';
    shareBtn.append(createIcon('share-network'));
    shareBtn.appendChild(document.createTextNode(' Share'));
    shareBtn.addEventListener('click', () => void api.openSharePanel());
    toolbar.appendChild(shareBtn);

    const templateBtn = document.createElement('button');
    templateBtn.type = 'button';
    templateBtn.className = 'btn btn-secondary btn-sm';
    templateBtn.addEventListener('click', () => void toggleTemplate());
    toolbar.appendChild(templateBtn);
    // The button is a retained node: seed every state-bearing attribute
    // through the same helper the toggle/init paths use, so no static
    // name can outlive a state transition.
    updateTemplateButton();

    function updateTemplateButton() {
        const templateState = templateButtonState(state.isTemplate);
        templateBtn.innerHTML = '';
        templateBtn.append(createIcon('copy'));
        templateBtn.appendChild(document.createTextNode(templateState.text));
        // One sync helper owns the accessible name, pressed state and tooltip
        // on every path (creation, post-load refresh and the toggle itself).
        setTemplateButtonState(templateBtn, state.isTemplate);
    }

    async function toggleTemplate() {
        const next = !state.isTemplate;
        const result = await setSumWorkbookTemplate(state.workbookId, next);
        if (result?.error) {
            window.showToast(`Could not ${next ? 'save' : 'unmark'} template: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.isTemplate = result.is_template === true;
        updateTemplateButton();
        window.showToast(state.isTemplate ? 'Saved as a template' : 'Template removed', 'success');
    }

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'btn btn-secondary btn-sm';
    lockBtn.append(createIcon('lock'));
    lockBtn.appendChild(document.createTextNode(' Ranges'));
    lockBtn.addEventListener('click', () => void api.openRangePanel());
    toolbar.appendChild(lockBtn);

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'btn btn-secondary btn-sm';
    downloadBtn.append(createIcon('file-arrow-down'));
    downloadBtn.appendChild(document.createTextNode(' Download'));
    downloadBtn.addEventListener('click', () => void api.downloadWorkbookFile());
    toolbar.appendChild(downloadBtn);

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'btn btn-secondary btn-sm';
    uploadBtn.append(createIcon('file-arrow-up'));
    uploadBtn.appendChild(document.createTextNode(' Upload'));
    uploadBtn.addEventListener('click', () => void api.uploadWorkbookFile());
    toolbar.appendChild(uploadBtn);

    const xlsxExport = document.createElement('button');
    xlsxExport.type = 'button';
    xlsxExport.className = 'btn btn-secondary btn-sm';
    xlsxExport.append(createIcon('file-xls'));
    xlsxExport.appendChild(document.createTextNode(' Export XLSX'));
    xlsxExport.addEventListener('click', () => void api.exportXlsx());
    toolbar.appendChild(xlsxExport);

    const xlsxImport = document.createElement('button');
    xlsxImport.type = 'button';
    xlsxImport.className = 'btn btn-secondary btn-sm';
    xlsxImport.append(createIcon('file-xls'));
    xlsxImport.appendChild(document.createTextNode(' Import XLSX'));
    xlsxImport.addEventListener('click', () => void api.importXlsx());
    toolbar.appendChild(xlsxImport);

    const versionsBtn = document.createElement('button');
    versionsBtn.type = 'button';
    versionsBtn.className = 'btn btn-secondary btn-sm';
    versionsBtn.append(createIcon('history'));
    versionsBtn.appendChild(document.createTextNode(' Versions'));
    versionsBtn.addEventListener('click', () => void api.openVersionsPanel());
    toolbar.appendChild(versionsBtn);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-danger btn-sm';
    deleteBtn.append(createIcon('trash'));
    deleteBtn.appendChild(document.createTextNode(' Delete'));
    deleteBtn.addEventListener('click', () => void api.deleteWorkbook());
    toolbar.appendChild(deleteBtn);

    // Group the long command surface into a real ribbon. The buttons keep
    // their existing handlers and disabled-state wiring; this only moves
    // them into labelled groups so the commands stay findable.
    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'btn btn-secondary btn-sm';
    settingsBtn.append(createIcon('gear-six'));
    settingsBtn.appendChild(document.createTextNode(' Settings'));
    settingsBtn.title = 'Open Sum settings';
    settingsBtn.addEventListener('click', () => {
        window.location.href = '/settings#plexisum';
    });

    const ribbon = document.createElement('div');
    ribbon.className = 'plexisum-ribbon';
    ribbon.setAttribute('aria-label', 'Workbook commands');
    const ribbonGroups = [
        {
            label: 'File',
            buttons: [csvImport, csvExport, uploadBtn, downloadBtn, xlsxImport, xlsxExport, snapshotBtn, versionsBtn],
        },
        {
            label: 'Edit',
            buttons: [undoBtn, redoBtn, historyBtn, formatRulesBtn, freezeBtn, sortAscBtn, sortDescBtn, autoFitBtn],
        },
        {
            label: 'Analyze',
            buttons: [chartBtn, pivotBtn, sparklineBtn, featuresBtn, validationBtn, commentsBtn, filterBtn, dataBtn],
        },
        {
            label: 'Share',
            buttons: [shareBtn, templateBtn, lockBtn, pinBtn, settingsBtn, deleteBtn],
        },
    ];
    for (const group of ribbonGroups) {
        const section = document.createElement('div');
        section.className = 'plexisum-ribbon-group';
        const label = document.createElement('span');
        label.className = 'plexisum-ribbon-label';
        label.textContent = group.label;
        section.appendChild(label);
        const row = document.createElement('div');
        row.className = 'plexisum-ribbon-row';
        for (const button of group.buttons) row.appendChild(button);
        section.appendChild(row);
        ribbon.appendChild(section);
    }

    root.appendChild(toolbar);
    root.appendChild(ribbon);

    const formatBar = document.createElement('div');
    formatBar.className = 'plexisum-format-bar';
    formatBar.setAttribute('aria-label', 'Formatting toolbar');

    function formatButton(label, icon, title, activeKey) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plexisum-format-btn';
        button.setAttribute('aria-label', title);
        button.setAttribute('title', title);
        setFormatPressed(button, false);
        button.dataset.formatKey = activeKey;
        button.appendChild(createIcon(icon));
        formatBar.appendChild(button);
        return button;
    }

    const boldBtn = formatButton('B', 'text-b', 'Bold', 'bold');
    const italicBtn = formatButton('I', 'text-italic', 'Italic', 'italic');
    const underlineBtn = formatButton('U', 'text-underline', 'Underline', 'underline');

    const fontSize = document.createElement('select');
    fontSize.className = 'plexisum-format-select';
    fontSize.setAttribute('aria-label', 'Font size');
    [8, 10, 12, 14, 16, 18, 20, 24, 28, 32].forEach((size) => {
        const option = document.createElement('option');
        option.value = String(size);
        option.textContent = String(size);
        fontSize.appendChild(option);
    });
    fontSize.value = '12';
    formatBar.appendChild(fontSize);

    const textColor = document.createElement('input');
    textColor.type = 'color';
    textColor.className = 'plexisum-format-color';
    textColor.setAttribute('aria-label', 'Text color');
    textColor.value = '#000000';
    formatBar.appendChild(textColor);

    const fillColor = document.createElement('input');
    fillColor.type = 'color';
    fillColor.className = 'plexisum-format-color';
    fillColor.setAttribute('aria-label', 'Fill color');
    fillColor.value = '#ffffff';
    formatBar.appendChild(fillColor);

    const alignLeft = formatButton('Left', 'text-align-left', 'Align left', 'align');
    alignLeft.dataset.align = 'left';
    const alignCenter = formatButton('Center', 'text-align-center', 'Align center', 'align');
    alignCenter.dataset.align = 'center';
    const alignRight = formatButton('Right', 'text-align-right', 'Align right', 'align');
    alignRight.dataset.align = 'right';

    boldBtn.addEventListener('click', () => void api.applyFormat({ bold: !api.currentCellStyle().bold }));
    italicBtn.addEventListener('click', () => void api.applyFormat({ italic: !api.currentCellStyle().italic }));
    underlineBtn.addEventListener('click', () => void api.applyFormat({ underline: !api.currentCellStyle().underline }));
    fontSize.addEventListener('change', () => void api.applyFormat({ fontSize: Number(fontSize.value) }));
    textColor.addEventListener('input', () => void api.applyFormat({ color: textColor.value }));
    fillColor.addEventListener('input', () => void api.applyFormat({ fill: { color: fillColor.value } }));
    [alignLeft, alignCenter, alignRight].forEach((button) => {
        button.addEventListener('click', () => void api.applyFormat({ align: button.dataset.align }));
    });

    // Cell-style presets: apply a named style (Header/Accent/Currency/…)
    // across the current selection in one click, mirroring Excel's cell
    // styles gallery.
    const stylePreset = document.createElement('select');
    stylePreset.className = 'plexisum-format-select';
    stylePreset.setAttribute('aria-label', 'Cell style presets');
    stylePreset.title = 'Apply a named cell style to the selection';
    const stylePlaceholder = document.createElement('option');
    stylePlaceholder.value = '';
    stylePlaceholder.textContent = 'Styles';
    stylePreset.appendChild(stylePlaceholder);
    for (const [id] of Object.entries(STYLE_PRESETS)) {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = id;
        stylePreset.appendChild(option);
    }
    stylePreset.addEventListener('change', () => {
        const id = stylePreset.value;
        if (!id) return;
        void api.applyFormatRange(STYLE_PRESETS[id]);
        stylePreset.value = '';
    });
    formatBar.appendChild(stylePreset);

    root.appendChild(formatBar);

    const formulaBar = document.createElement('div');
    formulaBar.className = 'plexisum-formula-bar';
    const address = document.createElement('span');
    address.className = 'plexisum-address';
    address.textContent = 'A1';
    // Classic Name box: type A1 or A1:B10 and press Enter to jump/select.
    const nameBox = document.createElement('input');
    nameBox.type = 'text';
    nameBox.className = 'plexisum-name-box';
    nameBox.placeholder = 'A1';
    nameBox.setAttribute('aria-label', 'Name box: jump to a cell or range by address');
    nameBox.setAttribute('autocomplete', 'off');
    nameBox.setAttribute('spellcheck', 'false');
    nameBox.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            api.jumpToAddress(nameBox.value);
            nameBox.blur();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            nameBox.value = address.textContent;
            nameBox.blur();
        }
    });
    nameBox.addEventListener('change', () => api.jumpToAddress(nameBox.value));
    const fx = document.createElement('span');
    fx.className = 'plexisum-fx';
    fx.textContent = 'fx';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'plexisum-formula-input';
    input.setAttribute('aria-label', 'Formula bar');
    // Autocomplete combobox: the suggestion listbox is rendered on demand and
    // linked via aria-controls while open; editing.js keeps expanded/active in
    // sync with the popup.
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            api.commitFormulaInput();
            // Committing from the formula bar advances the selection exactly
            // like committing an in-cell edit (Shift reverses the direction).
            if (typeof api.moveSelection === 'function') {
                if (event.key === 'Tab') api.moveSelection(0, event.shiftKey ? -1 : 1);
                else api.moveSelection(event.shiftKey ? -1 : 1, 0);
            }
        } else if (event.key === 'Escape') {
            event.preventDefault();
            api.cancelEdit();
        }
    });
    input.addEventListener('blur', () => {
        if (state.busy) return;
        const cellData = state.cells.get(api.cellKey(state.selectedRow, state.selectedColumn));
        if (input.value !== displayValue(cellData)) api.commitFormulaInput();
    });
    formulaBar.append(nameBox, address, fx, input);
    root.appendChild(formulaBar);

    // Column-header strip: a filter affordance per visible column. Rendered
    // above the Univer canvas so a user can click a column letter to filter
    // without opening the toolbar panel first.
    const columnHeaders = document.createElement('div');
    columnHeaders.className = 'plexisum-column-headers';
    columnHeaders.setAttribute('role', 'row');
    columnHeaders.setAttribute('aria-label', 'Column headers');
    root.appendChild(columnHeaders);

    const rowHeaders = document.createElement('div');
    rowHeaders.className = 'plexisum-row-headers';
    rowHeaders.setAttribute('role', 'rowgroup');
    rowHeaders.setAttribute('aria-label', 'Row headers');
    root.appendChild(rowHeaders);

    const gridHost = document.createElement('div');
    gridHost.className = 'plexisum-grid-host';
    // The canvas has no focusable cells, so the host itself is the keyboard
    // target for spreadsheet navigation (installKeyboardNavigation in grid.js
    // attaches the handler). role=grid is completed with the row/gridcell
    // accessibility layer added with the virtualized grid.
    gridHost.setAttribute('role', 'grid');
    gridHost.setAttribute('aria-label', `${state.title} spreadsheet grid`);
    gridHost.setAttribute('aria-busy', 'true');
    gridHost.setAttribute('tabindex', '0');
    const a11yRows = document.createElement('div');
    a11yRows.className = 'plexisum-a11y-rows';
    a11yRows.setAttribute('role', 'rowgroup');
    a11yRows.setAttribute('aria-label', 'Visible grid rows');
    gridHost.appendChild(a11yRows);
    root.appendChild(gridHost);

    const statusBar = document.createElement('div');
    statusBar.className = 'plexisum-statusbar';
    // Autosave and workspace actions repaint this strip with short, whole
    // sentences ("Saving 2 cells...", "Saved 2 cells at revision 7"). Declare
    // it atomic so a screen reader reads the complete message once instead of
    // a fragment when setStatus() rewrites the text node.
    statusBar.setAttribute('role', 'status');
    statusBar.setAttribute('aria-live', 'polite');
    statusBar.setAttribute('aria-atomic', 'true');
    root.appendChild(statusBar);

    // Escape closes the topmost open panel. The panels already render a close
    // button; this gives keyboard users the same affordance without a mouse.
    root.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        const open = root.querySelector('.plexisum-panel');
        if (!open) return;
        const close = open.querySelector('.plexisum-panel-close');
        if (close) {
            event.preventDefault();
            close.click();
        } else {
            open.remove();
        }
    });

    const sheetTabs = document.createElement('div');
    sheetTabs.className = 'plexisum-sheet-tabs';
    root.appendChild(sheetTabs);

    container.innerHTML = '';
    container.appendChild(root);

    return {
        root,
        toolbar,
        back,
        title,
        pinBtn,
        updatePinButton,
        togglePin,
        revision,
        spacer,
        csvExport,
        csvImport,
        undoBtn,
        redoBtn,
        historyBtn,
        formatRulesBtn,
        freezeBtn,
        sortAscBtn,
        sortDescBtn,
        autoFitBtn,
        chartBtn,
        pivotBtn,
        sparklineBtn,
        featuresBtn,
        validationBtn,
        commentsBtn,
        filterBtn,
        dataBtn,
        readOnlyBanner,
        updatePermissionUi,
        snapshotBtn,
        shareBtn,
        templateBtn,
        updateTemplateButton,
        toggleTemplate,
        lockBtn,
        downloadBtn,
        uploadBtn,
        xlsxExport,
        xlsxImport,
        versionsBtn,
        deleteBtn,
        settingsBtn,
        ribbon,
        ribbonGroups,
        formatBar,
        formatButton,
        boldBtn,
        italicBtn,
        underlineBtn,
        fontSize,
        textColor,
        fillColor,
        alignLeft,
        alignCenter,
        alignRight,
        stylePreset,
        stylePlaceholder,
        formulaBar,
        address,
        nameBox,
        fx,
        input,
        columnHeaders,
        rowHeaders,
        gridHost,
        statusBar,
        sheetTabs,
    };
}
