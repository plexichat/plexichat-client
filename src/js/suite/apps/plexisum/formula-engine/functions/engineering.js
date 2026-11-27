/**
 * Engineering Functions
 *
 * Number base conversions, bitwise operations, complex number math,
 * and special engineering functions (ERF, GESTEP, DELTA, CONVERT).
 */

import { toNumber, scalarize, ErrorCodes } from '../evaluator.js';

function parseBase(text, base) {
    let cleaned = String(text).trim().toUpperCase();
    // Only the hexadecimal conversions accept a 0X prefix. X is not a
    // binary or octal digit, so stripping it there turned BIN2DEC("0X10")
    // into 2 instead of #NUM!.
    if (base === 16) cleaned = cleaned.replace(/^0X/, '');
    let value = 0;
    for (const char of cleaned) {
        const digit = parseInt(char, base);
        if (isNaN(digit)) throw new Error(ErrorCodes.NUM);
        value = value * base + digit;
    }
    return value;
}

function toBase(value, base, places, digits = null) {
    if (value < 0) {
        // Two's complement for negative numbers (Excel convention, min 10 chars)
        const width = digits ? digits : Math.max(10, Math.ceil(Math.log(Math.abs(value) + 1) / Math.log(base)) + 1);
        value = Math.pow(base, width) + value;
    }
    let result = '';
    let v = Math.abs(value);
    if (v === 0) result = '0';
    while (v > 0) {
        const digit = v % base;
        result = (digit < 10 ? String(digit) : String.fromCharCode(55 + digit)) + result;
        v = Math.floor(v / base);
    }
    if (places !== undefined && places !== null) {
        if (result.length > places) throw new Error(ErrorCodes.NUM);
        result = result.padStart(places, '0');
    }
    return result;
}

// Small local helpers for series expansions (factorial).
const StatisticalHelpers = {
    fact(n) {
        // A factorial past 170 leaves the doubles. Returning as soon as it
        // overflows keeps a huge order from spinning a loop that cannot
        // produce a representable number; the loop below would answer the
        // same Infinity.
        if (n > 170) return Infinity;
        let r = 1;
        for (let i = 2; i <= n; i++) r *= i;
        return r;
    },
};

// A complete signed real number, including scientific notation. Every
// coefficient of a complex number has to read as one of these.
const REAL_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Parse Excel complex-number text into ``{re, im}``.
 *
 * Accepts the full form ("3+4i", "3-4j"), a term with the real part omitted
 * ("4i", "-i"), and a plain real number ("3"), which Excel reads as ``3+0i``.
 *
 * The old single-regex parse let the optional real group swallow the
 * coefficient of a trailing-only imaginary term, so "4i" parsed as ``4+1i``:
 * IMREAL("4i") answered 4 rather than 0, IMAGINARY("4i") answered 1 rather
 * than 4, and IMABS/IMARGUMENT/IMCONJUGATE were wrong with it. It also
 * rejected a bare real, which is why IMREAL("3") and IMSUM("4i", "1") were
 * #NUM! where Excel answers 3 and 1+4i.
 *
 * The suffix (``i`` or ``j``) is reported alongside the coefficients: it is a
 * property of the value's notation, not of the function, and Excel preserves
 * it, so ``IMCONJUGATE("3-4j")`` answers ``3+4j`` rather than ``3+4i``.
 *
 * @param {*} str - The complex number, as text or a number.
 * @returns {{re: number, im: number, suffix: string}} The coefficients and suffix.
 * @throws {Error} ``#NUM!`` when the text is not a complex number.
 */
