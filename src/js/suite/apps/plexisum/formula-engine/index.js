/**
 * PlexiSum Formula Engine - Client-side modular formula processor
 * 
 * This module provides a complete spreadsheet formula engine that runs
 * entirely client-side for maximum performance. All formula evaluation
 * happens locally, with only cell edits sent to the server.
 */

import { FormulaEvaluator } from './evaluator.js';
import { parseFormula, parseCellRef } from './parser.js';
import { tokenize } from './tokenizer.js';
import { loadFunctionCategories, CORE_CATEGORY_NAMES, CATEGORY_NAMES } from './function-categories.js';

// Re-export all modules
export { FormulaEvaluator, parseFormula, parseCellRef, tokenize };

// Import function modules
import { LogicalFunctions } from './functions/logical.js';
import { LookupFunctions } from './functions/lookup.js';
import { AggregateFunctions } from './functions/aggregate.js';
import { TextFunctions } from './functions/text.js';
import { DateFunctions } from './functions/date.js';
import { MathFunctions } from './functions/math.js';
import { TrigFunctions } from './functions/trig.js';
import { AdvancedFunctions } from './functions/advanced.js';
import { InformationFunctions } from './functions/information.js';
import { FinancialFunctions } from './functions/financial.js';
import { StatisticalFunctions } from './functions/statistical/index.js';
import { EngineeringFunctions } from './functions/engineering.js';

/**
 * Create a formula engine with all functions registered
 * @param {Object} options - Configuration options
 * @returns {FormulaEvaluator} Configured evaluator
 */
export function createFormulaEngine(options = {}) {
    const evaluator = new FormulaEvaluator(options);
    
    // Register all function modules
    evaluator.registerFunctions(LogicalFunctions);
    evaluator.registerFunctions(LookupFunctions);
    evaluator.registerFunctions(AggregateFunctions);
    evaluator.registerFunctions(TextFunctions);
    evaluator.registerFunctions(DateFunctions);
    evaluator.registerFunctions(MathFunctions);
    evaluator.registerFunctions(TrigFunctions);
    evaluator.registerFunctions(AdvancedFunctions);
    evaluator.registerFunctions(InformationFunctions);
    evaluator.registerFunctions(FinancialFunctions);
    evaluator.registerFunctions(StatisticalFunctions);
    evaluator.registerFunctions(EngineeringFunctions);
    // The eager compatibility path has loaded every category, so a later
    // loadFunctionCategories() call is a no-op for this evaluator.
    evaluator._loadedCategories = new Set(CATEGORY_NAMES);
    
    return evaluator;
}

/**
 * Create a formula engine whose heavy function categories are loaded on
 * demand. Only the small core graph (LOGICAL/AGGREGATE/MATH/TEXT/INFORMATION)
 * is registered up front; pass `categories` to choose a different initial
 * set, or call `await loadCategories([...])` on the returned evaluator later.
 *
 * This is the lazy counterpart of the synchronous createFormulaEngine(), which
 * keeps registering all 12 categories for existing callers and tests.
 *
 * @param {Object} options - FormulaEvaluator options
 * @param {string[]} [categories] - Categories to load initially
 * @returns {Promise<FormulaEvaluator>} Engine with the requested categories
 */
export async function createFormulaEngineAsync(options = {}, categories = CORE_CATEGORY_NAMES) {
    const evaluator = new FormulaEvaluator(options);
    await loadFunctionCategories(evaluator, categories);
    // Expose a bound loader so callers can add a category later without
    // importing the loader module themselves.
    evaluator.loadCategories = (names) => loadFunctionCategories(evaluator, names);
    return evaluator;
}

/**
 * Re-export for callers that want to add categories to any evaluator.
 */
export { loadFunctionCategories, CORE_CATEGORY_NAMES, CATEGORY_NAMES };

/**
 * Evaluate a formula string
 * @param {string} formula - The formula to evaluate
 * @param {Function} resolver - Cell resolver function
 * @param {Object} namedRanges - Named ranges dictionary
 * @returns {*} The computed value
 */
export function evaluateFormula(formula, resolver, namedRanges = {}) {
    const evaluator = createFormulaEngine({ namedRanges });
    return evaluator.evaluate(formula, resolver);
}

/**
 * Formula categories for documentation and organization
 */
