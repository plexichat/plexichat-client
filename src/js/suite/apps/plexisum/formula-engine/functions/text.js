/**
 * Text Functions
 * 
 * LEN, UPPER, LOWER, TRIM, LEFT, RIGHT, MID, CONCAT, CONCATENATE
 * EXACT, PROPER, SUBSTITUTE, TEXT, VALUE, NUMBERVALUE, FIND, SEARCH
 * REPLACE, REPT, CLEAN, T, N, CHAR, CODE
 */

import { toNumber, toText, isError, scalarize, ErrorCodes } from '../evaluator.js';

// The longest string one REPT call may build, in UTF-16 code units. The
// server engine enforces the same limit (its MAX_REPT_CHARS): a single
// formula must not materialise a multi-gigabyte string on a read path, and
// Excel's own cell limit is 32,767 characters.
const MAX_REPT_UNITS = 32767;

// A complete signed decimal, optionally in scientific notation.
const NUMERIC_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Bounded cache of Intl.NumberFormat instances for TEXT()'s number formats.
 *
 * TEXT() runs once per rendered cell and a PlexiSum grid can hold thousands of
 * cells. `Number.prototype.toLocaleString('en-US', options)` constructs a fresh
 * Intl.NumberFormat on every call; that constructor is orders of magnitude more
 * expensive than the `.format()` it exists to serve. Only immutable formatters
 * are cached, keyed by (kind, locale, options) -- never by a cell value -- and
 * the value is still passed to `.format()` on every call, so no formatted output
 * can go stale. The option bags below are fixed literals, so the live path
 * creates at most two formatters.
 */
export const TEXT_FORMATTER_CACHE_CAP = 8;
export const textFormatterCache = new Map();

/** Return a shared NumberFormat for a locale + literal option bag (LRU bounded). */
export function getTextNumberFormatter(locale, options) {
    const key = `number\u0000${locale}\u0000${JSON.stringify(options)}`;
    const cached = textFormatterCache.get(key);
    if (cached !== undefined) {
        // Refresh recency; the formatter itself is immutable after creation.
        textFormatterCache.delete(key);
        textFormatterCache.set(key, cached);
        return cached;
    }
    const formatter = new Intl.NumberFormat(locale, options);
    if (textFormatterCache.size >= TEXT_FORMATTER_CACHE_CAP) {
        textFormatterCache.delete(textFormatterCache.keys().next().value);
    }
    textFormatterCache.set(key, formatter);
    return formatter;
}

/** Diagnostics/maintenance seam: drop every cached formatter. */
export function clearTextFormatterCache() {
    textFormatterCache.clear();
}

