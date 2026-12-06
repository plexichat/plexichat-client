/**
 * PlexiSum Charts
 * 
 * Client-side chart rendering as SVG. Supports bar, column, line, area,
 * pie, and donut chart types. Charts are rendered from data ranges and
 * adapt dynamically to content.
 */

/**
 * ChartEngine
 * 
 * Renders charts from data ranges as inline SVG.
 */
// Chart builders parse every data row on each render, and each row used to
// allocate a fresh `/[$,\s%]/g` to strip currency/grouping decorations before
// parseFloat. The pattern is a constant shared by all three builders, so build
// it lazily once and reuse it. The expression is global; String.prototype.replace
// resets lastIndex itself, and the getter clears it as well so a stray direct
// exec() cannot leave the shared matcher dirty. Only one expression is ever
// created, so the shared value is bounded.
let _numericCleanupRegex = null;
export const numericCleanupRegexStats = { builds: 0 };

export function getNumericCleanupRegex() {
    if (_numericCleanupRegex === null) {
        _numericCleanupRegex = /[$,\s%]/g;
        numericCleanupRegexStats.builds += 1;
    }
    _numericCleanupRegex.lastIndex = 0;
    return _numericCleanupRegex;
}

/** Diagnostics/maintenance seam: drop the shared regex and reset the counter. */
export function clearNumericCleanupRegex() {
    _numericCleanupRegex = null;
    numericCleanupRegexStats.builds = 0;
}

export class ChartEngine {
    /**
     * Create a chart from data
     * @param {Array<Array>} data - 2D data array (first row = headers)
     * @param {Object} config - Chart configuration
     * @param {string} config.type - 'bar' | 'column' | 'line' | 'area' | 'pie' | 'donut'
     * @param {string} config.title - Chart title
     * @param {string} config.color - Primary color
     * @param {number} config.width - Chart width
     * @param {number} config.height - Chart height
     * @returns {string} SVG markup
     */
    create(data, config = {}) {
        const {
            type = 'column',
            title = '',
            color = '#4a90d9',
            width = 400,
            height = 250
        } = config;

        // The returned SVG string is assigned to innerHTML by callers, so every
        // value that reaches an SVG attribute must have a safe lexical form.
        // Titles and labels are escaped by escapeXml() at each sink below;
        // colours and dimensions are constrained here once so that all of the
        // private builders only ever see safe values. Without this, a crafted
        // `color` such as `red" onload="alert(1)` breaks out of the fill/stroke
        // attribute and executes in the embedding document.
        const safeColor = sanitizeSvgColor(color, '#4a90d9');
        const safeWidth = sanitizeSvgDimension(width, 400);
        const safeHeight = sanitizeSvgDimension(height, 250);

        if (!data || data.length < 2) {
            return '<div class="plexisum-chart-empty">No data to chart</div>';
        }

        const headers = data[0];
        const rows = data.slice(1);

        switch (type) {
            case 'bar':
                return this._barChart(headers, rows, { title, color: safeColor, width: safeWidth, height: safeHeight, horizontal: true });
            case 'line':
                return this._lineChart(headers, rows, { title, color: safeColor, width: safeWidth, height: safeHeight, area: false });
            case 'area':
                return this._lineChart(headers, rows, { title, color: safeColor, width: safeWidth, height: safeHeight, area: true });
            case 'pie':
                return this._pieChart(headers, rows, { title, color: safeColor, width: safeWidth, height: safeHeight, donut: false });
            case 'donut':
                return this._pieChart(headers, rows, { title, color: safeColor, width: safeWidth, height: safeHeight, donut: true });
            case 'column':
            default:
                return this._barChart(headers, rows, { title, color: safeColor, width: safeWidth, height: safeHeight, horizontal: false });
        }
    }
    
