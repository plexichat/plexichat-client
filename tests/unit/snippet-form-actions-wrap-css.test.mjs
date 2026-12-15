/**
 * Wrap guard for the saved-snippets dialog form action row.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit of the dialog/upload-prompt action rows left unwrapped after
 * the PlexiStash (.plexistash-dialog-actions) and launcher upload
 * prompt (.plexisuite-dialog-actions) wraps. The measured rows that
 * fit their ~238-261px content boxes at a 320px viewport and so stay
 * unwrapped: .plexisum-dialog-actions (widest pair Cancel +
 * "Insert here", ~178px even in DejaVu Sans Bold at the 12px btn-sm
 * size, against a 254px box), the PlexiScribe form pair (ribbon-btn
 * at 11px), the PSR footer ("Apply resolution"), the PlexiSum export
 * footer (Cancel/Export) and the PIW footer (Cancel + "Import with
 * this mapping", ~250px in DejaVu Sans Regular btn-sm advances
 * against its ~261px box).
 *
 * The snippets dialog was missed by that audit. Its form actions
 * (.snippet-form-actions) hold full-size nowrap `.btn` labels, and
 * the edit state in snippets.js (startEdit) unhides the
 * "Cancel edit" button while relabelling the save button
 * "Update snippet". That pair floors at ~246px in Liberation Sans
 * (~268px in DejaVu Sans, the widest common system-ui face; font
 * advances at the 14px `.btn` size plus 36px horizontal padding,
 * the secondary button's 2px borders and the 8px row gap) against
 * the ~238px content box of `.modal-content` at a 320px viewport
 * (90% width = 288px, minus --space-lg padding and 1px borders;
 * `.modal-large` only raises max-width, and `.modal-body` pads
 * block-axis only). The row therefore forced horizontal overflow
 * inside the dialog instead of stacking. `flex-wrap: wrap` is a
 * no-op whenever the pair fits: the new-snippet state shows
 * "Save snippet" alone (~117px Liberation / ~127px DejaVu), which
 * fits either way.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/snippets.css').replace(/\/\*[\s\S]*?\*\//g, '');
const modalsCss = read('../../src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const snippetsJs = read('../../src/js/features/snippets.js');

/** Declaration body of an exact standalone selector (comments stripped). */
function ruleBody(sheet, selector) {
    const marker = `${selector} {`;
    const start = sheet.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = sheet.indexOf('{', start);
    const close = sheet.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return sheet.slice(open + 1, close);
}

test('the edit state pairs full-size Update snippet with Cancel edit in the form row', () => {
    assert.match(snippetsJs, /class="snippet-form-actions"/, 'the form actions use the snippet-form-actions row');
    assert.match(snippetsJs, /class="btn btn-primary" id="snippet-save-btn">Save snippet<\/button>/, 'the save button is a full-size .btn');
    assert.match(snippetsJs, /querySelector\('#snippet-save-btn'\)\.textContent = 'Update snippet';/, 'the edit state relabels the save button');
    assert.match(snippetsJs, /class="btn btn-secondary" id="snippet-cancel-btn" hidden>Cancel edit<\/button>/, 'the cancel button is a full-size .btn, hidden until editing');
    assert.match(snippetsJs, /querySelector\('#snippet-cancel-btn'\)\.hidden = false;/, 'the edit state unhides Cancel edit beside Update snippet');
});

test('the modal content box is the narrow container the row must fit', () => {
    const content = ruleBody(modalsCss, '.modal-content');
    assert.match(content, /width:\s*90%\s*;/, 'the dialog is 90% of the viewport');
    assert.match(content, /padding:\s*var\(--space-lg\)\s*;/, 'the dialog pads its content by --space-lg');
    assert.match(content, /border:\s*1px\s+solid\s+var\(--border\)\s*;/);
    const large = ruleBody(modalsCss, '.modal-content.modal-large');
    assert.match(large, /max-width:\s*800px\s*;/, 'modal-large only raises the cap, so 90% still binds at 320px');
    const body = ruleBody(modalsCss, '.modal-body');
    assert.match(body, /padding-block:\s*var\(--space-sm\)\s*;/, 'the modal body pads block-axis only, leaving the full content width to the row');
});

test('narrow dialogs wrap the form action buttons inside the row', () => {
    const actions = ruleBody(css, '.snippet-form-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action row wraps its buttons under the cap');
    assert.match(actions, /gap:\s*8px\s*;/, 'the row keeps its button spacing');
    assert.match(actions, /margin-top:\s*12px\s*;/, 'the row keeps its offset from the form fields');
});
