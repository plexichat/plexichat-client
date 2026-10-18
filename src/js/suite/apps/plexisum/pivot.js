/**
 * PlexiSum Pivot Tables
 * 
 * Client-side pivot table engine. Takes a data range and creates
 * summarized pivot tables with row/column grouping, value aggregation,
 * and filtering.
 */

/**
 * PivotTableEngine
 * 
 * Creates pivot tables from data ranges.
 */
export class PivotTableEngine {
    /**
     * Create a pivot table from data
     * @param {Array<Array>} data - 2D data array (first row = headers)
     * @param {Object} config - Pivot configuration
     * @param {Array<string>} config.rows - Column names for row grouping
     * @param {Array<string>} config.columns - Column names for column grouping
     * @param {Array<Object>} config.values - Value aggregations [{field, agg}]
     * @param {Object} config.filters - Filter criteria {field: value}
     * @returns {Object} Pivot result
     */
    create(data, config = {}) {
        if (!data || data.length < 2) {
            return { headers: [], rows: [], totals: {} };
        }
        
        const headers = data[0];
        const rows = data.slice(1);
        const colIndex = {};
        
        headers.forEach((header, i) => {
            colIndex[String(header)] = i;
        });
        
        const rowFields = config.rows || [];
        const colFields = config.columns || [];
        const values = config.values || [];
        const filters = config.filters || {};
        
        // Apply filters
        const filteredRows = rows.filter(row => {
            for (const [field, value] of Object.entries(filters)) {
                const idx = colIndex[field];
                if (idx === undefined) continue;
                if (String(row[idx]) !== String(value)) return false;
            }
            return true;
        });
        
        // Build row group map
        const rowGroups = new Map();
        for (const row of filteredRows) {
            const key = rowFields.map(f => String(row[colIndex[f]] ?? '')).join('|');
            if (!rowGroups.has(key)) {
                rowGroups.set(key, []);
            }
            rowGroups.get(key).push(row);
        }
        
        // Build column group map
        const colGroups = new Set();
        for (const row of filteredRows) {
            const key = colFields.map(f => String(row[colIndex[f]] ?? '')).join('|');
            colGroups.add(key);
        }
        
        // Build pivot table
        const pivotRows = [];
        const totals = {};
        
        for (const [rowKey, groupRows] of rowGroups) {
            const rowValues = rowKey.split('|');
            const pivotRow = { ...rowValues };
            
            // Aggregate values
            for (const colKey of colGroups) {
                const colValues = colKey.split('|');
                const matchingRows = groupRows.filter(row => {
                    return colFields.every((field, i) => 
                        String(row[colIndex[field]] ?? '') === colValues[i]
                    );
                });
                
                for (const valueConfig of values) {
                    const field = valueConfig.field;
                    const agg = valueConfig.agg || 'sum';
                    const fieldIdx = colIndex[field];
                    const cellKey = colKey + '|' + field + '|' + agg;
                    
                    pivotRow[cellKey] = this._aggregate(
                        matchingRows.map(r => r[fieldIdx]),
                        agg
                    );
                }
            }
            
            // Row totals
            for (const valueConfig of values) {
                const field = valueConfig.field;
                const agg = valueConfig.agg || 'sum';
                const fieldIdx = colIndex[field];
                const totalKey = 'total|' + field + '|' + agg;
                pivotRow[totalKey] = this._aggregate(
                    groupRows.map(r => r[fieldIdx]),
                    agg
                );
            }
            
            pivotRows.push(pivotRow);
        }
        
        // Grand totals
        for (const valueConfig of values) {
            const field = valueConfig.field;
            const agg = valueConfig.agg || 'sum';
            const fieldIdx = colIndex[field];
            const totalKey = field + '|' + agg;
            totals[totalKey] = this._aggregate(
                filteredRows.map(r => r[fieldIdx]),
                agg
            );
        }
        
        return {
            headers: this._buildHeaders(rowFields, colFields, values),
            rows: pivotRows,
            totals,
            rowGroups: Array.from(rowGroups.keys()),
            columnGroups: Array.from(colGroups)
        };
    }
    
    /**
     * Build pivot table headers
     * @private
     */
    _buildHeaders(rowFields, colFields, values) {
        const headers = [...rowFields];
        
        for (const colField of colFields) {
            for (const valueConfig of values) {
                headers.push(`${colField}:${valueConfig.field}:${valueConfig.agg}`);
            }
        }
        
        // Row totals
        for (const valueConfig of values) {
            headers.push(`Total:${valueConfig.field}:${valueConfig.agg}`);
        }
        
        return headers;
    }
    
    /**
     * Aggregate values
     * @private
     */
    _aggregate(values, agg) {
        const numbers = values.map(v => {
            if (typeof v === 'number') return v;
            const num = parseFloat(String(v ?? '').replace(/[$,\s%]/g, ''));
            return isNaN(num) ? null : num;
        }).filter(v => v !== null);
        
        switch (agg) {
            case 'sum':
                return numbers.reduce((a, b) => a + b, 0);
            case 'count':
                return values.filter(v => v !== null && v !== undefined && v !== '').length;
            case 'counta':
                return values.filter(v => v !== null && v !== undefined).length;
            case 'avg':
            case 'average':
                return numbers.length > 0 ? numbers.reduce((a, b) => a + b, 0) / numbers.length : 0;
            case 'min':
                return numbers.length > 0 ? Math.min(...numbers) : 0;
            case 'max':
                return numbers.length > 0 ? Math.max(...numbers) : 0;
            case 'product':
                return numbers.reduce((a, b) => a * b, 1);
            case 'stddev':
                return this._stddev(numbers);
            case 'var':
                return this._variance(numbers);
            default:
                return numbers.reduce((a, b) => a + b, 0);
        }
    }
    
    /**
     * Calculate standard deviation
     * @private
     */
    _stddev(values) {
        if (values.length < 2) return 0;
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
        return Math.sqrt(variance);
    }
    
    /**
     * Calculate variance
     * @private
     */
    _variance(values) {
        if (values.length < 2) return 0;
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        return values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
    }
}

/**
 * Render a pivot table as a 2D grid
 * @param {Object} pivot - Pivot result from PivotTableEngine
 * @returns {Array<Array>} 2D grid ready for display
 */
export function pivotToGrid(pivot) {
    if (!pivot) return [];
    
    const grid = [];
    grid.push(pivot.headers);
    
    for (const row of pivot.rows) {
        grid.push(Object.values(row));
    }
    
    // Grand totals row
    const totalRow = Object.values(pivot.totals);
    grid.push(['Grand Total', ...totalRow]);
    
    return grid;
}

/**
 * Auto-configure a pivot from a data range
 * @param {Array<Array>} data - 2D data array
 * @returns {Object} Suggested pivot config
 */
export function autoConfigurePivot(data) {
    if (!data || data.length < 2) return { rows: [], columns: [], values: [] };
    
    const headers = data[0];
    const rows = data.slice(1);
    
    // Find categorical columns (low cardinality) for grouping
    const categorical = [];
    const numeric = [];
    
    headers.forEach((header, i) => {
        const colValues = rows.map(r => r[i]).filter(v => v !== null && v !== undefined);
        const unique = new Set(colValues.map(v => String(v)));
        
        if (unique.size <= Math.max(3, colValues.length * 0.3)) {
            categorical.push(header);
        } else {
            numeric.push(header);
        }
    });
    
    return {
        rows: categorical.slice(0, 1),
        columns: categorical.slice(1, 2),
        values: numeric.slice(0, 1).map(field => ({ field, agg: 'sum' }))
    };
}
