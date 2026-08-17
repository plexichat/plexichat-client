/**
 * Pure text case-conversion helpers for PlexiScribe.
 *
 * Word's Change Case gallery (Sentence case, lowercase, UPPERCASE, Capitalize
 * Each Word, tOGGLE cASE) implemented as deterministic string transforms so
 * they can be unit-tested without a DOM. The editor applies these to the
 * selected text only.
 */

export const CASE_MODES = ['sentence', 'lower', 'upper', 'title', 'toggle'];

function normalizeWhitespace(text) {
    return String(text == null ? '' : text).replace(/[ \t]+/g, ' ');
}

/**
 * Capitalize the first letter of every sentence boundary (after `.`, `!`, `?`
 * followed by whitespace, and the very start).
 */
export function sentenceCase(text) {
    const source = String(text == null ? '' : text);
    let out = '';
    let capitalize = true;
    for (let i = 0; i < source.length; i++) {
        const char = source[i];
        if (capitalize && /[a-zA-Z]/.test(char)) {
            out += char.toUpperCase();
            capitalize = false;
        } else {
            out += char.toLowerCase();
            if (char === '.' || char === '!' || char === '?') {
                capitalize = true;
            }
        }
    }
    return out;
}

/**
 * Capitalize the first letter of each word (Word's "Capitalize Each Word").
 */
export function titleCase(text) {
    const words = normalizeWhitespace(text).split(' ');
    return words
        .map((word) => {
            if (!word) return word;
            return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        })
        .join(' ');
}

/**
 * Invert the case of each letter (Word's tOGGLE cASE).
 */
export function toggleCase(text) {
    return String(text == null ? '' : text)
        .split('')
        .map((char) => (char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase()))
        .join('');
}

/**
 * Apply a change-case mode to a string.
 * @param {string} text
 * @param {string} mode - 'sentence' | 'lower' | 'upper' | 'title' | 'toggle'
 * @returns {string}
 */
export function changeCase(text, mode) {
    const source = String(text == null ? '' : text);
    switch (mode) {
        case 'upper':
            return source.toUpperCase();
        case 'lower':
            return source.toLowerCase();
        case 'title':
            return titleCase(source);
        case 'sentence':
            return sentenceCase(source);
        case 'toggle':
            return toggleCase(source);
        default:
            return source;
    }
}

export const CASE_LABELS = {
    sentence: 'Sentence case',
    lower: 'lowercase',
    upper: 'UPPERCASE',
    title: 'Capitalize Each Word',
    toggle: 'tOGGLE cASE',
};
