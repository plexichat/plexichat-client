/**
 * The remaining :has() stylesheet selectors are stamped state classes.
 *
 * buttons.css (`body.theme-next .modal-header:has(close)`), inputs.css
 * (`.toggle:has(input:disabled)`), modals.css
 * (`.modal-content:has(.modal-body)`), modals-deferred.css
 * (`.form-group:has(#report-block-uploader)`) and
 * suite-workspace-fixes.css (`.plexisum-export-option:has(input:disabled)`)
 * forced descendant scans on the always-loaded sheets. Each rule now keys
 * on a class stamped by the code/markup that owns the state, and the
 * disabled states stay in step through their single owners
 * (applyDesktopNotificationState, the export dialog's updateFilename).
 * Scalar/source assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMessageUiSource } from './helpers/message-ui-source.mjs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const buttonsCss = strip(read('../../src/css/components/buttons.css'));
const inputsCss = strip(read('../../src/css/components/inputs.css'));
const modalsCss = strip(read('../../src/css/components/modals.css'));
const deferredCss = strip(read('../../src/css/components/modals-deferred.css'));
const suiteCss = strip(read('../../src/css/features/suite-workspace-fixes.css'));

const modalJs = read('../../src/js/ui/modal.js');
const appearanceJs = read('../../src/js/settings/appearance/index.js');
const exportJs = read('../../src/js/suite/apps/plexisum/local-viewer/export-dialog.js');
const messageUiJs = readMessageUiSource();
const appHtml = read('../../src/app.html');

/** Declaration block for an exact selector prelude (brace-balanced). */
function blockFor(css, selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

test('no :has() selector remains in the five formerly-scanning sheets', () => {
    for (const [name, css] of [
        ['buttons.css', buttonsCss],
        ['inputs.css', inputsCss],
        ['modals.css', modalsCss],
        ['modals-deferred.css', deferredCss],
        ['suite-workspace-fixes.css', suiteCss],
    ]) {
        assert.doesNotMatch(css, /:has\(/, `${name} carries no :has() scan anymore`);
    }
});

test('stamped rules keep their original declarations', () => {
    const header = blockFor(buttonsCss, 'body.theme-next .modal-header.modal-header-has-close');
    assert.match(header, /border-bottom:\s*0\s*;/);

    const toggle = blockFor(inputsCss, '.toggle.toggle-disabled');
    assert.match(toggle, /cursor:\s*not-allowed\s*;/);
    assert.match(toggle, /color:\s*var\(--text-muted\)\s*;/);
    assert.match(toggle, /outline:\s*1px dashed var\(--border-strong\)\s*;/);

    const frame = blockFor(modalsCss, '.modal .modal-content.modal-content-has-body');
    assert.match(frame, /display:\s*flex\s*;/);
    assert.match(frame, /overflow:\s*hidden\s*;/);

    const report = blockFor(deferredCss, '#report-content-modal .form-group.report-block-group');
    assert.match(report, /margin-top:\s*var\(--space-md\)\s*;/);
    const reportLabel = blockFor(deferredCss, '#report-content-modal .form-group.report-block-group label');
    assert.match(reportLabel, /display:\s*flex\s*;/);

    const exportOption = blockFor(suiteCss, '.plexisum-export-option.plexisum-export-option-disabled');
    assert.match(exportOption, /opacity:\s*0\.55\s*;/);
    assert.match(exportOption, /cursor:\s*not-allowed\s*;/);
});

test('the code that owns each disabled state stamps its class', () => {
    // settings/appearance disables the desktop-notification switch.
    assert.match(appearanceJs, /input\.closest\(['"]\.toggle['"]\)/,
        'appearance syncs the stamp onto the switch label it disables');
    assert.match(appearanceJs, /classList\?\.toggle\?\.\(['"]toggle-disabled['"]/,
        'appearance stamps toggle-disabled from input.disabled');
    assert.match(appearanceJs, /input\.disabled = true;/);

    // The export dialog disables the workbook scope radio in updateFilename.
    assert.match(exportJs, /classList\?\.toggle\?\.\(['"]plexisum-export-option-disabled['"]/,
        'export dialog stamps the disabled scope label');
    assert.match(exportJs, /workbookRadio\.disabled = selectedFormat === 'plexisum';/);

    // The report template stamps the block-uploader group it builds.
    assert.match(messageUiJs, /class="form-group report-block-group"/,
        'report content template stamps the block-uploader group');
});

test('modal chrome is stamped by the builders and re-synced by ui/modal.js', () => {
    assert.match(modalJs, /export function stampModalChrome\(modal\)/,
        'ui/modal.js owns the modal state stamps');
    assert.match(modalJs, /classList\.toggle\(\s*['"]modal-content-has-body['"]/,
        'stampModalChrome derives the body guard from the markup');
    assert.match(modalJs, /classList\.toggle\(\s*['"]modal-header-has-close['"]/,
        'stampModalChrome derives the header guard from the markup');
    assert.match(modalJs, /stampModalChrome\(modal\);/,
        'openModal and boot-time setup re-sync the stamps');

    // Static markup stamps the same classes where the nodes are authored.
    const bodyStamps = appHtml.match(/modal-content modal-content-has-body|modal-content-has-body"/g) || [];
    const headerStamps = appHtml.match(/modal-header modal-header-has-close/g) || [];
    assert.ok(bodyStamps.length >= 5, `app.html stamps body-bearing frames (got ${bodyStamps.length})`);
    assert.ok(headerStamps.length >= 10, `app.html stamps close-bearing headers (got ${headerStamps.length})`);
});
