/**
 * WCAG 2.5.8 target size and row layout for the `.checkbox-row` choice.
 *
 * `#channel-receipts` in the Create Channel modal (src/app.html) is authored
 * as `label.checkbox-row` around a native checkbox, but no stylesheet rule
 * ever matched `.checkbox-row`. The generic `.form-group input` text-field
 * chrome then forced the box to `width: 100%` while the UA kept it 13px tall:
 * in Chromium the checkbox stretched to the full row width, missed the 24x24
 * target-size floor, and the label text wrapped onto the line below it.
 * `.form-group label` also painted the row as a section label (block,
 * semibold, secondary ink, 6px bottom margin) instead of a clickable choice.
 *
 * The fix gives `.checkbox-row` the same flex row and 24x24 accent box as
 * `.checkbox-group`. Sources are inspected as text only (scalar/boolean
 * assertions, no DOM is built).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const inputs = read('../../src/css/components/inputs.css');
const helpers = read('../../src/css/utilities/helpers.css');
const appHtml = read('../../src/app.html');

const plain = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every top-level rule, flattened: [{ selector, body, at }]. */
function rules(css) {
    const source = plain(css);
    const out = [];
    let start = 0;
    for (let i = 0; i < source.length; i += 1) {
        const ch = source[i];
        if (ch === '}') { start = i + 1; continue; }
        if (ch !== '{') continue;
        const prelude = source.slice(start, i).trim();
        let depth = 0;
        let end = i;
        for (; end < source.length; end += 1) {
            if (source[end] === '{') depth += 1;
            else if (source[end] === '}') {
                depth -= 1;
                if (depth === 0) break;
            }
        }
        if (prelude && !prelude.startsWith('@')) {
            for (const selector of prelude.split(',').map((s) => s.trim()).filter(Boolean)) {
                out.push({ selector: selector.replace(/\s+/g, ' '), body: source.slice(i + 1, end), at: start });
            }
        }
        i = end;
        start = end + 1;
    }
    return out;
}

const inputRules = rules(inputs);
const helperRules = rules(helpers);

function ruleFor(selector, list = inputRules) {
    const found = list.find((rule) => rule.selector === selector);
    assert.ok(found, `missing CSS rule: ${selector}`);
    return found;
}

function px(body, property) {
    const match = new RegExp(`(?:^|[;\\s])${property}:\\s*([0-9]+(?:\\.[0-9]+)?)px\\s*;`).exec(body);
    assert.notEqual(match, null, `missing ${property} in rule`);
    return Number(match[1]);
}

/** id/class-like/type counts for the simple selectors used here. */
function specificity(selector) {
    const ids = (selector.match(/#[\w-]+/g) || []).length;
    const classLike = (selector.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) || []).length;
    const types = (selector.replace(/\[[^\]]*\]/g, '').match(/(^|[\s>+~])([a-z][\w-]*)/gi) || []).length;
    return [ids, classLike, types];
}

const compare = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]);

test('the create-channel read-receipts control is a .checkbox-row around a native checkbox', () => {
    assert.match(
        appHtml,
        /<label class="checkbox-row" for="channel-receipts">/,
        'the real markup keeps the .checkbox-row wrapper',
    );
    assert.match(
        appHtml.slice(appHtml.indexOf('class="checkbox-row"')),
        /^[\s\S]{0,400}?<input[\s\S]{0,200}?type="checkbox"[\s\S]{0,200}?id="channel-receipts"/,
        'the wrapper holds the native checkbox',
    );
});

test('the generic .form-group input chrome is what stretches the box (hazard pin)', () => {
    const generic = ruleFor('.form-group input');
    assert.match(generic.body, /width:\s*100%\s*;/,
        'the text-field rule still claims every input in a form group');
    assert.equal(compare(specificity('.checkbox-row input[type="checkbox"]'), specificity(generic.selector)) > 0 ||
        inputRules.indexOf(ruleFor('.checkbox-row input[type="checkbox"]')) > inputRules.indexOf(generic),
    true, 'the choice-control rule must outrank or follow the generic rule');
});

test('label.checkbox-row is a clickable choice row, not a section label', () => {
    const sectionLabel = ruleFor('.form-group label');
    assert.match(sectionLabel.body, /display:\s*block\s*;/,
        'the hazard: .form-group label paints a block section label');

    const row = ruleFor('label.checkbox-row');
    assert.match(row.body, /display:\s*flex\s*;/);
    assert.match(row.body, /align-items:\s*center\s*;/);
    assert.match(row.body, /gap:\s*var\(--space-sm\)\s*;/);
    assert.match(row.body, /margin-bottom:\s*0\s*;/,
        'the section label margin must not push the row/control apart');
    assert.match(row.body, /font-weight:\s*var\(--weight-normal\)\s*;/);
    assert.match(row.body, /color:\s*var\(--text-primary\)\s*;/);
    assert.match(row.body, /cursor:\s*pointer\s*;/);

    // Same specificity as `.form-group label`, so the choice rule must be later.
    assert.equal(specificity('label.checkbox-row')[1], specificity('.form-group label')[1]);
    assert.ok(inputRules.indexOf(row) > inputRules.indexOf(sectionLabel),
        'the choice row must be declared after the section-label rule');
});

test('the checkbox keeps a 24x24 target and the theme accent', () => {
    const box = ruleFor('.checkbox-row input[type="checkbox"]');
    for (const property of ['width', 'height', 'min-width', 'min-height']) {
        assert.ok(px(box.body, property) >= 24, `${property} must clear the 24px floor`);
    }
    assert.match(box.body, /flex-shrink:\s*0\s*;/);
    assert.match(box.body, /accent-color:\s*var\(--accent\)\s*;/);
});

test('the later helpers.css layer cannot re-shrink the .checkbox-row box', () => {
    assert.equal(helperRules.some((rule) => rule.selector.includes('.checkbox-row')), false,
        'helpers.css must not restyle .checkbox-row');
    const helperCheckbox = ruleFor('.checkbox-group input[type="checkbox"]', helperRules);
    assert.equal(helperCheckbox.selector.includes('.checkbox-row'), false,
        'the helpers rule stays scoped to .checkbox-group');
});

test('both new rules are token-backed (no hard-coded colours)', () => {
    for (const selector of ['label.checkbox-row', '.checkbox-row input[type="checkbox"]']) {
        assert.doesNotMatch(ruleFor(selector).body, /#[0-9a-f]{3,8}\b|rgba?\(|oklch\(|hsl\(/i);
    }
});