    /**
     * Render a bar or column chart
     * @private
     */
    _barChart(headers, rows, { title, color, width, height, horizontal }) {
        const padding = { top: 30, right: 20, bottom: 40, left: 60 };
        const plotWidth = width - padding.left - padding.right;
        const plotHeight = height - padding.top - padding.bottom;
        
        // Extract values (use first numeric column)
        let valueCol = -1;
        for (let i = 0; i < headers.length; i++) {
            if (typeof rows[0]?.[i] === 'number' || !isNaN(parseFloat(rows[0]?.[i]))) {
                valueCol = i;
                break;
            }
        }
        
        if (valueCol === -1) return '<div class="plexisum-chart-empty">No numeric data to chart</div>';
        
        const labels = rows.map(r => String(r[0] ?? ''));
        const values = rows.map(r => {
            const num = parseFloat(String(r[valueCol]).replace(getNumericCleanupRegex(), ''));
            return isNaN(num) ? 0 : num;
        });
        
        const max = Math.max(...values, 1);
        const barGap = horizontal ? 6 : 10;
        
        let elements = '';
        
        // Chart title
        if (title) {
            elements += '<text x="' + (width / 2) + '" y="18" text-anchor="middle" font-size="14" font-weight="bold" fill="#e6e6f0">' + 
                escapeXml(title) + '</text>';
        }
        
        // Y-axis gridlines and labels
        const gridLines = 5;
        for (let i = 0; i <= gridLines; i++) {
            const y = padding.top + plotHeight - (plotHeight * i / gridLines);
            const value = max * i / gridLines;
            elements += '<line x1="' + padding.left + '" y1="' + y + '" x2="' + (width - padding.right) + 
                '" y2="' + y + '" stroke="#3a3a4a" stroke-width="0.5"/>';
            elements += '<text x="' + (padding.left - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="10" fill="#8a8a96">' + 
                formatAxisValue(value) + '</text>';
        }
        
        if (horizontal) {
            // Horizontal bar chart
            const barHeight = plotHeight / values.length - barGap;
            values.forEach((value, i) => {
                const barWidth = (value / max) * plotWidth;
                const x = padding.left;
                const y = padding.top + i * (barHeight + barGap);
                const barColor = shadeColor(color, i * 5);
                
                elements += '<rect x="' + x + '" y="' + y + '" width="' + Math.max(barWidth, 1) + 
                    '" height="' + barHeight + '" fill="' + barColor + '" rx="2"/>';
                elements += '<text x="' + (padding.left - 8) + '" y="' + (y + barHeight / 2 + 4) + 
                    '" text-anchor="end" font-size="10" fill="#b6b6c2">' + escapeXml(labels[i]) + '</text>';
                elements += '<text x="' + (x + barWidth + 6) + '" y="' + (y + barHeight / 2 + 4) + 
                    '" font-size="10" fill="#8a8a96">' + formatAxisValue(value) + '</text>';
            });
        } else {
            // Vertical column chart
            const barWidth = plotWidth / values.length - barGap;
            values.forEach((value, i) => {
                const barHeight = (value / max) * plotHeight;
                const x = padding.left + i * (barWidth + barGap);
                const y = padding.top + plotHeight - barHeight;
                const barColor = shadeColor(color, i * 5);
                
                elements += '<rect x="' + x + '" y="' + y + '" width="' + barWidth + 
                    '" height="' + Math.max(barHeight, 1) + '" fill="' + barColor + '" rx="2"/>';
                elements += '<text x="' + (x + barWidth / 2) + '" y="' + (padding.top + plotHeight + 16) + 
                    '" text-anchor="middle" font-size="10" fill="#b6b6c2">' + escapeXml(labels[i]) + '</text>';
                elements += '<text x="' + (x + barWidth / 2) + '" y="' + (y - 5) + 
                    '" text-anchor="middle" font-size="9" fill="#8a8a96">' + formatAxisValue(value) + '</text>';
            });
        }
        
        return '<svg class="plexisum-chart" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + 
            escapeXml(title || 'Chart') + '">' + elements + '</svg>';
    }
    
    /**
     * Render a line or area chart
     * @private
     */
    _lineChart(headers, rows, { title, color, width, height, area }) {
        const padding = { top: 30, right: 20, bottom: 40, left: 60 };
        const plotWidth = width - padding.left - padding.right;
        const plotHeight = height - padding.top - padding.bottom;
        
        let valueCol = -1;
        for (let i = 0; i < headers.length; i++) {
            if (typeof rows[0]?.[i] === 'number' || !isNaN(parseFloat(rows[0]?.[i]))) {
                valueCol = i;
                break;
            }
        }
        
        if (valueCol === -1) return '<div class="plexisum-chart-empty">No numeric data to chart</div>';
        
        const labels = rows.map(r => String(r[0] ?? ''));
        const values = rows.map(r => {
            const num = parseFloat(String(r[valueCol]).replace(getNumericCleanupRegex(), ''));
            return isNaN(num) ? 0 : num;
        });
        
        const max = Math.max(...values, 1);
        const min = Math.min(...values, 0);
        const range = max - min || 1;
        
        let elements = '';
        
        if (title) {
            elements += '<text x="' + (width / 2) + '" y="18" text-anchor="middle" font-size="14" font-weight="bold" fill="#e6e6f0">' + 
                escapeXml(title) + '</text>';
        }
        
        // Gridlines
        const gridLines = 5;
        for (let i = 0; i <= gridLines; i++) {
            const y = padding.top + plotHeight - (plotHeight * i / gridLines);
            const value = min + range * i / gridLines;
            elements += '<line x1="' + padding.left + '" y1="' + y + '" x2="' + (width - padding.right) + 
                '" y2="' + y + '" stroke="#3a3a4a" stroke-width="0.5"/>';
            elements += '<text x="' + (padding.left - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="10" fill="#8a8a96">' + 
                formatAxisValue(value) + '</text>';
        }
        
        // Build points
        const stepX = plotWidth / (values.length - 1 || 1);
        const points = values.map((value, i) => {
            const x = padding.left + i * stepX;
            const y = padding.top + plotHeight - ((value - min) / range) * plotHeight;
            return { x, y };
        });
        
        // Area fill
        if (area && points.length > 1) {
            const areaPath = points.map((p, i) => 
                (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1)
            ).join(' ') + ' L' + points[points.length - 1].x.toFixed(1) + ',' + (padding.top + plotHeight) + 
            ' L' + points[0].x.toFixed(1) + ',' + (padding.top + plotHeight) + ' Z';
            elements += '<path d="' + areaPath + '" fill="' + color + '" opacity="0.15"/>';
        }
        
        // Line path
        if (points.length > 1) {
            const linePath = points.map((p, i) => 
                (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1)
            ).join(' ');
            elements += '<path d="' + linePath + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round"/>';
        }
        
        // Data points
        points.forEach((p, i) => {
            elements += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3" fill="' + color + '"/>';
            elements += '<text x="' + p.x + '" y="' + (padding.top + plotHeight + 16) + 
                '" text-anchor="middle" font-size="10" fill="#b6b6c2">' + escapeXml(labels[i]) + '</text>';
        });
        
        return '<svg class="plexisum-chart" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + 
            escapeXml(title || 'Chart') + '">' + elements + '</svg>';
    }
    
    /**
     * Render a pie or donut chart
     * @private
     */
    _pieChart(headers, rows, { title, _color, width, height, donut }) {
        const cx = width / 2;
        const cy = height / 2 + 10;
        const radius = Math.min(width, height) / 2 - 30;
        const innerRadius = donut ? radius * 0.6 : 0;
        
        let valueCol = -1;
        for (let i = 0; i < headers.length; i++) {
            if (typeof rows[0]?.[i] === 'number' || !isNaN(parseFloat(rows[0]?.[i]))) {
                valueCol = i;
                break;
            }
        }
        
        if (valueCol === -1) return '<div class="plexisum-chart-empty">No numeric data to chart</div>';
        
        const labels = rows.map(r => String(r[0] ?? ''));
        const values = rows.map(r => {
            const num = parseFloat(String(r[valueCol]).replace(getNumericCleanupRegex(), ''));
            return isNaN(num) ? 0 : Math.abs(num);
        });
        
        const total = values.reduce((a, b) => a + b, 0);
        if (total === 0) return '<div class="plexisum-chart-empty">No data to chart</div>';
        
        let elements = '';
        
        if (title) {
            elements += '<text x="' + cx + '" y="18" text-anchor="middle" font-size="14" font-weight="bold" fill="#e6e6f0">' + 
                escapeXml(title) + '</text>';
        }
        
        // Draw slices
        let startAngle = -Math.PI / 2;
        const sliceColors = [
            '#4a90d9', '#34d399', '#f59e0b', '#f87171',
            '#a78bfa', '#2dd4bf', '#fb7185', '#60a5fa'
        ];
        
        values.forEach((value, i) => {
            const sliceAngle = (value / total) * 2 * Math.PI;
            const endAngle = startAngle + sliceAngle;
            const sliceColor = sliceColors[i % sliceColors.length];
            
            if (donut) {
                // Donut slice (arc)
                const path = describeArc(cx, cy, radius, startAngle, endAngle) +
                    describeArc(cx, cy, innerRadius, endAngle, startAngle, true);
                elements += '<path d="' + path + '" fill="' + sliceColor + '" stroke="#16161f" stroke-width="1"/>';
            } else {
                // Pie slice (wedge)
                const path = 'M' + cx + ',' + cy + 
                    ' L' + (cx + radius * Math.cos(startAngle)).toFixed(1) + ',' + (cy + radius * Math.sin(startAngle)).toFixed(1) + 
                    ' A' + radius + ',' + radius + ' 0 ' + (sliceAngle > Math.PI ? 1 : 0) + ' 1 ' + 
                    (cx + radius * Math.cos(endAngle)).toFixed(1) + ',' + (cy + radius * Math.sin(endAngle)).toFixed(1) + ' Z';
                elements += '<path d="' + path + '" fill="' + sliceColor + '" stroke="#16161f" stroke-width="1"/>';
            }
            
            // Label
            const labelAngle = startAngle + sliceAngle / 2;
            const labelRadius = radius * 0.7;
            const lx = cx + labelRadius * Math.cos(labelAngle);
            const ly = cy + labelRadius * Math.sin(labelAngle);
            elements += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + 
                '" text-anchor="middle" font-size="10" fill="#e6e6f0">' + 
                ((value / total) * 100).toFixed(1) + '%</text>';
            
            startAngle = endAngle;
        });
        
        // Legend
        const legendY = height - 20;
        const legendX = 20;
        labels.forEach((label, i) => {
            const sliceColor = sliceColors[i % sliceColors.length];
            const y = legendY - i * 16;
            if (y < 30) return;
            elements += '<rect x="' + legendX + '" y="' + (y - 10) + '" width="10" height="10" fill="' + sliceColor + '" rx="2"/>';
            elements += '<text x="' + (legendX + 16) + '" y="' + y + '" font-size="10" fill="#b6b6c2">' + 
                escapeXml(label) + '</text>';
        });
        
        return '<svg class="plexisum-chart" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + 
            escapeXml(title || 'Chart') + '">' + elements + '</svg>';
    }
}

/**
 * Describe an SVG arc path segment
 * @private
 */
function describeArc(cx, cy, radius, startAngle, endAngle, _reverse = false) {
    const start = {
        x: cx + radius * Math.cos(startAngle),
        y: cy + radius * Math.sin(startAngle)
    };
    const end = {
        x: cx + radius * Math.cos(endAngle),
        y: cy + radius * Math.sin(endAngle)
    };
    const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
    
    return 'M' + start.x.toFixed(1) + ',' + start.y.toFixed(1) + 
        ' A' + radius + ',' + radius + ' 0 ' + largeArc + ' 1 ' + 
        end.x.toFixed(1) + ',' + end.y.toFixed(1);
}

/**
 * Shade a color by percentage
 * @private
 */
function shadeColor(color, percent) {
    const num = parseInt(color.replace('#', ''), 16);
    const amt = Math.round(2.55 * percent);
    const r = Math.min(255, Math.max(0, (num >> 16) + amt));
    const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00FF) + amt));
    const b = Math.min(255, Math.max(0, (num & 0x0000FF) + amt));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

