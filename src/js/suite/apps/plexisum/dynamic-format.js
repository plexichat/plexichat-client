/**
 * PlexiSum Dynamic Formatting
 * 
 * Auto-fit columns, smart number detection, and content-aware formatting.
 * The format adapts dynamically based on cell content to improve readability.
 */

// detectContentType() runs once per rendered cell (smartDisplayValue,
// cellAlignment, autoFitColumn, analyzeColumnForImprovement) and its string
// branch used to compile seven fresh RegExp literals on every call. These
// patterns are pure constants -- no flags, no state, nothing captured -- so
// build them lazily once and share the single set across every cell. Only seven
// fixed expressions are ever created, so the shared set is bounded. None of
// them is global, so there is no exec lastIndex to reset between cells.
let _contentTypeRegexes = null;
export const contentTypeRegexStats = { builds: 0 };

export function getContentTypeRegexes() {
    if (_contentTypeRegexes === null) {
        _contentTypeRegexes = Object.freeze({
            integer: /^-?\d+$/,
            decimal: /^-?\d+\.\d+$/,
            currency: /^\$[\d,.]+$/,
            percent: /^-?\d+(\.\d+)?%$/,
            isoDate: /^\d{4}-\d{2}-\d{2}$/,
            usDate: /^\d{1,2}\/\d{1,2}\/\d{2,4}$/,
            time: /^\d{1,2}:\d{2}(:\d{2})?$/,
        });
        contentTypeRegexStats.builds += 1;
    }
    return _contentTypeRegexes;
}

/** Diagnostics/maintenance seam: drop the shared regexes and reset the counter. */
export function clearContentTypeRegexes() {
    _contentTypeRegexes = null;
    contentTypeRegexStats.builds = 0;
}

/**
 * Detect the content type of a cell value
 * @param {*} value - The cell value
 * @returns {string} Content type: 'number', 'currency', 'percent', 'date', 'time', 'text', 'boolean', 'blank'
 */
export function detectContentType(value) {
    if (value === null || value === undefined || value === '') {
        return 'blank';
    }
    
    if (typeof value === 'boolean') {
        return 'boolean';
    }
    
    if (typeof value === 'number') {
        // A plain number is always 'number'. Currency is only detected from
        // an explicit currency STRING (e.g. "$1,200.50") — guessing currency
        // from magnitude alone misformats counts and IDs (1,234,567 would
        // render as "$1,234,567.00" otherwise).
        return 'number';
    }
    
    if (typeof value === 'string') {
        const text = value.trim();
        
        // Empty string
        if (text === '') {
            return 'blank';
        }
        
        const rx = getContentTypeRegexes();
        
        // Numeric string
        if (rx.integer.test(text)) {
            return 'number';
        }
        
        // Decimal string
        if (rx.decimal.test(text)) {
            return 'number';
        }
        
        // Currency string
        if (rx.currency.test(text)) {
            return 'currency';
        }
        
        // Percentage string
        if (rx.percent.test(text)) {
            return 'percent';
        }
        
        // Date string (ISO format)
        if (rx.isoDate.test(text)) {
            return 'date';
        }
        
        // Date string (US format)
        if (rx.usDate.test(text)) {
            return 'date';
        }
        
        // Time string
        if (rx.time.test(text)) {
            return 'time';
        }
        
        // Boolean string
        if (text === 'TRUE' || text === 'FALSE') {
            return 'boolean';
        }
        
        return 'text';
    }
    
    return 'text';
}

/**
 * Estimate the display width of a cell value in characters
 * @param {*} value - The cell value
 * @param {Object} style - Optional cell style
 * @returns {number} Estimated character width
 */
export function estimateCellWidth(value, style = {}) {
    const type = detectContentType(value);
    const text = String(value ?? '');
    
    // Base width by content type
    let width = text.length;
    
    // Add padding for formatting
    switch (type) {
        case 'currency':
            width += 2; // $ and decimal places
            break;
        case 'percent':
            width += 1; // % sign
            break;
        case 'date':
            width = 10; // yyyy-mm-dd
            break;
        case 'time':
            width = 8; // hh:mm:ss
            break;
        case 'boolean':
            width = 5; // TRUE/FALSE
            break;
    }
    
    // Font-based adjustment
    if (style.bold) width += 1;
    if (style.fontSize) {
        const factor = style.fontSize / 12;
        width *= factor;
    }
    
    // Minimum width
    return Math.max(width + 2, 8);
}

/**
 * Auto-fit a column based on its content
 * @param {Array} cells - Cell values in the column
 * @param {number} maxWidth - Maximum allowed width in characters
 * @returns {number} Recommended column width
 */
