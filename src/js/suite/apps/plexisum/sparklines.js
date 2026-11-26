/**
 * PlexiSum Sparklines
 * 
 * Mini in-cell charts rendered as SVG. Supports line, column, and win/loss
 * sparkline types. Sparklines are rendered from cell data ranges and adapt
 * dynamically to the data.
 */

/**
 * Create a sparkline SVG element
 * @param {Array} data - Array of numeric values
 * @param {Object} options - Sparkline options
 * @param {string} options.type - 'line' | 'column' | 'winloss'
 * @param {string} options.color - Sparkline color
 * @param {number} options.width - SVG width
 * @param {number} options.height - SVG height
 * @returns {string} SVG markup
 */
export function createSparkline(data, options = {}) {
    const {
        type = 'line',
        color = '#4a90d9',
        width = 60,
        height = 20
    } = options;
    
    // This helper returns an SVG string that callers assign to innerHTML, so
    // colour and size options must not be able to break out of an attribute.
    // Constrain them once here; every builder below receives the safe values.
    const safeColor = sanitizeSvgColor(color, '#4a90d9');
    const safeWidth = sanitizeSvgDimension(width, 60);
    const safeHeight = sanitizeSvgDimension(height, 20);

    const values = (data || []).filter(v => typeof v === 'number' && !isNaN(v));

    if (values.length === 0) {
        return '<svg class="plexisum-sparkline" aria-hidden="true" width="' + safeWidth + '" height="' + safeHeight + '"></svg>';
    }

    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;

    // Add padding
    const pad = 2;
    const plotWidth = safeWidth - pad * 2;
    const plotHeight = safeHeight - pad * 2;

    switch (type) {
        case 'column':
            return createColumnSparkline(values, min, range, plotWidth, plotHeight, pad, safeColor, safeWidth, safeHeight);
        case 'winloss':
            return createWinLossSparkline(values, plotWidth, plotHeight, pad, safeColor, safeWidth, safeHeight);
        case 'line':
        default:
            return createLineSparkline(values, min, range, plotWidth, plotHeight, pad, safeColor, safeWidth, safeHeight);
    }
}

/**
 * Create a line sparkline
 */
function createLineSparkline(values, min, range, plotWidth, plotHeight, pad, color, width, height) {
    const stepX = plotWidth / (values.length - 1 || 1);
    const points = values.map((value, i) => {
        const x = pad + i * stepX;
        const y = pad + plotHeight - ((value - min) / range) * plotHeight;
        return { x, y };
    });
    
    // Build path
    const path = points.map((p, i) => 
        (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1)
    ).join(' ');
    
    // Build area fill
    const areaPath = path + ' L' + points[points.length - 1].x.toFixed(1) + ',' + (pad + plotHeight) + 
        ' L' + points[0].x.toFixed(1) + ',' + (pad + plotHeight) + ' Z';
    
    return '<svg class="plexisum-sparkline" aria-hidden="true" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' +
        '<path d="' + areaPath + '" fill="' + color + '" opacity="0.15"/>' +
        '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>' +
        '</svg>';
}

/**
 * Create a column sparkline
 */
function createColumnSparkline(values, min, range, plotWidth, plotHeight, pad, color, width, height) {
    const stepX = plotWidth / values.length;
    const barWidth = Math.max(2, stepX * 0.7);
    
    let bars = '';
    values.forEach((value, i) => {
        const barHeight = ((value - min) / range) * plotHeight;
        const x = pad + i * stepX + (stepX - barWidth) / 2;
        const y = pad + plotHeight - barHeight;
        bars += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + 
            '" width="' + barWidth.toFixed(1) + '" height="' + Math.max(barHeight, 1).toFixed(1) + '" fill="' + color + '"/>';
    });
    
    return '<svg class="plexisum-sparkline" aria-hidden="true" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' +
        bars + '</svg>';
}

/**
 * Create a win/loss sparkline
 */
function createWinLossSparkline(values, plotWidth, plotHeight, pad, color, width, height) {
    const stepX = plotWidth / values.length;
    const barWidth = Math.max(2, stepX * 0.6);
    const midY = pad + plotHeight / 2;
    const halfHeight = plotHeight / 2 - 1;
    
    let bars = '';
    values.forEach((value, i) => {
        const x = pad + i * stepX + (stepX - barWidth) / 2;
        if (value > 0) {
            // Win: bar above midline
            bars += '<rect x="' + x.toFixed(1) + '" y="' + (midY - halfHeight).toFixed(1) + 
                '" width="' + barWidth.toFixed(1) + '" height="' + halfHeight.toFixed(1) + '" fill="' + color + '"/>';
        } else {
            // Loss: bar below midline
            bars += '<rect x="' + x.toFixed(1) + '" y="' + midY.toFixed(1) + 
                '" width="' + barWidth.toFixed(1) + '" height="' + halfHeight.toFixed(1) + '" fill="' + color + '" opacity="0.5"/>';
        }
    });
    
    return '<svg class="plexisum-sparkline" aria-hidden="true" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' +
        '<line x1="' + pad + '" y1="' + midY + '" x2="' + (pad + plotWidth) + '" y2="' + midY + 
        '" stroke="#888" stroke-width="0.5"/>' +
        bars + '</svg>';
}

/**
 * Parse a sparkline data range from cell values
 * @param {Array} cells - Cell values
 * @returns {Array} Numeric values
 */
export function sparklineDataFromCells(cells) {
    if (!cells || !Array.isArray(cells)) return [];
    
    return cells.map(cell => {
        if (cell === null || cell === undefined) return null;
        if (typeof cell === 'number') return cell;
        if (typeof cell === 'boolean') return cell ? 1 : 0;
        const num = parseFloat(String(cell).replace(/[$,\s%]/g, ''));
        return isNaN(num) ? null : num;
    }).filter(v => v !== null);
}

/**
 * Detect sparkline trend for auto-formatting
 * @param {Array} values - Numeric values
 * @returns {Object} Trend info
 */
export function detectSparklineTrend(values) {
    if (!values || values.length < 2) return { trend: 'flat', change: 0 };
    
    const first = values[0];
    const last = values[values.length - 1];
    const change = last - first;
    const pctChange = first !== 0 ? (change / Math.abs(first)) * 100 : 0;
    
    let trend = 'flat';
    if (pctChange > 5) trend = 'up';
    else if (pctChange < -5) trend = 'down';
    
    return { trend, change, pctChange };
}

/**
 * Choose a sparkline color based on trend
 * @param {Object} trend - Trend info from detectSparklineTrend
 * @returns {string} Color hex
 */
export function sparklineColorForTrend(trend) {
    if (trend.trend === 'up') return '#34d399';
    if (trend.trend === 'down') return '#f87171';
    return '#4a90d9';
}

/**
 * Keep a caller-supplied colour from breaking out of an SVG attribute.
 * Accepts hex colours, numeric rgb()/rgba() literals and plain CSS named
 * colours only; anything else falls back to a known-safe default.
 * @private
 */
function sanitizeSvgColor(value, fallback) {
    const color = String(value == null ? '' : value).trim();
    if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color)) return color;
    if (/^rgba?\([0-9.,\s%]+\)$/i.test(color)) return color;
    if (/^[A-Za-z]+$/.test(color)) return color;
    return fallback;
}

/**
 * Coerce a caller-supplied SVG dimension to a finite, positive number.
 * @private
 */
function sanitizeSvgDimension(value, fallback) {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 && num <= 50000 ? num : fallback;
}