/**
 * Format axis values compactly
 * @private
 */
function formatAxisValue(value) {
    if (Math.abs(value) >= 1e9) return (value / 1e9).toFixed(1) + 'B';
    if (Math.abs(value) >= 1e6) return (value / 1e6).toFixed(1) + 'M';
    if (Math.abs(value) >= 1e3) return (value / 1e3).toFixed(1) + 'K';
    if (Number.isInteger(value)) return String(value);
    return value.toFixed(1);
}

/**
 * Escape XML special characters
 * @private
 */
function escapeXml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

/**
 * Keep a caller-supplied colour from breaking out of an SVG attribute.
 *
 * Only the colour syntaxes the chart engine itself emits are accepted: hex
 * colours (#rgb/#rgba/#rrggbb/#rrggbbaa), numeric rgb()/rgba() literals and
 * plain CSS named colours (letters only). Quotes, angle brackets, `url(...)`,
 * expressions, semicolons and other attribute-breaking characters are
 * rejected in favour of the fallback.
 *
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
 * Coerce a caller-supplied SVG dimension to a finite, positive number so it
 * cannot inject markup through a `width="..."`/`height="..."` attribute or
 * produce an unusable viewBox.
 *
 * @private
 */
function sanitizeSvgDimension(value, fallback) {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 && num <= 50000 ? num : fallback;
}
