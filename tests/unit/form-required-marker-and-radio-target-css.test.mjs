/**
 * Required-state marker and native choice-radio target size for the legacy
 * `.form-group` controls.
 *
 * Requiredness is exposed to assistive tech (`required` / `aria-required`),
 * but the visible label rendered identically to an optional one. A `:has()`
 * label marker is banned on the always-loaded sheets (see
 * modal-has-stamps-css.test.mjs), so theme-init.js stamps a
 * `.form-group-required` class on the owning group and inputs.css draws the
 * asterisk on the label - the same class-marker pattern the validated-field
 * wrapper already uses (`.pcx-vfield-required`).
 *
 * The same choice rows left native radios at the UA's ~13px: only checkboxes
 * had a 24x24 target rule. `.checkbox-group`, `.checkbox-row` and the
 * PlexiSum export options now size their radios too, while the clipped
 * choice-card radios (theme/accent/layout/template) keep their 1px clip
 * because their visible target is the card.
 *
 * Text/scalar source assertions only - no DOM is built.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const inputs = read('../../src/css/components/inputs.css');
const helpers = read('../../src/css/utilities/helpers.css');
const settingsCss = read('../../src/css/features/settings.css');
const suiteCss = read('../../src/css/features/suite-workspace-fixes.css');
const variables = read('../../src/css/base/variables.css');
const themeInit = read('../../public/js/theme-init.js');
const modalJs = read('../../src/js/ui/modal.js');
const appHtml = read('../../src/app.html');

const plain = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for the first rule whose selector list starts with `selector`. */
function ruleFor(css, selector) {
    const source = plain(css);
    const at = source.indexOf(selector);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', at);
    const close = source.indexOf('}', open);
    assert.ok(open !== -1 && close > open, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

function px(body, property) {
    const match = new RegExp(`(?:^|[;\\s])${property}:\\s*([0-9]+(?:\\.[0-9]+)?)px\\s*;`).exec(body);
    assert.notEqual(match, null, `missing ${property} in rule`);
    return Number(match[1]);
}

const REQUIRED_SELECTOR = '.form-group.form-group-required > label::after';

test('required .form-group labels carry a visible marker', () => {
    const rule = ruleFor(inputs, REQUIRED_SELECTOR);
    assert.match(rule, /content:\s*'\s\*'\s*;/, 'the marker is an asterisk');
    assert.match(rule, /color:\s*var\(--accent\)\s*;/, 'the marker uses the accent token');
    assert.ok(variables.includes('--accent:'), '--accent is an existing theme token');
});

test('the marker is a class marker, not a :has() scan', () => {
    assert.doesNotMatch(REQUIRED_SELECTOR, /:has\(/);
    assert.doesNotMatch(ruleFor(inputs, REQUIRED_SELECTOR), /:has\(/);
});

test('theme-init stamps .form-group-required from native or ARIA requiredness', () => {
    assert.match(themeInit, /function markRequiredFormGroups\s*\(/, 'theme-init owns the stamping');
    assert.match(themeInit, /input\[required\], select\[required\], textarea\[required\]/,
        'native required is one source');
    assert.match(themeInit, /input\[aria-required="true"\]/, 'the ARIA mirror counts too');
    assert.match(themeInit, /classList\.toggle\('form-group-required',\s*!!control\)/,
        'the class reflects whether the group owns a required control');
});

test('the marker runs on DOM ready and when a retained dialog opens', () => {
    assert.match(
        themeInit,
        /document\.addEventListener\('DOMContentLoaded', function \(\) \{\s*markRequiredFormGroups\(\);/,
        'static forms are stamped once the document is parsed',
    );
    assert.match(themeInit, /markRequiredFormGroups: markRequiredFormGroups/,
        'the DOM-ready seam is published for later callers');
    const openModal = modalJs.slice(modalJs.indexOf('export function openModal'));
    assert.match(openModal, /PlexiTheme\?\.markRequiredFormGroups\?\.\(modal\)/,
        'dynamically built dialog forms are re-stamped when they open');
});

test('real required shell controls sit inside a .form-group (non-vacuity)', () => {
    assert.match(
        appHtml,
        /<div class="form-group">[\s\S]{0,400}?id="server-name"[\s\S]{0,400}?\brequired\b/,
        'expected the required #server-name control in src/app.html',
    );
});

const RADIO_CASES = [
    ['inputs.css .checkbox-group', inputs, '.checkbox-group input[type="radio"]'],
    ['inputs.css .checkbox-row', inputs, '.checkbox-row input[type="radio"]'],
    ['helpers.css .checkbox-group', helpers, '.checkbox-group input[type="radio"]'],
    ['suite-workspace-fixes.css export options', suiteCss, '.plexisum-export-option input[type="radio"]'],
];

for (const [name, css, selector] of RADIO_CASES) {
    test(`${name} radios clear the 24x24 target`, () => {
        const body = ruleFor(css, selector);
        for (const property of ['width', 'height', 'min-width', 'min-height']) {
            assert.ok(px(body, property) >= 24, `${property} must clear the 24px floor`);
        }
        assert.match(body, /flex-shrink:\s*0\s*;/);
    });
}

test('clipped choice-card radios keep their 1px clip', () => {
    assert.match(
        plain(settingsCss),
        /\.theme-option input,\s*\.accent-option input,\s*\.layout-mode-option input\s*\{[^}]*clip-path:\s*inset\(50%\)/,
        'the appearance radios stay visually replaced by their cards',
    );
    assert.doesNotMatch(plain(inputs), /^\s*input\[type="radio"\]\s*\{/m,
        'a bare radio rule would override the clip and stretch hidden radios',
    );
});
