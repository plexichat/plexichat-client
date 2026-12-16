/**
 * Wrap guard for the PlexiSuite launcher dialog action row.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Audit after the PlexiScript restore-confirm wrap (dd046015): the
 * launcher upload prompt (`askUploadToStash` in
 * src/js/suite/launcher/local-files.js) renders "Open locally" beside
 * "Upload to PlexiStash" as full-size nowrap `.btn` labels inside
 * `.plexisuite-dialog-actions`, a no-wrap flex row. That pair floors
 * at ~289px in Liberation Sans (~313px in DejaVu Sans, the widest
 * common system-ui face; measured with font advances at the 14px
 * `.btn` size, plus 36px horizontal padding, the secondary button's
 * 2px borders and the 8px row gap), against a ~222px dialog content
 * box at a 320px viewport (320px minus the overlay's `--space-lg`
 * padding on both sides gives a 272px dialog, minus the dialog's own
 * `--space-lg` padding and 1px borders). The row forced horizontal
 * overflow inside the dialog instead of stacking its buttons.
 * `flex-wrap: wrap` is a no-op whenever the pair fits, and each
 * button fits the 222px box alone, so wrapping stacks them cleanly.
 * The sibling Cancel/Create pair in creators.js (~168-176px) fits
 * unwrapped at 320px and is untouched visually by the wrap.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/launcher.css').replace(/\/\*[\s\S]*?\*\//g, '');
const uploadJs = read('../../src/js/suite/launcher/local-files.js');
const creatorsJs = read('../../src/js/suite/launcher/creators.js');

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

test('the upload prompt still pairs Open locally with Upload to PlexiStash', () => {
    assert.match(uploadJs, /plexisuite-dialog-actions/, 'the prompt uses the shared dialog action row');
    assert.match(uploadJs, /btn btn-secondary" data-choice="open">Open locally/, 'the secondary button keeps its fixed label and nowrap .btn styling');
    assert.match(uploadJs, /btn btn-primary" data-choice="upload">Upload to PlexiStash/, 'the primary button keeps its fixed label and nowrap .btn styling');
});

test('the creator dialog shares the same action row with a short pair', () => {
    assert.match(creatorsJs, /plexisuite-dialog-actions/, 'the creator dialog uses the shared dialog action row');
    assert.match(creatorsJs, /data-choice="cancel">Cancel<\/button>/, 'the creator dialog still emits Cancel');
    assert.match(creatorsJs, /data-choice="create">Create<\/button>/, 'the creator dialog still emits Create');
});

test('the overlay and dialog are the narrow container the row must fit', () => {
    const overlay = ruleBody('.plexisuite-dialog-overlay');
    assert.match(overlay, /padding:\s*var\(--space-lg\)\s*;/, 'the overlay insets the dialog by --space-lg');
    const dialog = ruleBody('.plexisuite-dialog');
    assert.match(dialog, /width:\s*min\(440px,\s*100%\)\s*;/);
    assert.match(dialog, /padding:\s*var\(--space-lg\)\s*;/, 'the dialog pads its content by --space-lg');
    assert.match(dialog, /border:\s*1px\s+solid\s+var\(--border\)\s*;/);
});

test('narrow dialogs wrap the action buttons inside the row', () => {
    const actions = ruleBody('.plexisuite-dialog-actions');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the action row wraps its buttons under the cap');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'wrapped buttons stay at the right edge as before');
    assert.match(actions, /gap:\s*var\(--space-sm\)\s*;/, 'the row keeps its button spacing');
});
