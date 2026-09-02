/**
 * Pure equation builder for PlexiScribe.
 *
 * Replaces the "Equation" placeholder with a real, bounded math composer:
 * a palette of operators/relations/greek letters plus an expression renderer
 * that turns `^`/`_` into super/subscript, `sqrt(...)`/`frac(a,b)` into
 * radicals and fractions, and greek-letter names into glyphs.
 *
 * Dependency-light so it can be unit-tested in isolation (node --test): the
 * only import is the pure, canonical sanitizer from ui/sanitize.js — no
 * window-global coupling.
 */

import { escapeHtml } from "../ui/sanitize.js";

export const EQUATION_SECTIONS = [
    {
        id: 'operators',
        label: 'Operators',
        symbols: ['+', '−', '×', '÷', '±', '∓', '√', '∛', '∑', '∏', '∫', '∂', '∇', '∘', '∙', '⊕', '⊗'],
    },
    {
        id: 'relations',
        label: 'Relations',
        symbols: ['=', '≠', '<', '>', '≤', '≥', '≪', '≫', '≈', '≅', '≡', '∝', '∈', '∉', '⊂', '⊆', '⇒', '⇔', '∀', '∃', '∞'],
    },
    {
        id: 'greek',
        label: 'Greek',
        symbols: ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'μ', 'π', 'ρ', 'σ', 'τ', 'φ', 'χ', 'ψ', 'ω', 'Δ', 'Θ', 'Λ', 'Π', 'Σ', 'Φ', 'Ψ', 'Ω'],
    },
    {
        id: 'functions',
        label: 'Functions',
        symbols: ['sin', 'cos', 'tan', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'abs', 'mod'],
    },
];

const GREEK_NAMES = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η',
    theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
    omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ',
    chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
    Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

/**
 * Render a simple math expression into styled HTML.
 *
 * Supported constructs:
 *   x^2 / x_1   -> superscript / subscript
 *   sqrt(x)     -> radical with x under the bar
 *   frac(a,b)   -> stacked fraction a over b
 *   greek names (alpha, Pi, ...) -> glyphs
 *
 * @param {string} expression
 * @returns {string} HTML.
 */
export function renderEquation(expression) {
    let src = String(expression == null ? '' : expression);

    // Functions: sqrt(...) and frac(a,b).
    src = src.replace(/frac\s*\(\s*([^,()]+)\s*,\s*([^()]+)\s*\)/g, function (_m, num, den) {
        return '<span class="plexiscribe-equation-frac"><span class="num">' + escapeHtml(num.trim()) + '</span><span class="den">' + escapeHtml(den.trim()) + '</span></span>';
    });
    src = src.replace(/sqrt\s*\(\s*([^()]+)\s*\)/g, function (_m, rad) {
        return '<span class="plexiscribe-equation-sqrt">√<span class="rad">' + escapeHtml(rad.trim()) + '</span></span>';
    });

    // Super/subscript: a caret or underscore immediately after a token.
    src = src.replace(/([A-Za-z0-9)\]})])\s*\^([A-Za-z0-9{}\-+]+)/g, function (_m, base, exp) {
        return base + '<sup>' + escapeHtml(exp.trim()) + '</sup>';
    });
    src = src.replace(/([A-Za-z0-9)\]})])\s*_([A-Za-z0-9{}\-+]+)/g, function (_m, base, sub) {
        return base + '<sub>' + escapeHtml(sub.trim()) + '</sub>';
    });

    // Greek-letter names (word-boundary).
    src = src.replace(/[A-Za-z]+/g, function (word) {
        return GREEK_NAMES[word] ? GREEK_NAMES[word] : word;
    });

    // Italicise single-letter variables for a math look.
    src = src.replace(/(^|[^A-Za-z>])([a-zA-Z])(?=[^A-Za-z<]|$)/g, function (_m, pre, letter) {
        return pre + '<i>' + letter + '</i>';
    });

    return '<span class="plexiscribe-equation" contenteditable="false">' + src + '</span>';
}

/**
 * Build the insertion HTML for a single palette symbol (as a plain token).
 */
export function equationTokenHtml(symbol) {
    return '<span class="plexiscribe-equation" contenteditable="false">' + escapeHtml(symbol) + '</span>';
}
