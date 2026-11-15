// Snowflake id normalisation shared by the voice method groups.

export function stringifySnowflakeIds(value) {
    if (Array.isArray(value)) {
        return value.map(function (item) { return stringifySnowflakeIds(item); });
    }
    if (value && typeof value === 'object') {
        var out = {};
        Object.keys(value).forEach(function (key) {
            var item = value[key];
            if (key === 'id' || key.endsWith('_id') || key.endsWith('_ids') ||
                key.endsWith('Id') || key.endsWith('Ids')) {
                if (Array.isArray(item)) {
                    out[key] = item.map(function (v) { return v == null ? v : String(v); });
                } else {
                    out[key] = item == null ? item : String(item);
                }
            } else {
                out[key] = stringifySnowflakeIds(item);
            }
        });
        return out;
    }
    return value;
}
