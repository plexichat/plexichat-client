/**
 * Pure PlexiSum solver & goal-seek helpers.
 *
 * These are bounded, deterministic numeric routines with no DOM or network
 * dependencies so they can be unit-tested in isolation. The workspace wires
 * them into the Data panel: Goal Seek finds the input value that drives a
 * formula cell to a target, and Solver minimizes (or maximizes, by negating)
 * a multi-variable objective.
 */

const DEFAULT_TOLERANCE = 1e-9;
const DEFAULT_MAX_ITERATIONS = 200;
const HARD_ITERATION_CAP = 100_000;

function finiteNumber(value, _name) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return n;
}

/**
 * Single-variable root finding: solve `fn(x) = target` for x.
 *
 * Uses bisection when lower/upper brackets are supplied (robust), otherwise a
 * guarded secant/Newton hybrid seeded from `guess`. Every iterate is clamped
 * into [lower, upper] when bounds are provided, so the search can never
 * diverge beyond the caller's domain.
 *
 * @param {Object} options
 * @param {(x:number)=>number} options.fn - returns the modeled value at x
 * @param {number} [options.target=0]
 * @param {number} [options.guess=0]
 * @param {number} [options.lower] - optional lower bound
 * @param {number} [options.upper] - optional upper bound
 * @param {number} [options.tolerance=1e-9]
 * @param {number} [options.maxIterations=200]
 * @returns {{error?:string, value?:number, iterations?:number, residual?:number, converged?:boolean}}
 */
export function goalSeek({
    fn,
    target = 0,
    guess = 0,
    lower,
    upper,
    tolerance = DEFAULT_TOLERANCE,
    maxIterations = DEFAULT_MAX_ITERATIONS,
}) {
    if (typeof fn !== 'function') return { error: 'Goal Seek requires a function.' };
    const targetValue = finiteNumber(target, 'target');
    if (targetValue === null) return { error: 'Target must be a finite number.' };
    const tol = finiteNumber(tolerance, 'tolerance');
    if (tol === null || tol <= 0) return { error: 'Tolerance must be a positive number.' };
    const iterations = Math.min(
        HARD_ITERATION_CAP,
        Math.max(1, Math.floor(finiteNumber(maxIterations, 'maxIterations') ?? DEFAULT_MAX_ITERATIONS)),
    );

    const hasLower = lower !== undefined && lower !== null && Number.isFinite(Number(lower));
    const hasUpper = upper !== undefined && upper !== null && Number.isFinite(Number(upper));
    let lo = hasLower ? Number(lower) : -Infinity;
    let hi = hasUpper ? Number(upper) : Infinity;
    if (hasLower && hasUpper && lo > hi) {
        // Tolerate reversed bounds by swapping.
        [lo, hi] = [hi, lo];
    }

    const clamp = (x) => {
        if (Number.isFinite(lo) && x < lo) return lo;
        if (Number.isFinite(hi) && x > hi) return hi;
        return x;
    };

    // Evaluate f(x) - target so the root is at zero. Guard against
    // non-finite model outputs by treating them as "no crossing here".
    const residualAt = (x) => {
        const y = fn(x);
        const value = Number(y);
        if (!Number.isFinite(value)) return NaN;
        return value - targetValue;
    };

    // Bisection path (bracketed) — the most reliable when bounds are known.
    if (hasLower && hasUpper) {
        let a = lo;
        let b = hi;
        let fa = residualAt(a);
        let fb = residualAt(b);
        if (Number.isFinite(fa) && Number.isFinite(fb) && fa * fb > 0) {
            return { error: 'No sign change in the given bounds; the function does not cross the target there.' };
        }
        let lastMid = NaN;
        for (let i = 0; i < iterations; i += 1) {
            // Midpoint (fall back to a when f(a) is not finite).
            const mid = Number.isFinite(fa) ? a - (fa * (b - a)) / (fb - fa) : (a + b) / 2;
            const x = clamp(Number.isFinite(mid) ? mid : (a + b) / 2);
            const fx = residualAt(x);
            if (Number.isFinite(fx) && Math.abs(fx) <= tol) {
                return { value: x, iterations: i + 1, residual: fx, converged: true };
            }
            if (Number.isFinite(fx) && Number.isFinite(fa) && fx * fa < 0) {
                b = x;
                fb = fx;
            } else {
                a = x;
                fa = fx;
            }
            // Detect stagnation (interval no longer shrinking).
            if (lastMid === x) {
                return { value: x, iterations: i + 1, residual: fx, converged: Math.abs(fx) <= tol };
            }
            lastMid = x;
            if (Math.abs(b - a) <= tol) {
                return { value: (a + b) / 2, iterations: i + 1, residual: residualAt((a + b) / 2), converged: true };
            }
        }
        const best = (a + b) / 2;
        return { value: best, iterations, residual: residualAt(best), converged: Math.abs(residualAt(best)) <= tol };
    }

    // Open path: secant method seeded from the guess.
    let x0 = finiteNumber(guess, 'guess');
    if (x0 === null) x0 = 0;
    x0 = clamp(x0);
    // Second seed: a small relative step (or a fallback step when at a bound).
    let x1 = clamp(x0 === 0 ? 0.1 : x0 * 1.01);
    if (x1 === x0) x1 = clamp(x0 + 0.1);
    let f0 = residualAt(x0);
    let f1 = residualAt(x1);
    if (Math.abs(f0) <= tol) return { value: x0, iterations: 0, residual: f0, converged: true };

    for (let i = 0; i < iterations; i += 1) {
        if (!Number.isFinite(f0) || !Number.isFinite(f1) || f1 === f0) {
            // Derivative unusable: fall back to a bounded half-step.
            const next = clamp(x1 + (f1 < 0 ? 0.5 : -0.5) * Math.max(Math.abs(x1 - x0), 0.1));
            x0 = x1;
            f0 = f1;
            x1 = next;
            f1 = residualAt(x1);
            if (Math.abs(f1) <= tol) return { value: x1, iterations: i + 1, residual: f1, converged: true };
            continue;
        }
        const next = x1 - (f1 * (x1 - x0)) / (f1 - f0);
        x0 = x1;
        f0 = f1;
        x1 = clamp(next);
        f1 = residualAt(x1);
        if (Math.abs(f1) <= tol) return { value: x1, iterations: i + 1, residual: f1, converged: true };
        if (x1 === x0 && Math.abs(f1) > tol) {
            return { value: x1, iterations: i + 1, residual: f1, converged: false };
        }
    }
    return { value: x1, iterations, residual: f1, converged: Math.abs(f1) <= tol };
}

