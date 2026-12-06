/**
 * aria-hidden sync for the PlexiScribe page header / footer regions.
 *
 * The retained "#<doc>-header" and "#<doc>-footer" nodes are created hidden
 * (CSS `.hidden` + `aria-hidden="true"`). renderHeaderFooter() toggled only
 * the CSS class when header/footer text changed, so a document that gained a
 * header showed visible text that assistive tech still announced as hidden,
 * and a cleared header left the region hidden with a stale aria-hidden. This
 * DOM-only helper paints the CSS visibility and the accessibility-tree state
 * from one flag on every paint path. Plain strings in / out, so the two sides
 * can be asserted with scalar attribute checks (no layout engine needed).
 *
 * @param {{classList?: object, setAttribute?: Function, removeAttribute?: Function}|null|undefined} region
 * @param {boolean} hidden whether the region is currently hidden
 * @returns {'true'|null} the exact aria-hidden value written ('true' when
 *   hidden, null when the attribute is removed on show)
 */
export function setPageRegionHidden(region, hidden) {
    if (!region) return null;
    const isHidden = Boolean(hidden);
    if (typeof region.classList?.toggle === 'function') {
        region.classList.toggle('hidden', isHidden);
    }
    if (typeof region.setAttribute === 'function') {
        if (isHidden) region.setAttribute('aria-hidden', 'true');
        else if (typeof region.removeAttribute === 'function') region.removeAttribute('aria-hidden');
    }
    return isHidden ? 'true' : null;
}