export const FORMULA_CATEGORIES = {
    LOGICAL: ['IF', 'AND', 'OR', 'NOT', 'IFERROR', 'IFNA', 'TRUE', 'FALSE',
        'IFS', 'SWITCH', 'ISOMITTED', 'LAMBDA', 'LET'],
    LOOKUP: ['VLOOKUP', 'HLOOKUP', 'INDEX', 'MATCH', 'INDIRECT', 'OFFSET', 'LOOKUP', 'CHOOSE',
        'XLOOKUP'],
    // AVERAGEIFS lives here with the other criteria aggregates; listing it in
    // STATISTICAL as well made getAllFormulaNames() report it twice.
    AGGREGATE: ['SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'MIN', 'MAX', 'PRODUCT', 'COUNTBLANK', 'SUMPRODUCT', 'SUMIF', 'COUNTIF', 'AVERAGEIF', 'SUMIFS', 'COUNTIFS', 'AVERAGEIFS'],
    // 'N' belongs to INFORMATION only; listing it here too made getAllFormulaNames()
    // report it twice and inflate the total.
    TEXT: ['LEN', 'UPPER', 'LOWER', 'TRIM', 'LEFT', 'RIGHT', 'MID', 'CONCAT', 'CONCATENATE', 'EXACT', 'PROPER', 'SUBSTITUTE', 'TEXT', 'VALUE', 'NUMBERVALUE', 'FIND', 'SEARCH', 'REPLACE', 'REPT', 'CLEAN', 'T', 'CHAR', 'CODE'],
    DATE: ['DATE', 'YEAR', 'MONTH', 'DAY', 'DAYS', 'EOMONTH', 'EDATE', 'WEEKDAY', 'WEEKNUM', 'NETWORKDAYS', 'WORKDAY', 'TODAY', 'NOW', 'HOUR', 'MINUTE', 'SECOND', 'DATEVALUE', 'TIME'],
    MATH: ['ABS', 'SQRT', 'INT', 'MOD', 'POWER', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'CEILING', 'FLOOR', 'GCD', 'LCM', 'RAND', 'RANDBETWEEN', 'SIGN', 'SUMSQ', 'SUMX2MY2', 'SUMX2PY2', 'SUMXY'],
    TRIG: ['PI', 'RADIANS', 'DEGREES', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2', 'SINH', 'COSH', 'TANH'],
    INFORMATION: ['ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'ISEVEN', 'ISODD', 'ISERROR', 'ISNA', 'TYPE', 'ERROR.TYPE', 'N', 'NA', 'ISREF', 'ISNONTEXT', 'ISFORMULA', 'SHEET', 'SHEETS', 'INFO'],
    FINANCIAL: ['PMT', 'IPMT', 'PPMT', 'FV', 'PV', 'NPV', 'IRR', 'MIRR', 'RATE', 'NPER', 'XNPV', 'SLN', 'SYD', 'DB'],
    STATISTICAL: ['AVERAGEA', 'STDEV', 'STDEVP', 'VAR', 'VARP', 'MEDIAN', 'MODE', 'LARGE', 'SMALL', 'RANK', 'PERCENTILE', 'QUARTILE', 'GEOMEAN', 'HARMEAN', 'AVEDEV', 'DEVSQ', 'CORREL', 'RSQ', 'STEYX', 'FORECAST', 'SLOPE', 'INTERCEPT', 'FREQUENCY', 'MAXA', 'MINA', 'TRIMMEAN', 'STANDARDIZE', 'NORMDIST', 'NORMSDIST', 'NORMINV', 'NORMINVS', 'NORMSINV', 'NEGBINOMDIST', 'BINOMDIST', 'POISSON', 'EXPONDIST', 'WEIBULL', 'GAMMADIST', 'GAMMAINV', 'BETADIST', 'BETAINV', 'LOGEST', 'GROWTH', 'TREND', 'LINEST', 'PERCENTRANK', 'PERMUT', 'COMBIN', 'COMBINA', 'FACT', 'FACTDOUBLE', 'MULTINOMIAL', 'GAMMALN'],
    ENGINEERING: ['BIN2DEC', 'DEC2BIN', 'BIN2HEX', 'HEX2BIN', 'BIN2OCT', 'OCT2BIN', 'DEC2HEX', 'HEX2DEC', 'DEC2OCT', 'OCT2DEC', 'HEX2OCT', 'OCT2HEX', 'BITAND', 'BITOR', 'BITXOR', 'BITLSHIFT', 'BITRSHIFT', 'COMPLEX', 'IMABS', 'IMREAL', 'IMAGINARY', 'IMSUM', 'IMSUB', 'IMPRODUCT', 'IMDIV', 'IMCONJUGATE', 'IMARGUMENT', 'IMEXP', 'IMLOG', 'IMSQRT', 'IMMOD', 'IMCOS', 'IMSIN', 'IMTAN', 'IMCSC', 'IMSEC', 'IMCOT', 'IMCOSH', 'IMSINH', 'IMTANH', 'IMCSCH', 'IMSECH', 'IMCOTH', 'ERF', 'ERFC', 'GESTEP', 'DELTA', 'CONVERT', 'BESSELJ', 'BESSELY'],
    ARRAY: ['ARRAYFORMULA', 'FILTER', 'SORT', 'UNIQUE', 'SEQUENCE', 'RANDARRAY',
        'ANDARRAY', 'ORARRAY', 'HSTACK', 'VSTACK', 'TAKE', 'DROP', 'EXPAND',
        'WRAPROWS', 'WRAPCOLS', 'TOCOL', 'TOROW', 'CHOOSEROWS', 'CHOOSECOLS']
};

/**
 * Get all supported formula names
 * @returns {string[]} Array of formula names
 */
export function getAllFormulaNames() {
    return Object.values(FORMULA_CATEGORIES).flat();
}

/**
 * Get formula count by category
 * @returns {Object} Category counts
 */
export function getFormulaCounts() {
    const counts = {};
    for (const [category, formulas] of Object.entries(FORMULA_CATEGORIES)) {
        counts[category] = formulas.length;
    }
    counts.TOTAL = Object.values(counts).reduce((a, b) => a + b, 0);
    return counts;
}