const TEXT_COMMA_OPTIONS = Object.freeze({ maximumFractionDigits: 0 });
const TEXT_CURRENCY_OPTIONS = Object.freeze({
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

/**
 * Read a numeric string the way Excel's VALUE does.
 *
 * ``parseFloat`` stops at the first character it cannot read, so "1,234"
 * parsed as 1 and "1.5abc" parsed as 1.5 instead of failing. Excel strips
 * thousands separators, a leading currency symbol, a trailing percent sign and
 * a parenthesised negative, then requires the rest to be a complete number.
 *
 * @param {string} raw - Text to parse.
 * @param {string} groupSeparator - Separator to discard, or '' if none left.
 * @returns {number} The parsed value.
 * @throws {Error} ``#VALUE!`` when the text is not a number.
 */
function parseNumericText(raw, groupSeparator = ',') {
    let text = raw.trim();
    if (text === '') throw new Error(ErrorCodes.VALUE);
    let sign = 1;
    if (text.startsWith('(') && text.endsWith(')')) {
        sign = -1;
        text = text.slice(1, -1).trim();
    }
    let scale = 1;
    if (text.endsWith('%')) {
        scale = 100;
        text = text.slice(0, -1).trim();
    }
    if (text.startsWith('$')) text = text.slice(1);
    if (groupSeparator) text = text.split(groupSeparator).join('');
    if (!NUMERIC_TEXT.test(text)) throw new Error(ErrorCodes.VALUE);
    const num = parseFloat(text);
    if (!Number.isFinite(num)) throw new Error(ErrorCodes.VALUE);
    return (sign * num) / scale;
}

/**
 * Flatten CONCAT/CONCATENATE arguments to a list of values.
 *
 * A range argument reaches the function as a row-major matrix ([[1],[2],[3]]
 * for A1:A3), and joining that with Array#toString put a comma between every
 * cell: CONCAT(A1:A3) answered "1,2,3" where Excel concatenates the cells and
 * the server engine answers "123". Flattening first concatenates cell by cell;
 * a blank cell flattens to null and toText renders it as the empty string.
 *
 * @param {Array} args - The evaluated function arguments.
 * @returns {Array} Every scalar argument, in order.
 */
function concatValues(args) {
    const values = [];
    const collect = (value) => {
        if (Array.isArray(value)) value.forEach(collect);
        else {
            // An error cell inside a range propagates out of CONCAT the way an
            // error operand written into the formula does: CONCAT(A1:A5) is
            // #DIV/0! when A5 holds 1/0, not "123x#DIV/0!".
            if (isError(value)) throw new Error(value);
            values.push(value);
        }
    };
    args.forEach(collect);
    return values;
}

export const TextFunctions = {
    /**
     * LEN(text)
     */
    LEN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return toText(args[0]).length;
    },
    
    /**
     * UPPER(text)
     */
    UPPER: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return toText(args[0]).toUpperCase();
    },
    
    /**
     * LOWER(text)
     */
    LOWER: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return toText(args[0]).toLowerCase();
    },
    
    /**
     * TRIM(text)
     */
    TRIM: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // Excel deletes leading/trailing spaces and collapses every internal
        // run down to a single space. A plain ``.trim()`` only handled the
        // ends, so "a   b" came back unchanged -- and it also stripped tabs,
        // which Excel's TRIM leaves alone because it only knows about spaces.
        return toText(args[0]).replace(/ +/g, ' ').replace(/^ | $/g, '');
    },
    
    /**
     * LEFT(text, [num_chars])
     */
    LEFT: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = toText(args[0]);
        const numChars = args.length === 2 ? toNumber(args[1]) : 1;
        if (numChars < 0) throw new Error(ErrorCodes.VALUE);
        return text.slice(0, numChars);
    },
    
    /**
     * RIGHT(text, [num_chars])
     */
    RIGHT: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = toText(args[0]);
        const numChars = args.length === 2 ? toNumber(args[1]) : 1;
        if (numChars < 0) throw new Error(ErrorCodes.VALUE);
        // Truncate before slicing. `slice(-0.5)` is `slice(-0)`, i.e. the
        // whole string, so RIGHT("abc", 0.5) used to return "abc" where Excel
        // and the server engine take 0 characters. Zero also needs its own
        // branch because `slice(-0)` is `slice(0)`, the whole string.
        const count = Math.trunc(numChars);
        if (count === 0) return '';
        return text.slice(-count);
    },
    
    /**
     * MID(text, start_num, num_chars)
     */
    MID: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const text = toText(args[0]);
        const startNum = toNumber(args[1]);
        const numChars = toNumber(args[2]);
        
        if (startNum < 1) throw new Error(ErrorCodes.VALUE);
        if (numChars < 0) throw new Error(ErrorCodes.VALUE);
        
        // Excel truncates fractional start_num/num_chars to integers before
        // slicing, the same rule the server engine applies with int(). Slicing
        // with the raw floats truncated each slice bound separately via
        // ToInteger, so MID("hello", 1.9, 1.9) sliced (0, 2) and answered "he"
        // where Excel answers MID("hello", 1, 1) = "h".
        const start = Math.trunc(startNum);
        const count = Math.trunc(numChars);
        return text.slice(start - 1, start - 1 + count);
    },
    
    /**
     * CONCAT(text1, [text2], ...)
     */
    CONCAT: (args) => {
        return concatValues(args).map(a => toText(a)).join('');
    },
    
    /**
     * CONCATENATE(text1, [text2], ...)
     */
    CONCATENATE: (args) => {
        return concatValues(args).map(a => toText(a)).join('');
    },
    
    /**
     * EXACT(text1, text2)
     */
    EXACT: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        return toText(args[0]) === toText(args[1]);
    },
    
    /**
     * PROPER(text)
     */
    PROPER: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // Excel capitalises the first letter of every run of letters and
        // lower-cases the rest, so "hello wORLD" is "Hello World". The old
        // version only up-cased the first letter and left "WORLD" shouting.
        return toText(args[0]).replace(
            /[a-zA-Z]+/g,
            word => word[0].toUpperCase() + word.slice(1).toLowerCase(),
        );
    },
    
    /**
     * SUBSTITUTE(text, old_text, new_text, [instance_num])
     */
    SUBSTITUTE: (args) => {
        if (args.length < 3 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        
        const text = toText(args[0]);
        const oldText = toText(args[1]);
        const newText = toText(args[2]);
        
        if (oldText === '') return text;
        
        if (args.length === 4) {
            // Excel truncates a fractional instance_num to an integer, the
            // same rule it applies to every count argument (the server engine
            // reads it with ``int()``). Without the truncation the loop below
            // never matched ``count === instanceNum`` for a fractional value,
            // so it walked every occurrence and then fell through to the
            // replace-all branch: SUBSTITUTE("aaaa", "a", "b", 1.5) answered
            // "bbbb" where Excel substitutes only the first and answers
            // "baaa".
            const instanceNum = Math.trunc(toNumber(args[3]));
            if (instanceNum < 1) throw new Error(ErrorCodes.VALUE);
            
            // Replace only the Nth occurrence
            let start = 0;
            let count = 0;
            while (count < instanceNum) {
                const pos = text.indexOf(oldText, start);
                if (pos === -1) return text;
                count++;
                if (count === instanceNum) {
                    return text.slice(0, pos) + newText + text.slice(pos + oldText.length);
                }
                start = pos + 1;
            }
        }
        
        // Replace all occurrences
        return text.split(oldText).join(newText);
    },
    
    /**
     * TEXT(value, format_text)
     */
    TEXT: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        
        const value = args[0];
        const format = toText(args[1]);
        
        if (typeof value === 'number') {
            // Excel rounds half away from zero, the same rule ROUND follows.
            // Math.round rounds a negative half toward +Infinity, so
            // TEXT(-0.5, "0") answered "0" where Excel says "-1".
            if (format === '0') {
                return (value < 0 ? -Math.round(-value) : Math.round(value)).toString();
            }
            if (format === '0.0') return value.toFixed(1);
            if (format === '0.00') return value.toFixed(2);
            if (format === ',') {
                return getTextNumberFormatter('en-US', TEXT_COMMA_OPTIONS).format(value);
            }
            if (format === '$') {
                return '$' + getTextNumberFormatter('en-US', TEXT_CURRENCY_OPTIONS).format(value);
            }
            if (format === '%') return (value * 100).toFixed(1) + '%';
            if (format.includes('yyyy')) {
                // Date formatting. 25569 is the Excel serial of the Unix
                // epoch, so it is subtracted to turn a serial back into a JS
                // timestamp (see parseDate in dynamic-format.js).
                const date = new Date((value - 25569) * 86400 * 1000);
                return date.toISOString().split('T')[0];
            }
        }
        
        return toText(value);
    },
    
    /**
     * VALUE(text)
     */
    VALUE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return parseNumericText(toText(args[0]));
    },
    
    /**
     * NUMBERVALUE(text, [decimal_separator], [group_separator])
     */
    NUMBERVALUE: (args) => {
        if (args.length < 1 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const decimalSep = args.length >= 2 ? toText(args[1]) : '.';
        const groupSep = args.length === 3 ? toText(args[2]) : ',';
        if (decimalSep === '') throw new Error(ErrorCodes.VALUE);
        
        // Remove group separators and replace decimal separator, then validate
        // the whole string instead of letting parseFloat stop early.
        const text = toText(args[0]).split(groupSep).join('').split(decimalSep).join('.');
        return parseNumericText(text, '');
    },
    
    /**
     * FIND(find_text, within_text, [start_num])
     */
    FIND: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);

        const findText = toText(args[0]);
        const withinText = toText(args[1]);
        // Excel truncates a fractional start_num toward zero (FIND("","",1.5)
        // searches from 1); the raw fraction leaked into the past-the-end check
        // below and answered #VALUE! where the server engine returns 1.
        const startNum = args.length === 3 ? Math.trunc(toNumber(args[2])) : 1;

        if (startNum < 1) throw new Error(ErrorCodes.VALUE);

        // indexOf clamps an out-of-range start to the string length, so an
        // empty search string past the end would answer length + 1 where
        // Excel (and the server engine) say #VALUE!.
        if (startNum - 1 > withinText.length) throw new Error(ErrorCodes.VALUE);

        const pos = withinText.indexOf(findText, startNum - 1);
        if (pos === -1) throw new Error(ErrorCodes.VALUE);
        return pos + 1;
    },
    
    /**
     * SEARCH(find_text, within_text, [start_num])
     */
    SEARCH: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);

        const findText = toText(args[0]).toLowerCase();
        const withinText = toText(args[1]).toLowerCase();
        // Truncated like FIND: a fractional start_num is not the past-the-end
        // error the raw value produced.
        const startNum = args.length === 3 ? Math.trunc(toNumber(args[2])) : 1;

        if (startNum < 1) throw new Error(ErrorCodes.VALUE);

        // See FIND: indexOf clamps an out-of-range start, so an empty search
        // string past the end would answer length + 1 instead of #VALUE!.
        if (startNum - 1 > withinText.length) throw new Error(ErrorCodes.VALUE);

        const pos = withinText.indexOf(findText, startNum - 1);
        if (pos === -1) throw new Error(ErrorCodes.VALUE);
        return pos + 1;
    },
    
    /**
     * REPLACE(old_text, start_num, num_chars, new_text)
     */
    REPLACE: (args) => {
        if (args.length !== 4) throw new Error(ErrorCodes.VALUE);
        
        const oldText = toText(args[0]);
        const startNum = toNumber(args[1]);
        const numChars = toNumber(args[2]);
        const newText = toText(args[3]);
        
        if (startNum < 1) throw new Error(ErrorCodes.VALUE);
        // Excel rejects a negative num_chars with #VALUE!, the same rule LEFT,
        // RIGHT and MID already apply. Without the check the slice bound
        // ``startNum - 1 + numChars`` fell below the insertion point and the
        // untouched prefix was duplicated: REPLACE("hello", 2, -1, "X")
        // answered "hXhello".
        if (numChars < 0) throw new Error(ErrorCodes.VALUE);
        
        return oldText.slice(0, startNum - 1) + newText + oldText.slice(startNum - 1 + numChars);
    },
    
    /**
     * REPT(text, number_times)
     */
    REPT: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);

        const text = toText(args[0]);
        const times = toNumber(args[1]);

        if (times < 0) throw new Error(ErrorCodes.VALUE);

        // Bound the allocation the way the server engine does: REPT("x",
        // 10**9) would otherwise try to materialise a multi-gigabyte string
        // on a read path. The limit counts UTF-16 code units -- text.length
        // -- so both engines refuse the same calls.
        if (text.length * Math.trunc(times) > MAX_REPT_UNITS) {
            throw new Error(ErrorCodes.VALUE);
        }

        return text.repeat(times);
    },
    
    /**
     * CLEAN(text)
     */
    CLEAN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // Stripping control characters is the whole point of CLEAN.
        // Filter by code point instead of a control-character regex.
        const text = toText(args[0]);
        let out = '';
        for (const ch of text) {
            const code = ch.codePointAt(0);
            if ((code >= 0x00 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f)) continue;
            out += ch;
        }
        return out;
    },
    
    /**
     * T(value)
     * Returns text if value is text, otherwise returns empty string
     */
    T: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // A range arrives as a matrix; T reads one value, so a multi-cell
        // range is #VALUE! and an error cell propagates, as on the server.
        const value = scalarize(args[0]);
        return typeof value === 'string' ? value : '';
    },

    /**
     * CHAR(number)
     */
    CHAR: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const number = toNumber(args[0]);
        const code = Math.trunc(number);
        if (code < 1 || code > 255) throw new Error(ErrorCodes.VALUE);
        return String.fromCharCode(code);
    },

    /**
     * CODE(text)
     */
    CODE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const text = toText(args[0]);
        if (!text) throw new Error(ErrorCodes.VALUE);
        return text.charCodeAt(0);
    },

};
