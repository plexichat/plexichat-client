/**
 * Every modal/side panel the workspace opens: formatting rules, validation,
 * comments, filters, charts, pivots, sparklines, named ranges, scenarios, goal
 * seek, solver, data tables, print layout, versions, sharing and ranges.
 */

import { FILTER_OPERATORS, MAX_COLUMNS, MAX_ROWS, cellAddress, columnLabel, createIcon, displayValue, parseCellAddress } from './helpers.js';
import {
    addSumComment,
    deleteSumComment,
    deleteSumConditionalFormat,
    deleteSumSheet,
    deleteSumValidation,
    createSumFeature,
    deleteSumFeature,
    listSumFeatures,
    listSumComments,
    listSumConditionalFormats,
    listSumGrants,
    listSumRangePermissions,
    listSumSnapshots,
    listSumValidations,
    renameSumSheet,
    resolveSumComment,
    restoreSumSnapshot,
    revokeSumGrant,
    grantSumWorkbook,
    setSumConditionalFormat,
    setSumFreeze,
    setSumRangePermission,
    setSumValidation,
    removeSumRangePermission,
    sortSumRange,
} from '../../../../api/sum.js';
import { ChartEngine } from '../charts.js';
import { PivotTableEngine, autoConfigurePivot, pivotToGrid } from '../pivot.js';
import { createSparkline } from '../sparklines.js';
import { estimateCellWidth } from '../dynamic-format.js';
import { validateNamedRange, validateScenario } from '../presets.js';
import { goalSeek, minimize } from '../solver.js';
import { oneVariableDataTable, twoVariableDataTable, parseValueList } from '../datatables.js';
import { isSheetProtected, isFullSheetProtection } from '../protection.js';
import { installFormattingPanels } from './panels-formatting.js';
import { installViewPanels } from './panels-views.js';
import { installFeaturePanels } from './panels-features.js';
import { installDataPanels } from './panels-data.js';
import { installSharingPanels } from './panels-sharing.js';

export function installPanels(ctx) {
                const { api } = ctx;
        installFormattingPanels(ctx);
        installViewPanels(ctx);
        installFeaturePanels(ctx);
        installDataPanels(ctx);
        installSharingPanels(ctx);

        

        

        

        

        

        

        

        

        

        

        

        

        

        

        

    Object.assign(api, {  });
}
