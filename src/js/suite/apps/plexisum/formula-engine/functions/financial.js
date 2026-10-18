/**
 * Financial Functions
 * 
 * PMT, IPMT, PPMT, FV, PV, NPV, IRR, RATE, NPER
 * Loan and investment calculations with precise formulas.
 */

import { toNumber, ErrorCodes, MAX_LOOP_ITERATIONS } from '../evaluator.js';
import { dateTextSerial } from './date.js';

const FinancialFunctions = {
    /**
     * PMT(rate, nper, pv, [fv], [type])
     * Payment for an annuity
     */
    PMT: (args) => {
        if (args.length < 3 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        const nper = toNumber(args[1]);
        const pv = toNumber(args[2]);
        const fv = args.length >= 4 ? toNumber(args[3]) : 0;
        const type = args.length === 5 ? toNumber(args[4]) : 0;
        
        if (nper <= 0) throw new Error(ErrorCodes.NUM);
        
        if (rate === 0) {
            return -(fv + pv) / nper;
        }
        
        const ratePlus1 = 1 + rate;
        const temp = Math.pow(ratePlus1, nper);
        return -(pv * temp + fv) / ((temp - 1) * (1 + rate * type) / rate);
    },
    
    /**
     * FV(rate, nper, pmt, [pv], [type])
     * Future value of an investment
     */
    FV: (args) => {
        if (args.length < 3 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        const nper = toNumber(args[1]);
        const pmt = toNumber(args[2]);
        const pv = args.length >= 4 ? toNumber(args[3]) : 0;
        const type = args.length === 5 ? toNumber(args[4]) : 0;
        
        if (rate === 0) {
            return -(pv + pmt * nper);
        }
        
        const ratePlus1 = 1 + rate;
        const temp = Math.pow(ratePlus1, nper);
        return -(pv * temp + pmt * (1 + rate * type) * (temp - 1) / rate);
    },
    
    /**
     * PV(rate, nper, pmt, [fv], [type])
     * Present value of an investment
     */
    PV: (args) => {
        if (args.length < 3 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        const nper = toNumber(args[1]);
        const pmt = toNumber(args[2]);
        const fv = args.length >= 4 ? toNumber(args[3]) : 0;
        const type = args.length === 5 ? toNumber(args[4]) : 0;
        
        if (rate === 0) {
            return -(pmt * nper + fv);
        }
        
        const ratePlus1 = 1 + rate;
        const temp = Math.pow(ratePlus1, nper);
        return -(pmt * (1 + rate * type) * (temp - 1) / rate + fv) / temp;
    },
    
    /**
     * NPV(rate, value1, [value2], ...)
     * Net present value of a series of cash flows
     */
    NPV: (args) => {
        if (args.length < 2) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        // A range argument contributes only its numbers: Excel ignores text,
        // logicals and blanks stored inside a reference. Coercing every
        // argument with toNumber() refused a whole range -- NPV(0.1, A1:A6)
        // was #VALUE! -- even though Excel reads it as the series.
        const cashflows = [];
        for (const arg of args.slice(1)) {
            if (Array.isArray(arg)) {
                for (const item of arg.flat()) {
                    if (typeof item === 'number' && Number.isFinite(item)) {
                        cashflows.push(item);
                    }
                }
            } else {
                cashflows.push(toNumber(arg));
            }
        }
        
        let npv = 0;
        for (let i = 0; i < cashflows.length; i++) {
            const discount = Math.pow(1 + rate, i + 1);
            // A rate of -1 zeroes every discount factor. That is a division by
            // zero rather than an overflow, so it is #DIV/0! -- the answer this
            // module already gives MIRR's zero denominator -- and not the #NUM!
            // an infinite result earns below.
            if (discount === 0) throw new Error(ErrorCodes.DIV_ZERO);
            npv += cashflows[i] / discount;
        }
        
        return npv;
    },
    
    /**
     * NPER(rate, pmt, pv, [fv], [type])
     * Number of periods for an investment
     */
    NPER: (args) => {
        if (args.length < 3 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        const pmt = toNumber(args[1]);
        const pv = toNumber(args[2]);
        const fv = args.length >= 4 ? toNumber(args[3]) : 0;
        const type = args.length === 5 ? toNumber(args[4]) : 0;
        
        if (rate === 0) {
            if (pmt === 0) throw new Error(ErrorCodes.DIV_ZERO);
            return -(pv + fv) / pmt;
        }
        
        const ratePlus1 = 1 + rate;
        const num = pmt * (1 + rate * type) - fv * rate;
        const den = pv * rate + pmt * (1 + rate * type);
        
        if (den === 0) throw new Error(ErrorCodes.DIV_ZERO);
        
        // A rate of -1 (or below) leaves LOG(1+rate) undefined, and a ratio at
        // or below zero has no logarithm: Excel answers #NUM!. JS would not --
        // Math.log(0) is -Infinity, so the ratio came back as a finite 0.
        if (ratePlus1 <= 0 || num / den <= 0) throw new Error(ErrorCodes.NUM);
        
        return Math.log(num / den) / Math.log(ratePlus1);
    },
    
    /**
     * RATE(nper, pmt, pv, [fv], [type], [guess])
     * Interest rate per period (uses Newton's method)
     */
    RATE: (args) => {
        if (args.length < 3 || args.length > 6) throw new Error(ErrorCodes.VALUE);
        
        const nper = toNumber(args[0]);
        const pmt = toNumber(args[1]);
        const pv = toNumber(args[2]);
        const fv = args.length >= 4 ? toNumber(args[3]) : 0;
        const type = args.length >= 5 ? toNumber(args[4]) : 0;
        const guess = args.length === 6 ? toNumber(args[5]) : 0.1;
        
        // F(rate) = pv*(1+r)^n + pmt*(1+r*type)*((1+r)^n - 1)/r + fv
        const f = (rate) => {
            const r1 = 1 + rate;
            const rn = Math.pow(r1, nper);
            if (Math.abs(rate) < 1e-10) {
                return pv + pmt * nper + fv;
            }
            const a = (rn - 1) / rate;
            return pv * rn + pmt * (1 + rate * type) * a + fv;
        };
        const df = (rate) => {
            const r1 = 1 + rate;
            const rn = Math.pow(r1, nper);
            const a = (rn - 1) / rate;
            const b = (nper * rn / rate - a) / rate;
            return pv * nper * rn / r1 + pmt * (type * a + (1 + rate * type) * b);
        };
        
        // Newton-Raphson from the guess, clamped to the valid rate range.
        // A bad guess can diverge (Excel's RATE returns #NUM! then); we fall
        // back to bisection over a bracketed sign change so the ordinary
        // annuity case (RATE(12, -88.85, 1000) -> 1%) always converges.
        let rate = guess;
        const tolerance = 1e-8;
        const maxIterations = 100;
        
        for (let i = 0; i < maxIterations; i++) {
            if (!(rate > -1) || rate > 1e6) break;
            const fv = f(rate);
            if (Math.abs(fv) < tolerance) return rate;
            const dv = df(rate);
            if (Math.abs(dv) < 1e-12) break;
            const newRate = rate - fv / dv;
            if (Math.abs(newRate - rate) < tolerance) return newRate;
            rate = newRate;
        }
        
        // Bisection fallback: bracket a root and refine it.
        let lo = -0.999999;
        let hi = Math.max(1, Math.abs(guess) * 2);
        let fLo = f(lo);
        for (let i = 0; i < 80 && fLo * f(hi) > 0; i++) hi *= 2;
        if (fLo * f(hi) <= 0) {
            for (let i = 0; i < 200; i++) {
                const mid = (lo + hi) / 2;
                const fMid = f(mid);
                if (Math.abs(fMid) < tolerance) return mid;
                if (fLo * fMid <= 0) {
                    hi = mid;
                } else {
                    lo = mid;
                    fLo = fMid;
                }
            }
            return (lo + hi) / 2;
        }
        
        throw new Error(ErrorCodes.NUM);
    },
    
    /**
     * IPMT(rate, per, nper, pv, [fv], [type])
     * Interest payment for a period
     */
    IPMT: (args) => {
        if (args.length < 4 || args.length > 6) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        const per = toNumber(args[1]);
        const nper = toNumber(args[2]);
        const pv = toNumber(args[3]);
        const fv = args.length >= 5 ? toNumber(args[4]) : 0;
        const type = args.length === 6 ? toNumber(args[5]) : 0;
        
        if (per < 1 || per > nper) throw new Error(ErrorCodes.NUM);
        
        const payment = FinancialFunctions.PMT([rate, nper, pv, fv, type]);
        
        if (rate === 0) return 0;
        
        const balance = pv * Math.pow(1 + rate, per - 1) + 
            payment * (1 + rate * type) * (Math.pow(1 + rate, per - 1) - 1) / rate;
        
        return balance * rate;
    },
    
    /**
     * PPMT(rate, per, nper, pv, [fv], [type])
     * Principal payment for a period
     */
    PPMT: (args) => {
        if (args.length < 4 || args.length > 6) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        const per = toNumber(args[1]);
        const nper = toNumber(args[2]);
        const pv = toNumber(args[3]);
        const fv = args.length >= 5 ? toNumber(args[4]) : 0;
        const type = args.length === 6 ? toNumber(args[5]) : 0;
        
        const payment = FinancialFunctions.PMT([rate, nper, pv, fv, type]);
        const interest = FinancialFunctions.IPMT([rate, per, nper, pv, fv, type]);
        
        return payment - interest;
    },
    
    /**
     * FV = Future value (already defined above as FV)
     */
    
    /**
     * IRR(values, [guess])
     * Internal rate of return
     */
    IRR: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        
        // Ranges evaluate as row-major 2D arrays ([[v1],[v2],...]); flatten
        // to a plain cash-flow list before coercing.
        const values = Array.isArray(args[0]) ? args[0].flat() : [args[0]];
        const guess = args.length === 2 ? toNumber(args[1]) : 0.1;
        
        const cashflows = values.map(v => toNumber(v));
        
        if (cashflows.some(v => v > 0) && cashflows.some(v => v < 0)) {
            // Newton-Raphson for IRR
            let rate = guess;
            const tolerance = 1e-7;
            const maxIterations = 100;
            
            for (let i = 0; i < maxIterations; i++) {
                let npv = 0;
                let dnpv = 0;
                
                for (let t = 0; t < cashflows.length; t++) {
                    const factor = Math.pow(1 + rate, t);
                    npv += cashflows[t] / factor;
                    dnpv -= t * cashflows[t] / Math.pow(1 + rate, t + 1);
                }
                
                if (Math.abs(dnpv) < 1e-12) break;
                
                const newRate = rate - npv / dnpv;
                if (Math.abs(newRate - rate) < tolerance) {
                    return newRate;
                }
                rate = newRate;
            }
        }
        
        throw new Error(ErrorCodes.NUM);
    },
    
    /**
     * MIRR(values, finance_rate, reinvest_rate)
     * Modified internal rate of return
     */
    MIRR: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        
        const values = Array.isArray(args[0]) ? args[0].flat() : [args[0]];
        const financeRate = toNumber(args[1]);
        const reinvestRate = toNumber(args[2]);
        
        const cashflows = values.map(v => toNumber(v));
        
        const n = cashflows.length - 1;
        // Excel needs a sign change for a rate to exist at all: at least one
        // negative cash flow (something to discount back) and at least one
        // positive one (something to compound forward). A lone value has
        // neither, and MIRR is #DIV/0! for that as well as for an all-one-sign
        // series -- it used to fall through to the -1 a bare 0/0 makes.
        const hasNegative = cashflows.some(value => value < 0);
        const hasPositive = cashflows.some(value => value > 0);
        if (n <= 0 || !(hasNegative && hasPositive)) throw new Error(ErrorCodes.DIV_ZERO);
        
        // PV of negative cash flows
        let pvNegative = 0;
        // FV of positive cash flows
        let fvPositive = 0;
        
        for (let t = 0; t <= n; t++) {
            if (cashflows[t] < 0) {
                const discount = Math.pow(1 + financeRate, t);
                // A finance rate of -1 zeroes the discount factor of every
                // period after the first: #DIV/0!, not an Infinity in the cell.
                if (discount === 0) throw new Error(ErrorCodes.DIV_ZERO);
                pvNegative += cashflows[t] / discount;
            } else {
                fvPositive += cashflows[t] * Math.pow(1 + reinvestRate, n - t);
            }
        }
        
        if (pvNegative === 0) throw new Error(ErrorCodes.DIV_ZERO);
        
        return Math.pow(-fvPositive / pvNegative, 1 / n) - 1;
    },
    
    /**
     * XNPV(rate, values, dates)
     * Net present value for non-periodic cash flows
     */
    XNPV: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        
        const rate = toNumber(args[0]);
        const values = Array.isArray(args[1]) ? args[1].flat() : [args[1]];
        const dates = Array.isArray(args[2]) ? args[2].flat() : [args[2]];
        
        if (values.length !== dates.length) throw new Error(ErrorCodes.VALUE);
        
        // Dates are serials or date text, read with the same shape list
        // DATEVALUE uses and the server engine reads them by, so text that only
        // JS's lenient Date parsing would accept is #VALUE! here too.
        const serialDates = dates.map(d => {
            if (typeof d === 'number') return d;
            const serial = dateTextSerial(d);
            if (serial === null) throw new Error(ErrorCodes.VALUE);
            return serial;
        });
        
        const startDate = serialDates[0];
        let npv = 0;
        
        for (let i = 0; i < values.length; i++) {
            const days = serialDates[i] - startDate;
            const discount = Math.pow(1 + rate, days / 365);
            // As in NPV, a rate of -1 zeroes every period after the first.
            if (discount === 0) throw new Error(ErrorCodes.DIV_ZERO);
            npv += toNumber(values[i]) / discount;
        }
        
        return npv;
    },
    
    /**
     * SLN(cost, salvage, life)
     * Straight-line depreciation
     */
    SLN: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        
        const cost = toNumber(args[0]);
        const salvage = toNumber(args[1]);
        const life = toNumber(args[2]);
        
        if (life <= 0) throw new Error(ErrorCodes.NUM);
        
        return (cost - salvage) / life;
    },
    
    /**
     * SYD(cost, salvage, life, per)
     * Sum-of-years digits depreciation
     */
    SYD: (args) => {
        if (args.length !== 4) throw new Error(ErrorCodes.VALUE);
        
        const cost = toNumber(args[0]);
        const salvage = toNumber(args[1]);
        const life = toNumber(args[2]);
        const per = toNumber(args[3]);
        
        if (life <= 0) throw new Error(ErrorCodes.NUM);
        if (per < 1 || per > life) throw new Error(ErrorCodes.NUM);
        
        const syd = life * (life + 1) / 2;
        return (cost - salvage) * (life - per + 1) / syd;
    },
    
    /**
     * DB(cost, salvage, life, period, [month])
     * Fixed-declining balance depreciation
     */
    DB: (args) => {
        if (args.length < 4 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        
        const cost = toNumber(args[0]);
        const salvage = toNumber(args[1]);
        const life = toNumber(args[2]);
        const period = toNumber(args[3]);
        const month = args.length === 5 ? toNumber(args[4]) : 12;
        
        // A zero cost makes the rate ``(salvage / cost)`` undefined, so Excel
        // rejects it with #NUM! rather than answering 0 (the server engine
        // checks this too). Without it a period below 1 skipped the loop and
        // returned 0 where the server returns #NUM!.
        if (life <= 0 || cost === 0) throw new Error(ErrorCodes.NUM);
        
        const rate = 1 - Math.pow(salvage / cost, 1 / life);
        let bookValue = cost;
        let depreciation = 0;
        
        for (let i = 1; i <= period; i++) {
            // A period long enough to walk this loop for hours is not a
            // depreciation either engine can answer for; a formula is untrusted
            // input, so it is #NUM! rather than a hang.
            if (i > MAX_LOOP_ITERATIONS) throw new Error(ErrorCodes.NUM);
            if (i === 1) {
                depreciation = cost * rate * month / 12;
            } else if (i === life + 1) {
                depreciation = bookValue * rate * (12 - month) / 12;
            } else {
                depreciation = bookValue * rate;
            }
            bookValue -= depreciation;
            // Past life + 1 every remaining period takes the bookValue * rate
            // branch, and once that has underflowed to zero it stays zero: the
            // book no longer moves, so the remaining periods cannot change the
            // answer and the loop can stop. The life + 1 branch itself is
            // excluded -- its (12 - month) factor makes it zero for a
            // twelve-month year, and the periods after it are nonzero again.
            if (depreciation === 0 && i > life + 1) break;
        }
        
        return depreciation;
    }
};

// Excel reports #NUM! where the arithmetic overflows a double or leaves the
// real line -- a rate below -1 under a fractional period, a log of a negative
// number. Checking the result once here rather than at every return keeps a
// NaN or an Infinity from reaching the cell as something that is not a number.
const CHECKED_FUNCTIONS = {};
for (const [name, implementation] of Object.entries(FinancialFunctions)) {
    CHECKED_FUNCTIONS[name] = (args) => {
        const value = implementation(args);
        if (typeof value === 'number' && !Number.isFinite(value)) {
            throw new Error(ErrorCodes.NUM);
        }
        return value;
    };
}
export { CHECKED_FUNCTIONS as FinancialFunctions };
