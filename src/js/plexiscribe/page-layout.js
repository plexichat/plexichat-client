/**
 * Print-layout helpers for PlexiScribe: page-size math, explicit page-break
 * markers and a derived page count. The counting logic is pure and
 * dependency-free so it can be unit-tested under bare Node; the DOM helpers use
 * only document APIs available in happy-dom.
 */

/** HTML for a single, visible page-break marker. */
export const PAGE_BREAK_HTML =
    '<div class="plexiscribe-page-break" data-page-break="true" contenteditable="false" aria-label="Page break"></div>';

const PAPER_SIZES = {
    A4: [210, 297],
    A5: [148, 210],
    Letter: [216, 279],
    Legal: [216, 356],
};

/** Resolve paper width/height (mm), swapping for landscape. */
export function pageDimensions(size, orientation) {
    const dims = PAPER_SIZES[String(size || 'A4')] || PAPER_SIZES.A4;
    const [width, height] = dims;
    return String(orientation || 'portrait').toLowerCase() === 'landscape'
        ? { width: height, height: width }
        : { width, height };
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || 0));
}

// htmlToText() runs once per page segment on every status-bar tick
// (updateStatusBar -> updatePageCount -> countPages -> estimateSegmentPages),
// so the three /g matchers used to be compiled afresh on every pass. Build the
// fixed bundle once lazily and share it. String.prototype.replace() resets a
// global regex's lastIndex itself, but the getter resets each one anyway so an
// exec()-based caller can never observe leftover state. Only one fixed bundle
// is ever created, so it is bounded.
let _htmlTextRegexes = null;
export const htmlTextRegexStats = { builds: 0 };

export function getHtmlTextRegexes() {
    if (_htmlTextRegexes === null) {
        _htmlTextRegexes = {
            tags: /<[^>]*>/g,
            nbsp: /&nbsp;/gi,
            whitespace: /\s+/g,
        };
        htmlTextRegexStats.builds += 1;
    }
    for (const regex of Object.values(_htmlTextRegexes)) regex.lastIndex = 0;
    return _htmlTextRegexes;
}

/** Diagnostics/maintenance seam: drop the shared bundle and reset its counter. */
export function clearHtmlTextRegexes() {
    _htmlTextRegexes = null;
    htmlTextRegexStats.builds = 0;
}

/** Convert a snippet of HTML to readable text. */
export function htmlToText(html) {
    const re = getHtmlTextRegexes();
    return String(html == null ? '' : html)
        .replace(re.tags, ' ')
        .replace(re.nbsp, ' ')
        .replace(re.whitespace, ' ')
        .trim();
}

/**
 * Estimate how many pages a run of text occupies given the usable area.
 * Roughly 5mm per line and 2.2mm per character at the default body size.
 */
export function estimateSegmentPages(text, options = {}) {
    const dims = pageDimensions(options.pageSize, options.orientation);
    const margins = clamp(options.margins, 0, 80);
    const usableHeight = Math.max(40, dims.height - 2 * margins);
    const usableWidth = Math.max(40, dims.width - 2 * margins);
    const linesPerPage = Math.max(1, Math.floor(usableHeight / 5));
    const charsPerLine = Math.max(10, Math.floor(usableWidth / 2.2));
    const charsPerPage = linesPerPage * charsPerLine;
    const length = htmlToText(text).length;
    return Math.max(1, Math.ceil(length / charsPerPage));
}

// countPages() runs on every status-bar tick (updateStatusBar ->
// updatePageCount -> countPages), so the /g page-break matcher used to be
// compiled afresh on each pass. Build it once lazily and share it:
// String.prototype.split() never consults lastIndex, but the getter resets it
// anyway so an exec()-based caller can never observe leftover state. Only one
// fixed expression is ever created, so the shared matcher is bounded.
let _pageBreakRegex = null;
export const pageBreakRegexStats = { builds: 0 };

export function getPageBreakRegex() {
    if (_pageBreakRegex === null) {
        _pageBreakRegex = /<div[^>]*(?:data-page-break="true"|page-break-before:\s*always)[^>]*>/gi;
        pageBreakRegexStats.builds += 1;
    }
    _pageBreakRegex.lastIndex = 0;
    return _pageBreakRegex;
}

/** Diagnostics/maintenance seam: drop the shared matcher and reset its counter. */
export function clearPageBreakRegex() {
    _pageBreakRegex = null;
    pageBreakRegexStats.builds = 0;
}

/**
 * Count the pages a document will print as, accounting for explicit page
 * breaks and the current paper size/orientation/margins.
 */
export function countPages(html, options = {}) {
    const source = String(html == null ? '' : html);
    const segments = source.split(getPageBreakRegex());
    let total = 0;
    segments.forEach((segment) => {
        total += estimateSegmentPages(htmlToText(segment) || ' ', options);
    });
    return Math.max(1, total);
}

/**
 * Recompute the page count from the live editor and paper setup, keeping the
 * current page in range. Returns the new count.
 */
export function updatePageCount(state, root, options = {}) {
    // With no document to measure, keep whatever page count the caller set.
    if (!root && options.contentHtml == null) return state.pageCount || 1;
    const pages = countPages(root ? root.innerHTML : (options.contentHtml || ''), {
        pageSize: options.pageSize != null ? options.pageSize : state.pageSize,
        orientation: options.orientation != null ? options.orientation : state.orientation,
        margins: options.margins != null ? options.margins : state.margins,
    });
    state.pageCount = pages;
    if (Number(state.currentPage) > pages) state.currentPage = pages;
    return pages;
}

/** Normalise legacy inline page-break divs into styled markers. */
export function preparePageBreaks(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return 0;
    root.querySelectorAll('div[style*="page-break-before"], div.plexiscribe-page-break').forEach((el) => {
        el.setAttribute('data-page-break', 'true');
        el.classList.add('plexiscribe-page-break');
        el.setAttribute('contenteditable', 'false');
        el.setAttribute('aria-label', 'Page break');
        el.removeAttribute('style');
    });
    return root.querySelectorAll('[data-page-break="true"]').length;
}

/** Insert a page-break marker at the current caret (or at the end). */
export function insertPageBreak(root) {
    if (!root) return false;
    const holder = document.createElement('div');
    holder.innerHTML = PAGE_BREAK_HTML;
    const marker = holder.firstChild;
    const selection = window.getSelection && window.getSelection();
    if (selection && selection.rangeCount && root.contains(selection.anchorNode)) {
        const range = selection.getRangeAt(0);
        range.deleteContents();
        range.insertNode(marker);
        range.setStartAfter(marker);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
    } else {
        root.appendChild(marker);
    }
    return true;
}
