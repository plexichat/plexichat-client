/**
 * Every modal/side panel the workspace opens: formatting rules, validation,
 * comments, filters, charts, pivots, sparklines, named ranges, scenarios, goal
 * seek, solver, data tables, print layout, versions, sharing and ranges.
 *
 * The panels are large enough to live in their own phase modules; this module
 * just installs them so the composition root has one call per area.
 */
import { installFormattingPanels } from './panels-formatting.js';
import { installViewPanels } from './panels-views.js';
import { installFeaturePanels } from './panels-features.js';
import { installDataPanels } from './panels-data.js';
import { installSharingPanels } from './panels-sharing.js';

export function installPanels(ctx) {
    installFormattingPanels(ctx);
    installViewPanels(ctx);
    installFeaturePanels(ctx);
    installDataPanels(ctx);
    installSharingPanels(ctx);
}