function parseComplex(str) {
    // A range in the scalar slot follows the pooled rule: an error cell
    // propagates, a one-cell range is that cell and more than one cell is
    // #VALUE!, exactly as the server engine's complex family does. Without
    // scalarize() String(array) comma-joined the cells and every one of them
    // failed to parse into #NUM!.
    str = scalarize(str);
    const text = String(str).trim();
    if (text === '') throw new Error(ErrorCodes.NUM);
    const unit = text[text.length - 1];
    if (unit !== 'i' && unit !== 'j') {
        // No imaginary suffix: a real-only complex number (a + 0i).
        if (!REAL_NUMBER.test(text)) throw new Error(ErrorCodes.NUM);
        return { re: parseFloat(text), im: 0, suffix: 'i' };
    }
    const body = text.slice(0, -1);
    // A bare suffix is the unit imaginary: "i"/"+i" are 1i and "-i" is -1i.
    if (body === '' || body === '+') return { re: 0, im: 1, suffix: unit };
    if (body === '-') return { re: 0, im: -1, suffix: unit };
    // The sign that joins the two terms is the last '+'/'-' that is neither
    // the leading sign nor an exponent sign.
    let split = -1;
    for (let k = body.length - 1; k >= 1; k--) {
        const ch = body[k];
        if ((ch === '+' || ch === '-')
            && body[k - 1] !== 'e' && body[k - 1] !== 'E') {
            split = k;
            break;
        }
    }
    if (split === -1) {
        // No joining sign: the whole body is the imaginary coefficient.
        if (!REAL_NUMBER.test(body)) throw new Error(ErrorCodes.NUM);
        return { re: 0, im: parseFloat(body), suffix: unit };
    }
    const rePart = body.slice(0, split);
    const imPart = body.slice(split);
    if (!REAL_NUMBER.test(rePart)) throw new Error(ErrorCodes.NUM);
    if (imPart === '+') return { re: parseFloat(rePart), im: 1, suffix: unit };
    if (imPart === '-') return { re: parseFloat(rePart), im: -1, suffix: unit };
    if (!REAL_NUMBER.test(imPart)) throw new Error(ErrorCodes.NUM);
    return { re: parseFloat(rePart), im: parseFloat(imPart), suffix: unit };
}

