/**
 * Wrap guard for the PlexiSum import wizard (PIW) footer action row,
 * shared with the PSR conflict-resolution footer.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 *
 * Follow-up audit of the dialog/upload/form action rows left
 * unwrapped after the saved-snippets form wrap (.snippet-form-actions).
 * Re-measured at a 320px viewport, the rows that fit their content
 * boxes and so stay unwrapped: .plexisum-dialog-actions (widest pair
 * Cancel + "Insert here", ~180px even in DejaVu Sans Bold at the 12px
 * btn-sm size against its >=254px box), the PlexiScribe form pair
 * (ribbon-btn at 11px, ~163px Bold against its ~246px box) and its
 * mailmerge rows (~218px Bold in the ~278px popover), the PlexiSum
 * comment/filter rows in the panel (Resolve/Reopen + Delete ~155px
 * Bold, Clear all alone), the PlexiSum export footer (Cancel/Export
 * full .btn, ~188px Bold against ~261px), the QR scanner actions
 * (one visible full .btn at a time), and the single-button
 * .Join-actions / .Join-actions-footer rows. .modal-actions and
 * .pcx-dialog-footer already wrap.
 *
 * The PIW footer was signed off by the snippets audit at ~250px in
 * DejaVu Sans Regular advances against its ~261px box. That Regular
 * measurement is the optimistic face for this row: the buttons are
 * weight-500 `.btn-sm`, and fontconfig selects DejaVu Sans Bold for
 * that stack (fc-match "sans-serif:weight=500" -> DejaVuSans-Bold in
 * the audit environment), the same worst-case convention the
 * snippets and .plexisum-dialog-actions measurements used. In Bold
 * advances at the 12px btn-sm size the pair (Cancel + "Import with
 * this mapping", workspace/io.js) floors at ~275px (plus 48px
 * horizontal padding, the secondary button's 2px borders and the
 * 8px row gap) against the ~261px content box of `.piw-dialog` at a
 * 320px viewport (94vw = ~301px, minus 1.25rem padding on both
 * sides; the dialog declares no border). The row therefore forced
 * horizontal overflow inside the dialog instead of stacking.
 * `flex-wrap: wrap` on the shared `.piw-footer, .psr-footer` rule is
 * a no-op whenever a pair fits, including the PSR pair (Cancel +
 * "Apply resolution", ~214px Bold) that shares the rule.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/suite-workspace-fixes.css').replace(/\/\*[\s\S]*?\*\//g, '');
const buttonsCss = read('../../src/css/components/buttons.css').replace(/\/\*[\s\S]*?\*\//g, '');
const ioJs = read('../../src/js/suite/apps/plexisum/workspace/io.js');
const conflictJs = read('../../src/js/suite/apps/plexisum/workspace-conflict.js');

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

test('the import footer pairs btn-sm Cancel with the long Import with this mapping label', () => {
    assert.match(ioJs, /footer\.className = 'piw-footer';/, 'the import actions use the piw-footer row');
    assert.match(ioJs, /className = 'btn btn-secondary btn-sm piw-cancel';/, 'Cancel is a secondary btn-sm');
    assert.match(ioJs, /textContent = 'Cancel';/, 'the cancel label');
    assert.match(ioJs, /className = 'btn btn-primary btn-sm piw-apply';/, 'the apply button is a btn-sm');
    assert.match(ioJs, /textContent = 'Import with this mapping';/, 'the long apply label that sets the floor');
    assert.match(ioJs, /footer\.append\(cancel, apply\);/, 'both buttons share the footer row');
});

test('the conflict footer shares the same row rule with a fitting pair', () => {
    assert.match(conflictJs, /footer\.className = 'psr-footer';/, 'the resolution actions use the psr-footer row');
    assert.match(conflictJs, /textContent = 'Apply resolution';/, 'the PSR pair is shorter, so wrapping is a no-op there');
});

test('the dialog content box is the narrow container the row must fit', () => {
    const dialog = ruleBody(css, '.psr-dialog');
    assert.match(dialog, /width:\s*min\(960px,\s*94vw\)\s*;/, 'the dialog is 94% of the viewport');
    assert.match(dialog, /padding:\s*1\.25rem\s*;/, 'the dialog pads its content by 1.25rem');
    assert.match(dialog, /overflow-y:\s*auto\s*;/, 'the dialog scrolls block-axis, so a wide row overflows horizontally');
});

test('the buttons are nowrap btn-sm with the measured padding and weight', () => {
    const btn = ruleBody(buttonsCss, '.btn');
    assert.match(btn, /white-space:\s*nowrap\s*;/, 'btn labels never shrink-wrap');
    assert.match(btn, /font-weight:\s*500\s*;/, 'the weight behind the Bold worst-case advances');
    assert.match(btn, /border:\s*none\s*;/, 'only the secondary variant re-adds a border');
    const small = ruleBody(buttonsCss, '.btn-sm');
    assert.match(small, /padding:\s*6px\s*12px\s*;/, 'btn-sm horizontal padding behind the floor measurement');
    assert.match(small, /font-size:\s*var\(--text-xs\)\s*;/, 'btn-sm renders at the 12px token');
    const secondary = ruleBody(buttonsCss, '.btn-secondary');
    assert.match(secondary, /border:\s*1px\s+solid\s+var\(--color-border-strong\)\s*;/, 'the cancel button adds 2px of border');
});

test('narrow dialogs wrap the footer action buttons inside the row', () => {
    const actions = ruleBody(css, '.psr-footer');
    assert.match(actions, /display:\s*flex\s*;/);
    assert.match(actions, /flex-wrap:\s*wrap\s*;/, 'the footer row wraps its buttons under the cap');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'the row keeps its end alignment');
    assert.match(actions, /gap:\s*0\.5rem\s*;/, 'the row keeps its button spacing');
});
