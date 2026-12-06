/**
 * Date Functions
 * 
 * DATE, YEAR, MONTH, DAY, DAYS, EOMONTH, EDATE, WEEKDAY, WEEKNUM
 * NETWORKDAYS, WORKDAY, TODAY, NOW, HOUR, MINUTE, SECOND
 */

import { toNumber, toText, ErrorCodes } from '../evaluator.js';

// Excel epoch (December 30, 1899)
const EXCEL_EPOCH = new Date(1899, 11, 30);
const MS_PER_DAY = 86400000;
const SECONDS_PER_DAY = 86400;

// Excel's upper bound for each TIME() component; anything above it is #NUM!.
const MAX_TIME_COMPONENT = 32767;

// The serial range a date can name. The engines cover 0001-01-01 through
// 9999-12-31 -- the span the server engine's Python date arithmetic reaches --
// and report #NUM! outside it, as Excel does, rather than letting an Invalid
// Date leak a NaN into the cell.
const MIN_DATE_SERIAL = -693593; // 0001-01-01
const MAX_DATE_SERIAL = 2958465; // 9999-12-31

// Mirrors of the server engine's walk bounds so a formula cannot iterate for
// hours on a read path: NETWORKDAYS refuses a span wider than this many days
// and WORKDAY refuses an offset larger than this many workdays.
const MAX_NETWORKDAYS_SPAN_DAYS = 200000;
const MAX_WORKDAY_OFFSET_DAYS = 100000;

// Build a local Date from calendar parts.
//
// `new Date(year, ...)` reads a year in 0..99 as 19xx, so a date in the years
// 0001..0099 -- reachable through a serial near the bottom of the range -- was
// built in the 1900s and answered a serial ~694000 too high. setFullYear takes
// the year literally, the same route dateFromParts() below takes.
function localDate(year, monthIndex, day) {
    const date = new Date(0);
    date.setFullYear(year, monthIndex, day);
    date.setHours(0, 0, 0, 0);
    return date;
}

// Convert Excel serial to Date
function serialToDate(serial) {
    return new Date(EXCEL_EPOCH.getTime() + serial * MS_PER_DAY);
}

// Round a serial to the 15 significant decimal digits Excel stores.
//
// Excel keeps only 15 significant digits, so a serial carrying more is stored
// rounded: 45291.99999999999 is stored as 45292 and names 2024-01-01, and
// 0.9999999999999999 is stored as 1 (midnight). Every date *and* time part is
// read from that rounded serial.
function roundSerial(serial) {
    return Number(serial.toPrecision(15));
}

// Convert the *date part* of an Excel serial to a Date.
//
// The fraction of a serial is the time of day, which never moves the date, so
// the date readers take the serial's integer part. Truncating toward zero
// (rather than flooring) is what the server engine's `int()` does, so
// DAY(-2.5) reads 28 on both sides: the raw fraction landed half a day into
// 1899-12-27 here and answered 27. The serial is rounded to Excel's 15 digits
// first, so a value a hair below a day boundary reads the boundary's date.
function serialToDateParts(serial) {
    return serialToDate(Math.trunc(roundSerial(serial)));
}

// Read a serial and reject one that names no representable date.
//
// The serial's integer part (truncated toward zero, after rounding to Excel's
// 15 significant digits) is the date and its fraction is a time of day, so the
// range is checked on the rounded part, not the raw serial: 2958465.5 still
// names 9999-12-31 and is valid, while 2958465.999999999 stores as 2958466
// and is #NUM!. Checking the raw serial accepted that day here while the
// server engine rejected it.
function checkedSerial(value) {
    const serial = toNumber(value);
    if (!Number.isFinite(serial)) throw new Error(ErrorCodes.NUM);
    const day = Math.trunc(roundSerial(serial));
    if (day < MIN_DATE_SERIAL || day > MAX_DATE_SERIAL) {
        throw new Error(ErrorCodes.NUM);
    }
    return serial;
}

