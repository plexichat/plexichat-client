/**
 * Accessible-state sync for the PlexiSum workbook "Save as template" toggle.
 *
 * The toolbar button is a retained node: its glyph, visible text and title
 * flip when the workbook is marked / unmarked as a template, but a static
 * `aria-label="Toggle template"` kept winning as the accessible name and no
 * pressed state was exposed. Screen-reader users therefore heard "Toggle
 * template" no matter what clicking the button would do next. This DOM-only
 * helper derives every state-bearing attribute from one flag and is used by
 * the creation, post-load refresh and toggle paths alike. Plain strings in /
 * out, so the state can be asserted without a layout engine.
 */

/**
 * Resolve all state-dependent copy for the template toggle.
 * @param {boolean} isTemplate
 * @returns {{active: boolean, text: string, label: string, pressed: 'true'|'false'}}
 */
export function templateButtonState(isTemplate) {
    const active = Boolean(isTemplate);
    return {
        active,
        text: active ? ' Template' : ' Save as template',
        label: active
            ? 'Unmark this workbook as a template'
            : 'Mark this workbook as a reusable template',
        pressed: active ? 'true' : 'false',
    };
}

/**
 * Write the template toggle's accessible name / pressed state / tooltip.
 * @param {{setAttribute?: Function, title?: string}|null|undefined} button
 * @param {boolean} isTemplate
 * @returns {string} the exact aria-label written, for scalar assertions
 */
export function setTemplateButtonState(button, isTemplate) {
    const state = templateButtonState(isTemplate);
    if (button && typeof button.setAttribute === 'function') {
        button.setAttribute('aria-label', state.label);
        button.setAttribute('aria-pressed', state.pressed);
        button.title = state.label;
    }
    return state.label;
}
