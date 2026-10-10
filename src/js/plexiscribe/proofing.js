import { PAGE_SIZES } from './styles.js';

/**
 * Pure document metrics and page-setup helpers for PlexiScribe.
 *
 * Kept free of DOM so they are unit-testable; the editor shell applies the
 * returned values to the page element.
 */

/**
 * Count words, characters, lines, and paragraphs in a document's text.
 * @param {string|null|undefined} text
 * @returns {{words: number, characters: number, charactersNoSpaces: number, lines: number, paragraphs: number}}
 */
export function countDocument(text) {
    const str = String(text == null ? '' : text);
    const words = str.trim() ? str.trim().split(/\s+/).filter(Boolean).length : 0;
    const characters = str.length;
    const charactersNoSpaces = str.replace(/\s/g, '').length;
    const lines = str ? str.split('\n').length : 0;
    const paragraphs = str.trim()
        ? str.trim().split(/\n\s*\n/).filter((p) => p.trim()).length
        : 0;
    return { words, characters, charactersNoSpaces, lines, paragraphs };
}

/**
 * Estimate a page count from a word count, using a configurable density.
 * @param {number} words
 * @param {number} [wordsPerPage=500]
 * @returns {number} At least 1.
 */
export function estimatePages(words, wordsPerPage = 500) {
    const per = Math.max(1, Number(wordsPerPage) || 500);
    return Math.max(1, Math.ceil((Number(words) || 0) / per));
}

/**
 * Resolve concrete page dimensions (mm) for a paper size + orientation.
 * Landscape swaps the width/height axes.
 * @param {string} sizeId e.g. "A4"
 * @param {'portrait'|'landscape'} [orientation='portrait']
 * @returns {{id: string, width: number, height: number, orientation: string}}
 */
export function resolvePageDimensions(sizeId, orientation = 'portrait') {
    const size = PAGE_SIZES.find((s) => s.id === String(sizeId)) || PAGE_SIZES[1];
    const landscape = orientation === 'landscape';
    return {
        id: size.id,
        width: landscape ? size.height : size.width,
        height: landscape ? size.width : size.height,
        orientation: landscape ? 'landscape' : 'portrait',
    };
}

/**
 * Bound a margin value (mm) to a sane printable range.
 * @param {*} value
 * @returns {number} 0–100, defaulting to 20mm when invalid.
 */
export function clampMargin(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 20;
    return Math.max(0, Math.min(100, Math.round(n)));
}