// The whole seconds past midnight a serial names, read the way Excel does.
//
// Excel keeps only 15 significant decimal digits, so a serial carrying more is
// rounded there before the time is read: 0.9999999999999999 is stored as 1 and
// reads midnight, not 23:59:59. The value is then truncated to the whole
// milliseconds a Date carries, so 9.33333333333333 -- a serial a computed VAR
// can land on -- is 07:59:59, not 08:00:00. Reading through a Date built on the
// Excel epoch instead let the epoch's ~2e12 ms width round the leftover
// fraction *up*, so a serial a hair below a second answered the next second;
// the server engine (and Excel) answer the lower one.
function timeOfDaySeconds(serial) {
    const totalMs = Math.trunc(roundSerial(serial) * MS_PER_DAY);
    const dayMs = ((totalMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY;
    return Math.floor(dayMs / 1000);
}

// Reject a computed serial that fell outside the representable range (an
// EOMONTH/EDATE whose month offset pushed the year past 9999).
function checkedResultSerial(date) {
    const serial = dateToSerial(date);
    if (!Number.isFinite(serial) || serial < MIN_DATE_SERIAL || serial > MAX_DATE_SERIAL) {
        throw new Error(ErrorCodes.NUM);
    }
    return serial;
}

// Convert Date to Excel serial
function dateToSerial(date) {
    return Math.floor((date.getTime() - EXCEL_EPOCH.getTime()) / MS_PER_DAY);
}

// Convert a Date including its time of day to an Excel serial. The fractional
// part is the time of day, which NOW() must preserve: truncating it to a whole
// day turned NOW() into TODAY().
function dateTimeToSerial(date) {
    return (date.getTime() - EXCEL_EPOCH.getTime()) / MS_PER_DAY;
}

// Get days in month
function getDaysInMonth(year, month) {
    return localDate(year, month + 1, 0).getDate();
}

// Collect the day-serials of an optional `holidays` argument into a Set.
//
// The argument arrives exactly like any other range in this engine: a single
// value, or an array whose entries may themselves be arrays (a rectangle of
// cells). Excel ignores blanks and non-date entries inside a holiday range
// rather than failing the whole formula, so a stray label cell must not turn a
// valid NETWORKDAYS into #VALUE!; toNumber() throws on such a value, hence the
// guard. Each holiday names the day its rounded serial's integer part
// (truncated toward zero, matching the server engine's `int()`), so a serial
// a hair below a boundary counts as the boundary's day and DAY(-2.5)'s -2 is
// not floored to -3.
function holidaySerials(arg) {
    const serials = new Set();
    if (arg === null || arg === undefined) return serials;

    const add = (value) => {
        if (value === null || value === undefined || value === '') return;
        let numeric;
        try {
            numeric = toNumber(value);
        } catch {
            return;
        }
        if (Number.isFinite(numeric)) serials.add(Math.trunc(roundSerial(numeric)));
    };

    for (const row of Array.isArray(arg) ? arg : [arg]) {
        if (Array.isArray(row)) row.forEach(add);
        else add(row);
    }
    return serials;
}

// First day of the week (0 = Sunday) for Excel's WEEKNUM return types. Type 21
// is ISO-8601 and gets its own algorithm, so it is absent here on purpose.
const WEEK_START_DAYS = {
    1: 0, // week begins Sunday (the default)
    2: 1, // week begins Monday
    11: 1,
    12: 2,
    13: 3,
    14: 4,
    15: 5,
    16: 6,
    17: 0
};

// ISO-8601 week number: week 1 is the one containing the year's first
// Thursday, and weeks run Monday through Sunday.
function isoWeekNumber(date) {
    const d = localDate(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
    const week1 = localDate(d.getFullYear(), 0, 4);
    return 1 + Math.round(((d.getTime() - week1.getTime()) / MS_PER_DAY - 3 + (week1.getDay() + 6) % 7) / 7);
}

// The date shapes the engine reads from text, mirroring the server engine's
// _DATEVALUE_FORMATS: unambiguous shapes only -- ISO first, then the common US
// and day-month-name spellings -- rather than pretending to be a full locale
// calendar. The order is the server's too, so an ambiguous 01/02/2024 is
// January 2 on both sides. A shape only matches when its parts name a real
// calendar date, so "2023-02-29" is rejected instead of rolling into March 1
// the way `new Date('2023-02-29')` does -- and a bare number names no date at
// all, where JS's lenient parsing would read "2" as February 2001.
const MONTH_NAMES = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
];

function monthNumber(name) {
    const lower = name.toLowerCase();
    for (let index = 0; index < MONTH_NAMES.length; index++) {
        if (MONTH_NAMES[index] === lower || MONTH_NAMES[index].slice(0, 3) === lower) {
            return index + 1;
        }
    }
    return null;
}

function dateFromParts(year, month, day) {
    if (year === null || month === null || day === null) return null;
    if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    // `new Date(year, ...)` reads a year in 0..99 as 19xx, so year 0001 came
    // back as 1901 and failed the round-trip check below -- DATEVALUE rejected
    // every date from 0001 to 0099 that the server engine reads. setFullYear
    // takes the year literally, so the round trip (and the serial) names the
    // year the text does.
    const date = new Date(0);
    date.setFullYear(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
    // Only a real date round-trips; a day the month does not have rolls over.
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        return null;
    }
    return date;
}

// Python's strptime pivots a two-digit year at 69: 69-99 are the 1900s.
function expandTwoDigitYear(year) {
    return year <= 68 ? 2000 + year : 1900 + year;
}

/**
 * Constant date-text shape table for DATEVALUE().
 *
 * DATEVALUE is evaluated once per cell on every recalc, and the previous
 * implementation built this nine-entry table -- nine RegExp objects plus nine
 * closures -- inline on every call. The shapes never change, so build them
 * once at module load and reuse the compiled expressions for the module's
 * lifetime. DATE_TEXT_SHAPE_BUILDS exposes the construction count so a scalar
 * test can assert the table is not rebuilt in the per-cell hot path.
 */
export const DATE_TEXT_SHAPE_BUILDS = { count: 0 };

function createDateTextShapes() {
    DATE_TEXT_SHAPE_BUILDS.count += 1;
    return [
        // %Y-%m-%dT%H:%M:%S, %Y-%m-%d, %Y/%m/%d, %m/%d/%Y, %m-%d-%Y,
        // %d-%b-%Y, %b %d, %Y (the -B- and full-name forms share a shape),
        // %m/%d/%y and %d-%b-%y.
        [/^(\d{4})-(\d{1,2})-(\d{1,2})T\d{1,2}:\d{1,2}:\d{1,2}$/, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
        [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
        [/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
        [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (m) => [Number(m[3]), Number(m[1]), Number(m[2])]],
        [/^(\d{1,2})-(\d{1,2})-(\d{4})$/, (m) => [Number(m[3]), Number(m[1]), Number(m[2])]],
        [/^(\d{1,2})-([A-Za-z]+)-(\d{4})$/, (m) => [Number(m[3]), monthNumber(m[2]), Number(m[1])]],
        [/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/, (m) => [Number(m[3]), monthNumber(m[1]), Number(m[2])]],
        [/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/, (m) => [expandTwoDigitYear(Number(m[3])), Number(m[1]), Number(m[2])]],
        [/^(\d{1,2})-([A-Za-z]+)-(\d{2})$/, (m) => [expandTwoDigitYear(Number(m[3])), monthNumber(m[2]), Number(m[1])]]
    ];
}

export const DATE_TEXT_SHAPES = Object.freeze(createDateTextShapes());

/**
 * Read Excel date text the way the server engine does.
 *
 * @param {unknown} text - The value to read as date text.
 * @returns {number|null} The Excel serial the text names, or null when it
 *   names no date.
 */
export function dateTextSerial(text) {
    const value = String(text).trim();
    if (value === '') return null;
    for (const [shape, parts] of DATE_TEXT_SHAPES) {
        const match = value.match(shape);
        if (match === null) continue;
        const date = dateFromParts(...parts(match));
        return date === null ? null : dateToSerial(date);
    }
    return null;
}

export const DateFunctions = {
    /**
     * DATE(year, month, day)
     */
    DATE: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        
        let year = Math.trunc(toNumber(args[0]));
        let month = Math.trunc(toNumber(args[1]));
        const day = Math.trunc(toNumber(args[2]));
        
        // Excel rejects a year outside 0..9999, and adds 1900 to a year in
        // 0..1899 (DATE(108,1,2) is 2008-01-02). JavaScript's Date only gives
        // years 0..99 that meaning, so applying the rule here makes the whole
        // 0..1899 band agree with Excel and the server engine.
        if (year < 0 || year > 9999) throw new Error(ErrorCodes.NUM);
        if (year < 1900) year += 1900;
        
        // Normalize month overflow (Excel behavior)
        if (month > 12) {
            year += Math.floor((month - 1) / 12);
            month = ((month - 1) % 12) + 1;
        }
        
        // Create date and get serial
        const date = new Date(year, month - 1, day);
        return checkedResultSerial(date);
    },
    
    /**
     * YEAR(serial_number)
     */
    YEAR: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDateParts(checkedSerial(args[0]));
        return date.getFullYear();
    },
    
    /**
     * MONTH(serial_number)
     */
    MONTH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDateParts(checkedSerial(args[0]));
        return date.getMonth() + 1;
    },
    
    /**
     * DAY(serial_number)
     */
    DAY: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDateParts(checkedSerial(args[0]));
        return date.getDate();
    },
    
    /**
     * DAYS(end_date, start_date)
     */
    DAYS: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        // DAYS is a whole-day difference: the fraction of a serial is a time
        // of day, so each date is read through its integer part (rounded to
        // Excel's 15 digits first). Subtracting the raw serials made
        // DAYS(10.9, 0.1) 10.8 here where the server engine (and Excel)
        // answer 10.
        const end = Math.trunc(roundSerial(toNumber(args[0])));
        const start = Math.trunc(roundSerial(toNumber(args[1])));
        return end - start;
    },
    
    /**
     * EOMONTH(start_date, months)
     */
    EOMONTH: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDateParts(checkedSerial(args[0]));
        const months = Math.trunc(toNumber(args[1]));
        
        // Normalise to a non-negative month index. JavaScript's % keeps the
        // sign of the dividend, so a negative `months` would otherwise leave
        // `month` negative and make Date() roll the year back a second time.
        const totalMonths = startDate.getMonth() + months;
        const year = startDate.getFullYear() + Math.floor(totalMonths / 12);
        const month = ((totalMonths % 12) + 12) % 12;
        
        // Get last day of month
        const lastDay = getDaysInMonth(year, month);
        const endDate = localDate(year, month, lastDay);
        
        return checkedResultSerial(endDate);
    },
    
    /**
     * EDATE(start_date, months)
     */
    EDATE: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDateParts(checkedSerial(args[0]));
        const months = Math.trunc(toNumber(args[1]));
        
        // Normalise to a non-negative month index. JavaScript's % keeps the
        // sign of the dividend, so a negative `months` would otherwise leave
        // `month` negative and make Date() roll the year back a second time.
        const totalMonths = startDate.getMonth() + months;
        const year = startDate.getFullYear() + Math.floor(totalMonths / 12);
        const month = ((totalMonths % 12) + 12) % 12;
        
        const day = Math.min(startDate.getDate(), getDaysInMonth(year, month));
        const endDate = localDate(year, month, day);
        
        return checkedResultSerial(endDate);
    },
    
    /**
     * WEEKDAY(serial_number, [return_type])
     *
     * Excel's return types 1, 2 and 11-17 all number the weeks 1..7, differing
     * only in which day is 1 (11 = Monday, 12 = Tuesday, ... 17 = Sunday); type
     * 3 is the odd one out, numbering 0..6 from Monday. The old switch only
     * knew 1/2/3 and fell through to the raw 0..6 ``getDay()``, so every
     * 12..16 answered a day that did not match Excel, and an unknown type was
     * silently accepted instead of #NUM!. WEEK_START_DAYS already carries the
     * first day of each type (WEEKNUM uses the same table).
     */
    WEEKDAY: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        
        const date = serialToDateParts(checkedSerial(args[0]));
        const returnType = Math.trunc(args.length === 2 ? toNumber(args[1]) : 1);
        
        const weekday = date.getDay(); // 0 = Sunday, 6 = Saturday
        
        if (returnType === 3) return weekday === 0 ? 6 : weekday - 1;
        
        const startDay = WEEK_START_DAYS[returnType];
        if (startDay === undefined) throw new Error(ErrorCodes.NUM);
        return ((weekday - startDay + 7) % 7) + 1;
    },
    
    /**
     * WEEKNUM(serial_number, [return_type])
     *
     * Every return type except 21 numbers from the week containing January 1
     * of the date's own year, so only the first day of the week changes
     * between them. Ignoring `return_type` made the Sunday-first default
     * behave like ISO-8601, so WEEKNUM(DATE(2024, 1, 7)) reported 1 where
     * Excel reports 2.
     */
    WEEKNUM: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        
        const date = serialToDateParts(checkedSerial(args[0]));
        const returnType = Math.trunc(args.length === 2 ? toNumber(args[1]) : 1);
        
        if (returnType === 21) return isoWeekNumber(date);
        
        const startDay = WEEK_START_DAYS[returnType];
        if (startDay === undefined) throw new Error(ErrorCodes.NUM);
        
        const day = localDate(date.getFullYear(), date.getMonth(), date.getDate());
        const weekStart = new Date(day);
        weekStart.setDate(day.getDate() - ((day.getDay() - startDay + 7) % 7));
        
        const jan1 = localDate(day.getFullYear(), 0, 1);
        const firstWeekStart = new Date(jan1);
        firstWeekStart.setDate(jan1.getDate() - ((jan1.getDay() - startDay + 7) % 7));
        
        return 1 + Math.round((weekStart.getTime() - firstWeekStart.getTime()) / (7 * MS_PER_DAY));
    },
    
    /**
     * NETWORKDAYS(start_date, end_date, [holidays])
     */
    NETWORKDAYS: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDateParts(checkedSerial(args[0]));
        const endDate = serialToDateParts(checkedSerial(args[1]));
        // Bound the day-by-day walk, mirroring the server engine (and Excel's
        // #NUM! for an unrepresentable span) so one formula cannot stall a
        // viewport read.
        if (Math.abs(endDate - startDate) / MS_PER_DAY > MAX_NETWORKDAYS_SPAN_DAYS) {
            throw new Error(ErrorCodes.NUM);
        }
        const holidays = holidaySerials(args[2]);
        // A reversed span counts negative, as Excel does: walk the ordered
        // span forward, then negate. A holiday counts the same day either way,
        // so only the sign changes.
        let sign = 1;
        let from = startDate;
        let to = endDate;
        if (from > to) {
            [from, to] = [to, from];
            sign = -1;
        }
        
        let count = 0;
        const current = new Date(from);
        
        while (current <= to) {
            const day = current.getDay();
            // Not Sunday or Saturday, and not a listed holiday. A holiday that
            // lands on a weekend is already excluded, so it cannot subtract
            // twice.
            if (day !== 0 && day !== 6 && !holidays.has(dateToSerial(current))) {
                count++;
            }
            current.setDate(current.getDate() + 1);
        }
        
        return sign * count;
    },
    
    /**
     * WORKDAY(start_date, days, [holidays])
     *
     * `days` may be negative, in which case the count walks backwards (Excel
     * behavior). Returning the start date for a negative `days` would silently
     * disagree with every other spreadsheet.
     */
    WORKDAY: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDateParts(checkedSerial(args[0]));
        const days = Math.trunc(toNumber(args[1]));
        // Bound the walk, mirroring the server engine: WORKDAY(1, 10^9) would
        // otherwise loop for hours on a read path.
        if (Math.abs(days) > MAX_WORKDAY_OFFSET_DAYS) throw new Error(ErrorCodes.NUM);
        const holidays = holidaySerials(args[2]);
        
        const current = new Date(startDate);
        const step = days < 0 ? -1 : 1;
        let remaining = Math.abs(days);
        
        while (remaining > 0) {
            current.setDate(current.getDate() + step);
            const day = current.getDay();
            // Not Sunday or Saturday, and not a listed holiday.
            if (day !== 0 && day !== 6 && !holidays.has(dateToSerial(current))) {
                remaining--;
            }
        }
        
        // The walk can pass the end of the covered span; the result then
        // names no date and is #NUM!, the way EOMONTH/EDATE report their own
        // out-of-range results.
        return checkedResultSerial(current);
    },
    
    /**
     * TODAY()
     */
    TODAY: () => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return dateToSerial(today);
    },
    
    /**
     * NOW()
     *
     * Unlike TODAY(), the clock is part of the result: the serial keeps its
     * fractional time-of-day, so HOUR/MINUTE/SECOND of NOW() report the
     * actual time instead of midnight.
     */
    NOW: () => {
        return dateTimeToSerial(new Date());
    },
    
    /**
     * HOUR(serial_number)
     */
    HOUR: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // The readers name a time of day on a date, so an out-of-range serial
        // is #NUM! like every other date reader. Reading it unchecked let an
        // Invalid Date leak a NaN into the cell for a huge serial.
        return Math.floor(timeOfDaySeconds(checkedSerial(args[0])) / 3600);
    },
    
    /**
     * MINUTE(serial_number)
     */
    MINUTE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.floor((timeOfDaySeconds(checkedSerial(args[0])) % 3600) / 60);
    },
    
    /**
     * SECOND(serial_number)
     */
    SECOND: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return timeOfDaySeconds(checkedSerial(args[0])) % 60;
    },
    
    /**
     * TIME(hour, minute, second)
     *
     * Excel folds the result into a single day, so TIME(27, 0, 0) is 03:00
     * (0.125) rather than 27 hours, and each component must fall inside
     * Excel's documented 0..32767 range or the result is #NUM!.
     */
    TIME: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        
        const hour = toNumber(args[0]);
        const minute = toNumber(args[1]);
        const second = toNumber(args[2]);
        
        for (const part of [hour, minute, second]) {
            if (part < 0 || part > MAX_TIME_COMPONENT) throw new Error(ErrorCodes.NUM);
        }
        
        // Return as a fraction of the day, wrapped past midnight.
        const seconds = (hour * 3600 + minute * 60 + second) % SECONDS_PER_DAY;
        return seconds / SECONDS_PER_DAY;
    },
    
    /**
     * DATEVALUE(date_text)
     */
    DATEVALUE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        
        // The argument is date *text*, read through the shared shape list.
        const serial = dateTextSerial(toText(args[0]));
        if (serial === null) throw new Error(ErrorCodes.VALUE);
        
        return serial;
    }
};