/**
 * Minimize an objective using the Nelder-Mead simplex method, projected into
 * an optional box [lower, upper]. Deterministic, no derivatives, bounded
 * iterations. For maximization, negate the objective.
 *
 * @param {Object} options
 * @param {(x:number[])=>number} options.objective
 * @param {number[]} options.initial - starting point
 * @param {number} [options.step=1] - initial simplex edge length
 * @param {number} [options.lower] - per-dimension lower bound (number or array)
 * @param {number} [options.upper] - per-dimension upper bound (number or array)
 * @param {number} [options.tolerance=1e-8]
 * @param {number} [options.maxIterations=1000]
 * @returns {{error?:string, point?:number[], value?:number, iterations?:number, converged?:boolean}}
 */
export function minimize({
    objective,
    initial,
    step = 1,
    lower,
    upper,
    tolerance = 1e-8,
    maxIterations = 1000,
}) {
    if (typeof objective !== 'function') return { error: 'Solver requires an objective function.' };
    if (!Array.isArray(initial) || initial.length === 0) return { error: 'Solver requires an initial point.' };
    const n = initial.length;
    const start = initial.map((v) => Number(v));
    if (start.some((v) => !Number.isFinite(v))) return { error: 'Initial point must be finite numbers.' };
    const iterations = Math.min(HARD_ITERATION_CAP, Math.max(1, Math.floor(finiteNumber(maxIterations, 'maxIterations') ?? 1000)));
    const tol = finiteNumber(tolerance, 'tolerance');
    if (tol === null || tol <= 0) return { error: 'Tolerance must be a positive number.' };
    const edge = finiteNumber(step, 'step') ?? 1;

    const boundOf = (value, dimension) => {
        const lo = Array.isArray(lower) ? Number(lower[dimension]) : Number(lower);
        const hi = Array.isArray(upper) ? Number(upper[dimension]) : Number(upper);
        const b = value;
        if (Number.isFinite(lo) && b < lo) return lo;
        if (Number.isFinite(hi) && b > hi) return hi;
        return b;
    };

    // Build the initial simplex: the start point plus one perturbed point per
    // dimension. Perturbations are bounded so the simplex always stays inside
    // the domain.
    const simplex = [start.slice()];
    for (let d = 0; d < n; d += 1) {
        const vertex = start.slice();
        const delta = start[d] === 0 ? edge : edge * (1 + Math.abs(start[d]) * 1e-3);
        vertex[d] = boundOf(start[d] + delta, d);
        if (vertex[d] === start[d]) vertex[d] = boundOf(start[d] - delta, d);
        simplex.push(vertex);
    }
    const values = simplex.map((v) => {
        const y = objective(v);
        const num = Number(y);
        return Number.isFinite(num) ? num : Infinity;
    });

    const alpha = 1; // reflection
    const gamma = 2; // expansion
    const rho = 0.5; // contraction
    const sigma = 0.5; // shrink

    const centroidOf = (excludeIndex) => {
        const centroid = new Array(n).fill(0);
        for (let i = 0; i < simplex.length; i += 1) {
            if (i === excludeIndex) continue;
            for (let d = 0; d < n; d += 1) centroid[d] += simplex[i][d];
        }
        for (let d = 0; d < n; d += 1) centroid[d] /= n;
        return centroid;
    };

    for (let it = 0; it < iterations; it += 1) {
        // Order vertices by value.
        const order = simplex.map((_, i) => i).sort((a, b) => values[a] - values[b]);
        const best = order[0];
        const worst = order[n];
        const secondWorst = order[n - 1];

        const spread = values[worst] - values[best];
        if (Math.abs(spread) <= tol * (Math.abs(values[best]) + tol) && values[best] !== Infinity) {
            return { point: simplex[best], value: values[best], iterations: it, converged: true };
        }

        const centroid = centroidOf(worst);
        const reflect = simplex[worst].map((v, d) => boundOf(centroid[d] + alpha * (centroid[d] - v), d));
        const reflectValue = finiteValue(objective, reflect);

        if (reflectValue < values[secondWorst] && reflectValue >= values[best]) {
            simplex[worst] = reflect;
            values[worst] = reflectValue;
            continue;
        }
        if (reflectValue < values[best]) {
            const expand = reflect.map((v, d) => boundOf(centroid[d] + gamma * (v - centroid[d]), d));
            const expandValue = finiteValue(objective, expand);
            if (expandValue < reflectValue) {
                simplex[worst] = expand;
                values[worst] = expandValue;
            } else {
                simplex[worst] = reflect;
                values[worst] = reflectValue;
            }
            continue;
        }
        // Reflect is worse than second-worst: contract.
        const contract = simplex[worst].map((v, d) => boundOf(centroid[d] + rho * (v - centroid[d]), d));
        const contractValue = finiteValue(objective, contract);
        if (contractValue < values[worst]) {
            simplex[worst] = contract;
            values[worst] = contractValue;
            continue;
        }
        // Shrink toward the best vertex.
        for (let i = 0; i < simplex.length; i += 1) {
            if (i === best) continue;
            for (let d = 0; d < n; d += 1) {
                simplex[i][d] = boundOf(simplex[best][d] + sigma * (simplex[i][d] - simplex[best][d]), d);
            }
            values[i] = finiteValue(objective, simplex[i]);
        }
    }

    const order = simplex.map((_, i) => i).sort((a, b) => values[a] - values[b]);
    return {
        point: simplex[order[0]],
        value: values[order[0]],
        iterations,
        converged: values[order[0]] !== Infinity,
    };
}

function finiteValue(fn, point) {
    const y = fn(point);
    const num = Number(y);
    return Number.isFinite(num) ? num : Infinity;
}
