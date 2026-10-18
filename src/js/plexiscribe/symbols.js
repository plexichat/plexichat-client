/**
 * Pure special-character palette for PlexiScribe.
 *
 * A categorized symbol library plus a safe HTML-escaped insertion helper, so
 * the Insert → Symbol action opens a real palette instead of a hardcoded ¶.
 */

export const SYMBOL_CATEGORIES = [
    {
        id: 'punctuation',
        label: 'Punctuation',
        symbols: ['—', '–', '…', '•', '·', '§', '¶', '†', '‡', '©', '®', '™', '°', '±', '×', '÷', '≠', '≤', '≥', '≈', '∞', '√', '∑', '∏', '∫', '∂', '∇', '∈', '∉', '⊂', '∪', '∩', '⇒', '⇔', '¬', '∧', '∨', '⊕', '⊗'],
    },
    {
        id: 'arrows',
        label: 'Arrows',
        symbols: ['←', '→', '↑', '↓', '↔', '↕', '⇒', '⇐', '⇑', '⇓', '⇔', '➔', '↗', '↘', '↙', '↖'],
    },
    {
        id: 'currency',
        label: 'Currency',
        symbols: ['$', '€', '£', '¥', '¢', '₹', '₩', '₽', '₪', '₺', '₣', '₫'],
    },
    {
        id: 'greek',
        label: 'Greek',
        symbols: ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ', 'λ', 'μ', 'ν', 'ξ', 'ο', 'π', 'ρ', 'σ', 'τ', 'υ', 'φ', 'χ', 'ψ', 'ω', 'Γ', 'Δ', 'Θ', 'Λ', 'Ξ', 'Π', 'Σ', 'Φ', 'Ψ', 'Ω'],
    },
    {
        id: 'math',
        label: 'Math',
        symbols: ['½', '⅓', '¼', '⅔', '¾', '⅛', '⅜', '⅝', '⅞', '¹', '²', '³', '√', '∛', '∜', '∴', '∵', '∝', '≅', '≃', '≄', '≤', '≥', '≪', '≫', '≡', '≢', '⌈', '⌉', '⌊', '⌋'],
    },
    {
        id: 'quotes',
        label: 'Quotes & dashes',
        symbols: ['“', '”', '‘', '’', '«', '»', '‹', '›', '„', '‚', '—', '–', '‐', '‑'],
    },
];

/**
 * Flatten all symbols into a single deduplicated list.
 */
export function allSymbols() {
    const seen = new Set();
    const out = [];
    for (const cat of SYMBOL_CATEGORIES) {
        for (const symbol of cat.symbols) {
            if (!seen.has(symbol)) {
                seen.add(symbol);
                out.push(symbol);
            }
        }
    }
    return out;
}

/**
 * Escape a symbol for safe HTML insertion.
 */
export function escapeForHtml(text) {
    return String(text == null ? '' : text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