function trimTrailingZeros(text) {
    if (text.indexOf('.') === -1) return text;
    return text.replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Render one coefficient of a complex number the way Excel prints it: at most
 * 15 significant digits, with trailing zeros stripped.
 *
 * `String(value)` exposes binary-floating-point noise that Excel never shows,
 * so IMSUM("0.1", "0.2") used to answer 0.30000000000000004 where Excel
 * answers 0.3.
 *
 * @param {number} value - The coefficient to render.
 * @returns {string} The coefficient as text.
 */
function formatCoefficient(value) {
    if (!Number.isFinite(value)) return String(value);
    if (value === 0) return '0';
    const text = value.toPrecision(15);
    const eIndex = text.indexOf('e');
    if (eIndex === -1) return trimTrailingZeros(text);
    // Exponential form: trim the mantissa and leave the exponent alone.
    return trimTrailingZeros(text.slice(0, eIndex)) + text.slice(eIndex);
}

/**
 * Render ``{re, im}`` in Excel's complex-number text form.
 *
 * @param {{re: number, im: number}} z - The coefficients to render.
 * @param {string} [suffix='i'] - The imaginary unit to print (``i`` or ``j``).
 * @returns {string} The complex number, e.g. ``3+4i`` or ``-4j``.
 * @throws {Error} ``#NUM!`` when a coefficient is not finite. Math.sinh and
 * friends quietly answer Infinity where the server engine's math raises, and a
 * coefficient a double cannot hold is not a complex value on either side; the
 * check keeps ``IMSINH(1e300)`` from printing text like ``Infinity-NaNi``.
 */
function formatComplex(z, suffix = 'i') {
    const { re, im } = z;
    if (!Number.isFinite(re) || !Number.isFinite(im)) throw new Error(ErrorCodes.NUM);
    let result = '';
    if (re !== 0) result += formatCoefficient(re);
    if (im !== 0) {
        const sign = im > 0 && re !== 0 ? '+' : (im > 0 ? '' : '-');
        // The unit imaginary prints as a bare suffix, with no coefficient.
        const mag = formatCoefficient(Math.abs(im));
        result += sign + (mag === '1' ? '' : mag) + suffix;
    }
    return result === '' ? '0' : result;
}

/**
 * Divide one complex value by another.
 *
 * @param {{re: number, im: number}} a - The dividend.
 * @param {{re: number, im: number}} b - The divisor.
 * @returns {{re: number, im: number}} The quotient.
 * @throws {Error} ``#DIV/0!`` when the divisor is zero.
 */
function complexDivide(a, b) {
    const denom = b.re * b.re + b.im * b.im;
    if (denom === 0) throw new Error(ErrorCodes.DIV_ZERO);
    return {
        re: (a.re * b.re + a.im * b.im) / denom,
        im: (a.im * b.re - a.re * b.im) / denom,
    };
}

// The complex sine and cosine, which the tangent and the three reciprocal
// functions are built from: sin(a+bi) = sin a cosh b + i cos a sinh b and
// cos(a+bi) = cos a cosh b - i sin a sinh b.
function complexSin(z) {
    return { re: Math.sin(z.re) * Math.cosh(z.im), im: Math.cos(z.re) * Math.sinh(z.im) };
}

function complexCos(z) {
    return { re: Math.cos(z.re) * Math.cosh(z.im), im: -Math.sin(z.re) * Math.sinh(z.im) };
}

// The complex hyperbolic sine and cosine: sinh(a+bi) = sinh a cos b + i cosh a sin b
// and cosh(a+bi) = cosh a cos b + i sinh a sin b.
function complexSinh(z) {
    return { re: Math.sinh(z.re) * Math.cos(z.im), im: Math.cosh(z.re) * Math.sin(z.im) };
}

function complexCosh(z) {
    return { re: Math.cosh(z.re) * Math.cos(z.im), im: Math.sinh(z.re) * Math.sin(z.im) };
}

/**
 * Bounded, shared CONVERT unit table.
 *
 * CONVERT() is evaluated once per rendered cell; a PlexiSum recalc runs it over
 * tens of thousands of cells. The catalogue is a pure constant: every entry
 * maps an upper-cased unit name to [dimension, factor-to-base] and is read
 * only. Building its 176-entry object inline allocated a fresh table on
 * every cell. It is now built lazily exactly once and reused, so memory is
 * O(1) regardless of sheet size. Only the immutable table is shared; the
 * converted value and both unit names are still read from the cell on every
 * call, so no cell/user state can leak through the cache.
 */
let _convertUnitsTable = null;
export const convertUnitsTableStats = { builds: 0 };

export function getConvertUnitsTable() {
    if (_convertUnitsTable === null) {
        const units = {
            // Length (base: meter)
            'M': ['length', 1], 'METER': ['length', 1], 'METERS': ['length', 1], 'METRE': ['length', 1],
            'CM': ['length', 0.01], 'CENTIMETER': ['length', 0.01], 'CENTIMETERS': ['length', 0.01],
            'MM': ['length', 0.001], 'MILLIMETER': ['length', 0.001], 'MILLIMETERS': ['length', 0.001],
            'KM': ['length', 1000], 'KILOMETER': ['length', 1000], 'KILOMETERS': ['length', 1000],
            'IN': ['length', 0.0254], 'INCH': ['length', 0.0254], 'INCHES': ['length', 0.0254],
            'FT': ['length', 0.3048], 'FOOT': ['length', 0.3048], 'FEET': ['length', 0.3048],
            'YD': ['length', 0.9144], 'YARD': ['length', 0.9144], 'YARDS': ['length', 0.9144],
            'MI': ['length', 1609.344], 'MILE': ['length', 1609.344], 'MILES': ['length', 1609.344],
            'NMI': ['length', 1852], 'NAUTMI': ['length', 1852],
            // Mass (base: gram)
            'G': ['mass', 1], 'GRAM': ['mass', 1], 'GRAMS': ['mass', 1], 'GR': ['mass', 1],
            'KG': ['mass', 1000], 'KILOGRAM': ['mass', 1000], 'KILOGRAMS': ['mass', 1000],
            'MG': ['mass', 0.001], 'MILLIGRAM': ['mass', 0.001], 'MILLIGRAMS': ['mass', 0.001],
            'LB': ['mass', 453.59237], 'LBM': ['mass', 453.59237], 'POUND': ['mass', 453.59237], 'POUNDS': ['mass', 453.59237],
            'OZ': ['mass', 28.349523125], 'OUNCE': ['mass', 28.349523125], 'OUNCES': ['mass', 28.349523125],
            'STONE': ['mass', 6350.29318],
            'TON': ['mass', 907184.74], 'UK_TON': ['mass', 1016046.9088], 'LTON': ['mass', 1016046.9088], 'MTON': ['mass', 1000000],
            // Time (base: second)
            'SEC': ['time', 1], 'SECOND': ['time', 1], 'SECONDS': ['time', 1], 'S': ['time', 1],
            'MIN': ['time', 60], 'MINUTE': ['time', 60], 'MINUTES': ['time', 60], 'MN': ['time', 60],
            'HR': ['time', 3600], 'HOUR': ['time', 3600], 'HOURS': ['time', 3600],
            'DAY': ['time', 86400], 'DAYS': ['time', 86400], 'DY': ['time', 86400],
            'WK': ['time', 604800], 'WEEK': ['time', 604800], 'WEEKS': ['time', 604800],
            'YR': ['time', 31536000], 'YEAR': ['time', 31536000], 'YEARS': ['time', 31536000],
            // Volume (base: liter)
            'L': ['volume', 1], 'LITER': ['volume', 1], 'LITERS': ['volume', 1], 'LTR': ['volume', 1],
            'ML': ['volume', 0.001], 'MILLILITER': ['volume', 0.001], 'MILLILITERS': ['volume', 0.001],
            'CUP': ['volume', 0.2365882365], 'CUPS': ['volume', 0.2365882365],
            'GAL': ['volume', 3.785411784], 'GALLON': ['volume', 3.785411784], 'GALLONS': ['volume', 3.785411784],
            'QT': ['volume', 0.946352946], 'QUART': ['volume', 0.946352946], 'QUARTS': ['volume', 0.946352946],
            'PT': ['volume', 0.473176473], 'PINT': ['volume', 0.473176473], 'PINTS': ['volume', 0.473176473],
            'TSP': ['volume', 0.00492892159375], 'TEASPOON': ['volume', 0.00492892159375],
            'TBSP': ['volume', 0.01478676478125], 'TABLESPOON': ['volume', 0.01478676478125],
            'FL_OZ': ['volume', 0.0295735295625], 'OZ_FL': ['volume', 0.0295735295625],
            // Pressure (base: pascal)
            'PA': ['pressure', 1], 'PASCAL': ['pressure', 1],
            'ATM': ['pressure', 101325], 'ATMOSPHERE': ['pressure', 101325],
            'MMHG': ['pressure', 133.322387415],
            'PSI': ['pressure', 6894.757293168],
            // Excel's "at" is an alias of the standard atmosphere, not the
            // technical atmosphere (98066.5 Pa) it used to hold.
            'BAR': ['pressure', 100000], 'AT': ['pressure', 101325],
            // Force (base: newton)
            'N': ['force', 1], 'NEWTON': ['force', 1], 'NEWTONS': ['force', 1],
            'DYN': ['force', 0.00001], 'DYNE': ['force', 0.00001], 'DYNES': ['force', 0.00001],
            'LBF': ['force', 4.4482216152605], 'POUND_FORCE': ['force', 4.4482216152605],
            // Energy (base: joule)
            'J': ['energy', 1], 'JOULE': ['energy', 1], 'JOULES': ['energy', 1],
            // Excel's energy unit "e" is the erg (1e-7 J). E used to hold a
            // stray 1e-18 that corresponds to no energy unit Excel knows.
            'E': ['energy', 1e-7], 'ERG': ['energy', 1e-7], 'ERGS': ['energy', 1e-7],
            // Excel's "cal" is the IT calorie (4.1868 J). Its thermodynamic
            // calorie "c" (4.184 J) cannot be expressed here: unit matching
            // is case-insensitive and "C" is already Celsius.
            'CAL': ['energy', 4.1868], 'CALORIE': ['energy', 4.1868], 'CALORIES': ['energy', 4.1868],
            'KWH': ['energy', 3600000], 'BTU': ['energy', 1055.05585262],
            'EV': ['energy', 1.602176634e-19], 'ELECTRONVOLT': ['energy', 1.602176634e-19],
            // Power (base: watt)
            'W': ['power', 1], 'WATT': ['power', 1], 'WATTS': ['power', 1],
            'HP': ['power', 745.6998715822702], 'HORSEPOWER': ['power', 745.6998715822702],
            // Temperature (base: kelvin) - offset scales
            'C': ['temperature', null], 'CELSIUS': ['temperature', null], 'CEL': ['temperature', null],
            'F': ['temperature', null], 'FAHRENHEIT': ['temperature', null], 'FAH': ['temperature', null],
            'K': ['temperature', null], 'KELVIN': ['temperature', null], 'KEL': ['temperature', null],
            // Speed
            // "m/h" is metres per hour; "mph" (and the "mi/h" spelling) is miles
            // per hour. "m/h" used to carry the mph factor.
            'M/H': ['speed', 1 / 3600], 'M/HR': ['speed', 1 / 3600],
            'MPH': ['speed', 0.44704], 'MI/H': ['speed', 0.44704],
            'KM/H': ['speed', 0.2777777778], 'KMH': ['speed', 0.2777777778], 'KPH': ['speed', 0.2777777778],
            'KN': ['speed', 0.5144444444], 'KNOT': ['speed', 0.5144444444], 'KNOTS': ['speed', 0.5144444444],
            'M/S': ['speed', 1], 'MPS': ['speed', 1], 'M/SEC': ['speed', 1],
            'FT/S': ['speed', 0.3048], 'FPS': ['speed', 0.3048],
            // Bits/bytes
            'BIT': ['data', 1], 'BITS': ['data', 1],
            'BYTE': ['data', 8], 'BYTES': ['data', 8], 'B': ['data', 8],
            // "KB"/"MB"/... are the conventional decimal multiples (powers of
            // 10), while "KIB"/"MIB"/... are the binary ones (powers of 2).
            // KB used to hold the binary factor too, which left the decimal
            // kilobyte with no way to be named.
            'KB': ['data', 8000], 'KIB': ['data', 8192], 'KIBIBYTE': ['data', 8192],
            'MB': ['data', 8000000], 'MIB': ['data', 8388608], 'MIBIBYTE': ['data', 8388608],
            'GB': ['data', 8000000000], 'GIB': ['data', 8589934592], 'GIBIBYTE': ['data', 8589934592],
            'TB': ['data', 8000000000000], 'TIB': ['data', 8796093022208], 'TEBIBYTE': ['data', 8796093022208],
            // Units are matched after upper-casing (see CONVERT below), so
            // these keys must be upper-case too. The decimal bit units used
            // to be spelled 'Kbit'/'Mbit'/'Gbit'/'Tbit' and were therefore
            // unreachable: CONVERT(1, "kbit", "bit") was #N/A.
            'KBIT': ['data', 1000], 'KIBIT': ['data', 1024],
            'MBIT': ['data', 1000000], 'MIBIT': ['data', 1048576],
            'GBIT': ['data', 1000000000], 'GIBIT': ['data', 1073741824],
            'TBIT': ['data', 1000000000000], 'TIBIT': ['data', 1099511627776]
        };
        _convertUnitsTable = Object.freeze(units);
        convertUnitsTableStats.builds += 1;
    }
    return _convertUnitsTable;
}

/** Maintenance/test seam: drop the shared table and reset the build counter. */
export function clearConvertUnitsTable() {
    _convertUnitsTable = null;
    convertUnitsTableStats.builds = 0;
}

export const EngineeringFunctions = {
    // ---- Base conversions ----
    BIN2DEC: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        // scalarize, then String(): a range argument arrives as a matrix and
        // String() alone joins it with commas, so BIN2DEC(A1:A5) read
        // "1,2,3,x,#DIV/0!" -- past the 10-digit limit, hence #NUM! -- where
        // the server engine propagates the error cell (#DIV/0!) or rejects a
        // multi-cell range with #VALUE!. String() is kept for the blank ("null",
        // hence #NUM!) and the JavaScript number spelling the server's
        // ``_js_string`` mirrors. The base conversions below read it the same way.
        const text = String(scalarize(args[0])).trim();
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const isNegative = text.length === 10 && text[0] === '1';
        let value = parseBase(text, 2);
        if (isNegative) value = value - 1024;
        return value;
    },

    DEC2BIN: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const value = toNumber(args[0]);
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (value < -512 || value > 511) throw new Error(ErrorCodes.NUM);
        return toBase(value, 2, places, 10);
    },

    BIN2HEX: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const isNegative = text.length === 10 && text[0] === '1';
        let value = parseBase(text, 2);
        if (isNegative) value = value - 1024;
        if (value < 0) return toBase(value, 16, places, 10);
        return toBase(value, 16, places);
    },

    HEX2BIN: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const value = parseBase(text, 16);
        if (value > 511) throw new Error(ErrorCodes.NUM);
        return toBase(value, 2, places, 10);
    },

    BIN2OCT: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const isNegative = text.length === 10 && text[0] === '1';
        let value = parseBase(text, 2);
        if (isNegative) value = value - 1024;
        if (value < 0) return toBase(value, 8, places, 10);
        return toBase(value, 8, places);
    },

    OCT2BIN: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const value = parseBase(text, 8);
        if (value > 511) throw new Error(ErrorCodes.NUM);
        return toBase(value, 2, places, 10);
    },

    DEC2HEX: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const value = toNumber(args[0]);
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (value < -549755813888 || value > 549755813887) throw new Error(ErrorCodes.NUM);
        if (value < 0) return toBase(value, 16, places, 10);
        return toBase(value, 16, places);
    },

    HEX2DEC: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const isNegative = text.length === 10 && (text[0] === 'F' || text[0] === 'f');
        let value = parseBase(text, 16);
        if (isNegative) value = value - Math.pow(16, 10);
        return value;
    },

    DEC2OCT: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const value = toNumber(args[0]);
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (value < -536870912 || value > 536870911) throw new Error(ErrorCodes.NUM);
        if (value < 0) return toBase(value, 8, places, 10);
        return toBase(value, 8, places);
    },

    OCT2DEC: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const isNegative = text.length === 10 && text[0] === '7';
        let value = parseBase(text, 8);
        if (isNegative) value = value - Math.pow(8, 10);
        return value;
    },

    HEX2OCT: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const isNegative = text.length === 10 && (text[0] === 'F' || text[0] === 'f');
        let value = parseBase(text, 16);
        if (isNegative) value = value - Math.pow(16, 10);
        if (value > 536870911) throw new Error(ErrorCodes.NUM);
        if (value < 0) return toBase(value, 8, places, 10);
        return toBase(value, 8, places);
    },

    OCT2HEX: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const text = String(scalarize(args[0])).trim();
        const places = args.length === 2 ? toNumber(args[1]) : undefined;
        if (text.length > 10) throw new Error(ErrorCodes.NUM);
        const isNegative = text.length === 10 && text[0] === '7';
        let value = parseBase(text, 8);
        if (isNegative) value = value - Math.pow(8, 10);
        if (value > 549755813887) throw new Error(ErrorCodes.NUM);
        if (value < 0) return toBase(value, 16, places, 10);
        return toBase(value, 16, places);
    },

    // ---- Bitwise operations ----
    BITAND: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const a = toNumber(args[0]), b = toNumber(args[1]);
        if (a < 0 || b < 0 || a >= 2 ** 48 || b >= 2 ** 48) throw new Error(ErrorCodes.NUM);
        return a & b;
    },

    BITOR: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const a = toNumber(args[0]), b = toNumber(args[1]);
        if (a < 0 || b < 0 || a >= 2 ** 48 || b >= 2 ** 48) throw new Error(ErrorCodes.NUM);
        return a | b;
    },

    BITXOR: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const a = toNumber(args[0]), b = toNumber(args[1]);
        if (a < 0 || b < 0 || a >= 2 ** 48 || b >= 2 ** 48) throw new Error(ErrorCodes.NUM);
        return a ^ b;
    },

    BITLSHIFT: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const value = toNumber(args[0]);
        const shift = toNumber(args[1]);
        if (value < 0 || value >= 2 ** 48 || shift < -53 || shift > 53) throw new Error(ErrorCodes.NUM);
        if (shift >= 0) return value * 2 ** shift;
        return Math.floor(value / 2 ** -shift);
    },

    BITRSHIFT: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const value = toNumber(args[0]);
        const shift = toNumber(args[1]);
        if (value < 0 || value >= 2 ** 48 || shift < -53 || shift > 53) throw new Error(ErrorCodes.NUM);
        if (shift >= 0) return Math.floor(value / 2 ** shift);
        return value * 2 ** -shift;
    },

    // ---- Complex numbers ----
    COMPLEX: (args) => {
        if (args.length < 1 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        const re = toNumber(args[0]);
        const im = args.length >= 2 ? toNumber(args[1]) : 0;
        const suffix = args.length === 3 ? String(args[2]).toLowerCase() : 'i';
        if (suffix !== 'i' && suffix !== 'j') throw new Error(ErrorCodes.VALUE);
        return formatComplex({ re, im }, suffix);
    },

    IMABS: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return Math.sqrt(z.re * z.re + z.im * z.im);
    },

    IMREAL: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return parseComplex(args[0]).re;
    },

    IMAGINARY: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return parseComplex(args[0]).im;
    },

    IMCONJUGATE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex({ re: z.re, im: -z.im }, z.suffix);
    },

    IMARGUMENT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        // Excel returns #DIV/0! for 0+0i; atan2(0, 0) would quietly answer 0.
        if (z.re === 0 && z.im === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return Math.atan2(z.im, z.re);
    },

    IMSUM: (args) => {
        if (args.length < 1) throw new Error(ErrorCodes.VALUE);
        let re = 0, im = 0;
        // The suffix of the first argument names the result's imaginary unit.
        const suffix = parseComplex(args[0]).suffix;
        for (const arg of args) {
            const z = parseComplex(arg);
            re += z.re;
            im += z.im;
        }
        return formatComplex({ re, im }, suffix);
    },

    IMSUB: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const a = parseComplex(args[0]);
        const b = parseComplex(args[1]);
        return formatComplex({ re: a.re - b.re, im: a.im - b.im }, a.suffix);
    },

    IMPRODUCT: (args) => {
        if (args.length < 1) throw new Error(ErrorCodes.VALUE);
        let re = 1, im = 0;
        // The suffix of the first argument names the result's imaginary unit.
        const suffix = parseComplex(args[0]).suffix;
        for (const arg of args) {
            const z = parseComplex(arg);
            const newRe = re * z.re - im * z.im;
            const newIm = re * z.im + im * z.re;
            re = newRe;
            im = newIm;
        }
        return formatComplex({ re, im }, suffix);
    },

    IMDIV: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const a = parseComplex(args[0]);
        const b = parseComplex(args[1]);
        return formatComplex(complexDivide(a, b), a.suffix);
    },

    IMEXP: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        const mag = Math.exp(z.re);
        return formatComplex({ re: mag * Math.cos(z.im), im: mag * Math.sin(z.im) }, z.suffix);
    },

    IMLOG: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        const mag = Math.sqrt(z.re * z.re + z.im * z.im);
        if (mag === 0) throw new Error(ErrorCodes.NUM);
        return formatComplex({ re: Math.log(mag), im: Math.atan2(z.im, z.re) }, z.suffix);
    },

    IMSQRT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        const r = Math.sqrt(Math.hypot(z.re, z.im));
        const theta = Math.atan2(z.im, z.re) / 2;
        return formatComplex({ re: r * Math.cos(theta), im: r * Math.sin(theta) }, z.suffix);
    },

    IMMOD: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const a = parseComplex(args[0]);
        const b = parseComplex(args[1]);
        const quotient = complexDivide(a, b);
        const qRe = Math.trunc(quotient.re);
        const qIm = Math.trunc(quotient.im);
        const resRe = a.re - (qRe * b.re - qIm * b.im);
        const resIm = a.im - (qRe * b.im + qIm * b.re);
        return formatComplex({ re: resRe, im: resIm }, a.suffix);
    },

    IMCOS: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexCos(z), z.suffix);
    },

    IMSIN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexSin(z), z.suffix);
    },

    IMTAN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide(complexSin(z), complexCos(z)), z.suffix);
    },

    IMCSC: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide({ re: 1, im: 0 }, complexSin(z)), z.suffix);
    },

    IMSEC: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide({ re: 1, im: 0 }, complexCos(z)), z.suffix);
    },

    IMCOT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide(complexCos(z), complexSin(z)), z.suffix);
    },

    IMCOSH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexCosh(z), z.suffix);
    },

    IMSINH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexSinh(z), z.suffix);
    },

    IMTANH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide(complexSinh(z), complexCosh(z)), z.suffix);
    },

    IMCSCH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide({ re: 1, im: 0 }, complexSinh(z)), z.suffix);
    },

    IMSECH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide({ re: 1, im: 0 }, complexCosh(z)), z.suffix);
    },

    IMCOTH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const z = parseComplex(args[0]);
        return formatComplex(complexDivide(complexCosh(z), complexSinh(z)), z.suffix);
    },

    // ---- Bessel functions (series expansion) ----
    BESSELJ: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const n = Math.floor(toNumber(args[1]));
        if (n < 0) throw new Error(ErrorCodes.NUM);
        if (x === 0) return n === 0 ? 1 : 0;
        // J_n(x) = sum_{k=0}^inf (-1)^k / (k! (k+n)!) * (x/2)^(2k+n)
        let sum = 0;
        for (let k = 0; k < 40; k++) {
            const term = Math.pow(-1, k) / (StatisticalHelpers.fact(k) * StatisticalHelpers.fact(k + n)) * Math.pow(x / 2, 2 * k + n);
            // A term past the doubles means the argument is past the range
            // the 40-term series can hold; an overflowing double is not a
            // cell value, so the answer is #NUM! rather than a NaN.
            if (!Number.isFinite(term)) throw new Error(ErrorCodes.NUM);
            sum += term;
            if (Math.abs(term) < 1e-14) break;
        }
        if (!Number.isFinite(sum)) throw new Error(ErrorCodes.NUM);
        return sum;
    },

    BESSELY: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const n = Math.floor(toNumber(args[1]));
        if (x <= 0 || n < 0) throw new Error(ErrorCodes.NUM);
        // Y0 via the standard series (Abramowitz & Stegun 9.1.13):
        //   Y0(x) = (2/π)[(ln(x/2) + γ)J0(x) + Σ_{k>=1} (-1)^{k-1} H_k (x/2)^{2k}/(k!)²]
        // The series converges for every x > 0 (verified against scipy to
        // ~1e-14 for x = 1.5 and x = 10).
        const gamma = 0.5772156649015329;
        const j0 = EngineeringFunctions.BESSELJ([x, 0]);
        const j1 = EngineeringFunctions.BESSELJ([x, 1]);
        const y0Series = (xv) => {
            const j0v = EngineeringFunctions.BESSELJ([xv, 0]);
            let s = (2 / Math.PI) * (Math.log(xv / 2) + gamma) * j0v;
            if (!Number.isFinite(s)) throw new Error(ErrorCodes.NUM);
            for (let k = 1; k < 40; k++) {
                let hk = 0;
                for (let j = 1; j <= k; j++) hk += 1 / j;
                const term = Math.pow(-1, k - 1) * hk
                    / (StatisticalHelpers.fact(k) * StatisticalHelpers.fact(k))
                    * Math.pow(xv / 2, 2 * k);
                // As in BESSELJ above, a term past the doubles is #NUM!.
                if (!Number.isFinite(term)) throw new Error(ErrorCodes.NUM);
                s += (2 / Math.PI) * term;
                if (k > 2 && Math.abs(term) < 1e-16) break;
            }
            if (!Number.isFinite(s)) throw new Error(ErrorCodes.NUM);
            return s;
        };
        const y0 = y0Series(x);
        if (n === 0) return y0;
        // Y1 from the Wronskian identity J1(x)Y0(x) - J0(x)Y1(x) = 2/(πx), i.e.
        //   Y1 = (J1*Y0 - 2/(πx)) / J0
        // This is exact to the precision of the Y0 series and the Bessel J
        // values (matches scipy at x = 1.5 and x = 10), unlike a hand-rolled
        // Y1 series which diverged for every order.
        let y1;
        if (Math.abs(j0) > 1e-14) {
            y1 = (j1 * y0 - 2 / (Math.PI * x)) / j0;
        } else {
            // J0(x) ≈ 0 (a zero of J0): fall back to Y1 = -Y0' by central
            // differences of the series.
            const eps = 1e-6 * Math.max(1, x);
            y1 = -(y0Series(x + eps) - y0Series(x - eps)) / (2 * eps);
        }
        if (n === 1) {
            if (!Number.isFinite(y1)) throw new Error(ErrorCodes.NUM);
            return y1;
        }
        // Upward recursion: Y_{n+1} = (2n/x) Y_n - Y_{n-1}
        let yPrev = y0, yCurr = y1;
        if (!Number.isFinite(yCurr)) throw new Error(ErrorCodes.NUM);
        for (let i = 1; i < n; i++) {
            const yNext = (2 * i / x) * yCurr - yPrev;
            // The recurrence leaves the doubles long before it reaches a huge
            // order; stopping here keeps the loop from spinning to the end on
            // values no cell can hold.
            if (!Number.isFinite(yNext)) throw new Error(ErrorCodes.NUM);
            yPrev = yCurr;
            yCurr = yNext;
        }
        return yCurr;
    },

    // ---- Special functions ----
    ERF: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const lower = toNumber(args[0]);
        const upper = args.length === 2 ? toNumber(args[1]) : null;
        // Abramowitz & Stegun 7.1.26
        const erfSingle = (x) => {
            const sign = x < 0 ? -1 : 1;
            const ax = Math.abs(x);
            const t = 1 / (1 + 0.3275911 * ax);
            const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
            return sign * y;
        };
        if (upper === null) return erfSingle(lower);
        return erfSingle(upper) - erfSingle(lower);
    },

    ERFC: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return 1 - EngineeringFunctions.ERF([toNumber(args[0])]);
    },

    GESTEP: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const number = toNumber(args[0]);
        const step = args.length === 2 ? toNumber(args[1]) : 0;
        return number >= step ? 1 : 0;
    },

    DELTA: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const a = toNumber(args[0]);
        const b = args.length === 2 ? toNumber(args[1]) : 0;
        return a === b ? 1 : 0;
    },

    CONVERT: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const value = toNumber(args[0]);
        const from = String(args[1]).trim().toUpperCase();
        const to = String(args[2]).trim().toUpperCase();

        const units = getConvertUnitsTable();

        const fromUnit = units[from];
        const toUnit = units[to];
        if (!fromUnit || !toUnit) throw new Error(ErrorCodes.NA);

        // Temperature conversions are offset scales
        if (fromUnit[0] === 'temperature' && toUnit[0] === 'temperature') {
            let celsius;
            if (from === 'C' || from === 'CELSIUS' || from === 'CEL') celsius = value;
            else if (from === 'F' || from === 'FAHRENHEIT' || from === 'FAH') celsius = (value - 32) * 5 / 9;
            else celsius = value - 273.15;
            if (to === 'C' || to === 'CELSIUS' || to === 'CEL') return celsius;
            if (to === 'F' || to === 'FAHRENHEIT' || to === 'FAH') return celsius * 9 / 5 + 32;
            return celsius + 273.15;
        }

        if (fromUnit[0] !== toUnit[0]) throw new Error(ErrorCodes.NA);
        if (fromUnit[1] === null || toUnit[1] === null) throw new Error(ErrorCodes.NA);

        return value * fromUnit[1] / toUnit[1];
    }
};
