/**
 * Per-category loaders for the formula function registry.
 *
 * The 12 function categories are independent modules. Loading all of them on
 * every engine construction pays for the large statistical / engineering /
 * financial graphs even on a sheet whose formulas only use SUM and IF. Each
 * entry here uses a STATIC import specifier (required by the dynamic-import
 * lint and by vite's chunk resolution), so every category becomes its own
 * chunk that is fetched only when loadFunctionCategories() asks for it.
 *
 * The synchronous createFormulaEngine() path keeps registering every category
 * from statically-imported modules for backwards compatibility; new callers
 * that can await use createFormulaEngineAsync() and pay only for what they use.
 */

export const CATEGORY_LOADERS = Object.freeze({
    LOGICAL: { exportName: 'LogicalFunctions', load: () => import('./functions/logical.js') },
    LOOKUP: { exportName: 'LookupFunctions', load: () => import('./functions/lookup.js') },
    AGGREGATE: { exportName: 'AggregateFunctions', load: () => import('./functions/aggregate.js') },
    TEXT: { exportName: 'TextFunctions', load: () => import('./functions/text.js') },
    DATE: { exportName: 'DateFunctions', load: () => import('./functions/date.js') },
    MATH: { exportName: 'MathFunctions', load: () => import('./functions/math.js') },
    TRIG: { exportName: 'TrigFunctions', load: () => import('./functions/trig.js') },
    ADVANCED: { exportName: 'AdvancedFunctions', load: () => import('./functions/advanced.js') },
    INFORMATION: { exportName: 'InformationFunctions', load: () => import('./functions/information.js') },
    FINANCIAL: { exportName: 'FinancialFunctions', load: () => import('./functions/financial.js') },
    STATISTICAL: { exportName: 'StatisticalFunctions', load: () => import('./functions/statistical/index.js') },
    ENGINEERING: { exportName: 'EngineeringFunctions', load: () => import('./functions/engineering.js') },
});

export const CATEGORY_NAMES = Object.freeze(Object.keys(CATEGORY_LOADERS));

// The small, frequently-used graph. createFormulaEngineAsync() loads these
// first; the remaining heavy categories are fetched on demand.
export const CORE_CATEGORY_NAMES = Object.freeze([
    'LOGICAL', 'AGGREGATE', 'MATH', 'TEXT', 'INFORMATION',
]);

/**
 * Dynamically import and register the requested categories on an evaluator.
 * Already-loaded categories are skipped, so repeated calls are cheap.
 *
 * @param {FormulaEvaluator} evaluator - Target evaluator
 * @param {string[]} categories - Category names (unknown names are ignored)
 * @returns {Promise<string[]>} The categories that were newly registered
 */
export async function loadFunctionCategories(evaluator, categories) {
    const loaded = [];
    const requested = categories == null ? CATEGORY_NAMES : categories;
    for (const name of requested) {
        const loader = CATEGORY_LOADERS[name];
        if (!loader) continue;
        if (evaluator._loadedCategories && evaluator._loadedCategories.has(name)) continue;
        const module = await loader.load();
        const functions = module[loader.exportName];
        if (functions) evaluator.registerFunctions(functions);
        if (!evaluator._loadedCategories) evaluator._loadedCategories = new Set();
        evaluator._loadedCategories.add(name);
        loaded.push(name);
    }
    return loaded;
}