export function autoFitColumn(cells, maxWidth = 50) {
    let maxContent = 0;
    
    for (const cell of cells) {
        const width = estimateCellWidth(cell?.value ?? cell, cell?.style || {});
        maxContent = Math.max(maxContent, width);
    }
    
    return Math.min(maxContent, maxWidth);
}

/**
 * Auto-fit a row based on its content
 * @param {Array} cells - Cell values in the row
 * @param {number} maxHeight - Maximum allowed height in pixels
 * @returns {number} Recommended row height
 */
export function autoFitRow(cells, maxHeight = 100) {
    let maxLines = 1;
    
    for (const cell of cells) {
        const value = cell?.value ?? cell;
        if (typeof value === 'string') {
            const lines = value.split('\n').length;
            maxLines = Math.max(maxLines, lines);
        }
    }
    
    // 20px per line + 8px padding
    return Math.min(maxLines * 20 + 8, maxHeight);
}

/**
 * Bounded cache of Intl.NumberFormat / Intl.DateTimeFormat instances.
 *
 * `formatSmartValue` runs once per rendered cell, and PlexiSum grids can hold
 * thousands of cells. `Number.prototype.toLocaleString('en-US', options)` and
 * `Date.prototype.toLocaleDateString(...)` construct a fresh Intl formatter on
 * every call, and that constructor is orders of magnitude more expensive than
 * the actual `.format()` (see the before/after in the unit test). The option
 * bags below are fixed literals, so there are only a handful of distinct
 * formatters; reusing one per (kind, options) shape removes the repeated
 * constructor work from every cell render.
 *
 * Only the formatter is cached — the value is still passed to `.format()` on
 * every call, so no formatted output can go stale, and the locale is pinned to
 * the same explicit 'en-US' the original used. No caller-provided value is ever
 * stored as a key, so there is no cross-cell/cross-user state to leak.
 */
export const SMART_FORMATTER_CACHE_CAP = 16;
export const smartFormatterCache = new Map();

function _getFormatter(kind, locale, options) {
    const key = `${kind}\u0000${locale}\u0000${JSON.stringify(options || {})}`;
    const cached = smartFormatterCache.get(key);
    if (cached !== undefined) {
        // Refresh LRU recency; the formatter itself is immutable after creation.
        smartFormatterCache.delete(key);
        smartFormatterCache.set(key, cached);
        return cached;
    }
    const formatter = kind === 'date'
        ? new Intl.DateTimeFormat(locale, options)
        : new Intl.NumberFormat(locale, options);
    if (smartFormatterCache.size >= SMART_FORMATTER_CACHE_CAP) {
        const oldest = smartFormatterCache.keys().next().value;
        if (oldest !== undefined) smartFormatterCache.delete(oldest);
    }
    smartFormatterCache.set(key, formatter);
    return formatter;
}

/** Diagnostics/maintenance seam: drop every cached Intl formatter. */
export function clearSmartFormatterCache() {
    smartFormatterCache.clear();
}

// formatSmartValue() runs once per rendered cell, and PlexiSum grids can hold
// thousands of cells. The currency/percent scrubbers below were inline /g
// literals, so every string cell compiled fresh RegExp objects. Build each
// pattern lazily once and share it; the getter resets lastIndex so a global
// regex never carries exec state between cells. Only two fixed expressions
// are ever created, so the shared set is bounded.
let _smartValueRegexes = null;
export const smartValueRegexStats = { builds: 0 };

export function getSmartValueRegexes() {
    if (_smartValueRegexes === null) {
        _smartValueRegexes = {
            currency: /[$,\s]/g,
            percent: /[%\s]/g,
        };
        smartValueRegexStats.builds += 1;
    }
    for (const rx of Object.values(_smartValueRegexes)) rx.lastIndex = 0;
    return _smartValueRegexes;
}

/** Diagnostics/maintenance seam: drop the shared regexes and reset the counter. */
export function clearSmartValueRegexes() {
    _smartValueRegexes = null;
    smartValueRegexStats.builds = 0;
}

/**
 * Format a number based on its content type
 * @param {*} value - The cell value
 * @param {string} type - Optional content type override
 * @returns {string} Formatted display value
 */
