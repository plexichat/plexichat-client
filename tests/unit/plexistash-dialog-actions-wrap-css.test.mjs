/**
 * Wrap guard for the PlexiStash dialog action row.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the launcher dialog-actions wrap (dec9f72c), which left
 * this row unchanged on the strength of the restore pair alone
 * (versions.js: Cancel + "Restore version", btn-sm, ~179px in
 * Liberation Sans / ~192px in DejaVu Sans at the 12px btn-sm size,
 * plus padding and the 8px row gap, against the ~238px dialog
 * content box at a 320px viewport: 320px minus the overlay's
 * --space-md padding on both sides gives a 288px dialog, minus the
 * dialog's own --space-lg padding and 1px borders).
 *
 * The other consumer of the same row, the delete dialog in
 * dialogs.js, was not covered by that measurement: its confirm
 * button is built by the local `button()` helper (btn-sm, a leading
 * icon and a text node) and its label is dynamic -- "Move to trash"
 * for a single item (~208px Liberation / ~221px DejaVu paired with
 * the invariably-iconed Cancel, so it fits), but "Move N items to
 * trash" in the count > 1 branch its heading and body also
 * pluralise. That pair floors at ~250px in Liberation Sans (~270px
 * in DejaVu Sans, the widest common system-ui face), past the 238px
 * content box, so at a 320px viewport the row forced horizontal
 * overflow inside the dialog instead of stacking its buttons.
 * `flex-wrap: wrap` is a no-op whenever a pair fits, so the restore
 * pair and the single-item delete pair keep their single-row layout
 * at every width where they fit today.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const dialogsJs = read('../../src/js/suite/apps/plexistash/dialogs.js');
const versionsJs = read('../../src/js/suite/apps/plexistash/versions.js');

/** Declaration body of an exact standalone selector (comments stripped). */
function ruleBody(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return css.slice(open + 1, close);
}

test('the delete dialog pairs an iconed Cancel with its dynamic trash label in the shared row', () => {
    assert.match(dialogsJs, /actions\.className = 'plexistash-dialog-actions';/, 'the delete dialog uses the shared dialog action row');
    assert.match(dialogsJs, /btn-sm plexistash-dialog-btn/, 'its buttons are btn-sm with the helper icon');
    assert.match(dialogsJs, /total === 1 \? 'Move to trash' : `Move \$\{plural\} to trash`/, 'the confirm label pluralises past one item');
    assert.match(dialogsJs, /const cancel = button\('Cancel', 'x'\);/, 'the Cancel button keeps its fixed label');
});

test('the restore dialog shares the same action row with a short pair', () => {
    assert.match(versionsJs, /actions\.className = 'plexistash-dialog-actions';/, 'the restore dialog uses the shared dialog action row');
    assert.match(versionsJs, /cancel\.textContent = 'Cancel';/, 'the restore dialog still emits Cancel');
    assert.match(versionsJs, /confirm\.textContent = 'Restore version';/, 'the restore dialog still emits Restore version');
});

test('the overlay and dialog are the narrow container the row must fit', () => {
    const overlay = ruleBody('.plexistash-dialog-overlay');
    assert.match(overlay, /padding:\s*var\(--space-md\)\s*;/, 'the overlay insets the dialog by --space-md');
    const dialog = ruleBody('.plexistash-dialog');
    assert.match(dialog, /width:\s*min\(28rem,\s*100%\)\s*;/);
    assert.match(dialog, /padding:\s*var\(--space-lg\)\s*;/, 'the dialog pads its content by --space-lg');
    assert.match(dialog, /border:\s*1px\s+solid\s+var\(--border\)\s*;/);
});

test('narrow dialogs wrap the action buttons inside the row', () => {
    const actions = ruleBody('.plexistash-dialog-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action row wraps its buttons under the cap');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'wrapped buttons stay at the right edge as before');
    assert.match(actions, /gap:\s*var\(--space-sm\)\s*;/, 'the row keeps its button spacing');
});
