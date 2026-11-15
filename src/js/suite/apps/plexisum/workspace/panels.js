/**
 * Every modal/side panel the workspace opens: formatting rules, validation,
 * comments, filters, charts, pivots, sparklines, named ranges, scenarios, goal
 * seek, solver, data tables, print layout, versions, sharing and ranges.
 */

import { installFormattingPanels } from "./panels-formatting.js";
import { installViewPanels } from "./panels-views.js";
import { installFeaturePanels } from "./panels-features.js";
import { installDataPanels } from "./panels-data.js";
import { installSharingPanels } from "./panels-sharing.js";

export function installPanels(ctx) {
                const { api } = ctx;
        installFormattingPanels(ctx);
        installViewPanels(ctx);
        installFeaturePanels(ctx);
        installDataPanels(ctx);
        installSharingPanels(ctx);

        

        

        

        

        

        

        

        

        

        

        

        

        

        

        

    Object.assign(api, {  });
}