export function formatSmartValue(value, type = null) {
    const contentType = type || detectContentType(value);
    
    if (value === null || value === undefined || value === '') {
        return '';
    }
    
    switch (contentType) {
        case 'number':
            if (typeof value === 'number') {
                if (Number.isInteger(value)) {
                    return _getFormatter('number', 'en-US', undefined).format(value);
                }
                return _getFormatter('number', 'en-US', { maximumFractionDigits: 4 }).format(value);
            }
            return String(value);
            
        case 'currency': {
            const num = typeof value === 'number' ? value : parseFloat(String(value).replace(getSmartValueRegexes().currency, ''));
            if (!isNaN(num)) {
                return _getFormatter('number', 'en-US', {
                    style: 'currency',
                    currency: 'USD',
                    maximumFractionDigits: 2
                }).format(num);
            }
            return String(value);
        }
            
        case 'percent': {
            const pct = typeof value === 'number' ? value : parseFloat(String(value).replace(getSmartValueRegexes().percent, ''));
            if (!isNaN(pct)) {
                return _getFormatter('number', 'en-US', {
                    style: 'percent',
                    maximumFractionDigits: 2
                }).format(pct / 100);
            }
            return String(value);
        }
            
        case 'date': {
            const date = parseDate(value);
            if (date) {
                return _getFormatter('date', 'en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric'
                }).format(date);
            }
            return String(value);
        }
            
        case 'time':
            return String(value);

        case 'boolean':
            return value === true || value === 'TRUE' ? 'TRUE' : 'FALSE';

        default:
            return String(value);
    }
}

/**
 * Parse a value into a Date object
 * @param {*} value - Date string or Excel serial
 * @returns {Date|null} Parsed date
 */
function parseDate(value) {
    if (typeof value === 'number') {
        // Excel serial number
        return new Date((value - 25569) * 86400 * 1000);
    }
    
    const text = String(value);
    
    // ISO format
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        const [year, month, day] = text.split('-').map(Number);
        return new Date(year, month - 1, day);
    }
    
    // US format
    if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(text)) {
        const [month, day, year] = text.split('/').map(Number);
        const fullYear = year < 100 ? year + 2000 : year;
        return new Date(fullYear, month - 1, day);
    }
    
    const parsed = new Date(text);
    return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Determine the ideal alignment for a value
 * @param {*} value - The cell value
 * @returns {string} 'left' | 'right' | 'center'
 */
export function idealAlignment(value) {
    const type = detectContentType(value);
    
    switch (type) {
        case 'number':
        case 'currency':
        case 'percent':
        case 'time':
            return 'right';
        case 'boolean':
            return 'center';
        default:
            return 'left';
    }
}

/**
 * Determine ideal font weight for a value
 * @param {*} value - The cell value
 * @returns {string} 'normal' | 'bold'
 */
export function idealFontWeight(value) {
    const type = detectContentType(value);
    return type === 'boolean' ? 'bold' : 'normal';
}

/**
 * Analyze a column to determine if it would benefit from a helper column
 * Dynamic format optimization: detects slow/complex patterns and suggests
 * helper columns that would improve readability.
 * @param {Array} cells - Column cells
 * @returns {Object|null} Column suggestion or null
 */
export function analyzeColumnForImprovement(cells) {
    if (!cells || cells.length < 3) return null;
    
    const types = cells.map(c => detectContentType(c?.value ?? c));
    const typeCount = {};
    
    for (const type of types) {
        typeCount[type] = (typeCount[type] || 0) + 1;
    }
    
    // Find dominant type
    let dominantCount = 0;
    for (const [, count] of Object.entries(typeCount)) {
        if (count > dominantCount) {
            dominantCount = count;
        }
    }
    
    // If more than 30% are text but numbers would help, suggest a numeric column
    const textCount = typeCount.text || 0;
    const numberCount = (typeCount.number || 0) + (typeCount.currency || 0) + (typeCount.percent || 0);
    
    if (textCount > 0 && numberCount === 0 && cells.length >= 5) {
        // Check if text values contain extractable numbers
        let extractable = 0;
        for (const cell of cells) {
            const value = cell?.value ?? cell;
            if (typeof value === 'string') {
                const nums = value.match(/\d+(\.\d+)?/g);
                if (nums && nums.length > 0) {
                    extractable++;
                }
            }
        }
        if (extractable > cells.length * 0.5) {
            return {
                type: 'numeric-helper',
                reason: `${extractable} of ${cells.length} cells contain extractable numbers`,
                suggestion: 'Add a numeric helper column to enable calculations'
            };
        }
    }
    
    // Mixed types suggest splitting
    if (Object.keys(typeCount).length > 2 && cells.length >= 5) {
        return {
            type: 'split-column',
            reason: `Mixed content types: ${Object.keys(typeCount).join(', ')}`,
            suggestion: 'Split into separate columns by content type for better filtering'
        };
    }
    
    return null;
}
