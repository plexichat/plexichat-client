/**
 * Suite dialog invalid-state regression (WCAG 1.4.1 - Use of Color).
 *
 * openStashCreator() (suite/launcher/creators.js) flags a rejected field with
 * `aria-invalid="true"`, but `.plexisuite-field .form-input` only styled the
 * resting and focused states. The flagged control therefore kept its normal
 * border and the sole feedback was the red `.plexisuite-dialog-error` text:
 * colour alone, and the field itself still looked valid. The app-wide invalid
 * treatment (inputs.css, validated-fields.css, dialog-stack.css) keeps the
 * themed error border and adds a dashed outline as a shape cue, so apply the
 * same pair here.
 *
 * Stylesheets and markup are read as text -- scalar/string assertions only,
 * no happy-dom DOM construction or deep diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../../src/css/suite/launcher.css').replace(/\/\*[\s\S]*?\*\//g, '');
const creators = read('../../src/js/suite/launcher/creators.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration body for an exact `selector { ... }` rule (brace-balanced). */
function ruleBody(source, selector) {
    const marker = `${selector} {`;
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block: ${selector}`);
}

const INVALID = ".plexisuite-field .form-input[aria-invalid='true']";

test('the committed creator really flags rejected fields as invalid', () => {
    assert.match(
        creators,
        /field\.setAttribute\('aria-invalid', 'true'\)/,
        'creators.js must set aria-invalid on the rejected field',
    );
    assert.match(
        creators,
        /<input type="text" class="form-input" data-field="title"/,
        'the title field is a .form-input so the suite field rule applies',
    );
});

test('the resting suite field carries no error outline', () => {
    const base = ruleBody(css, '.plexisuite-field .form-input');
    assert.doesNotMatch(base, /dashed|--danger/, 'the cue must stay scoped to the invalid state');
    assert.match(base, /border:\s*1px solid var\(--border-strong, var\(--border\)\)\s*;/,
        'the resting boundary is unchanged');
});

test('invalid suite fields keep a themed error border', () => {
    assert.match(
        ruleBody(css, INVALID),
        /border-color:\s*var\(--danger\)\s*;/,
        'the invalid border uses the theme danger token',
    );
});

test('invalid suite fields add a dashed non-colour shape cue', () => {
    const body = ruleBody(css, INVALID);
    assert.match(body, /outline:\s*1px dashed var\(--danger\)\s*;/,
        'a dashed outline makes the state perceivable without colour');
    assert.match(body, /outline-offset:\s*1px\s*;/, 'the outline clears the field edge');
});

test('--danger is a real theme token', () => {
    assert.match(variables, /--danger\s*:/, '--danger must be declared in the theme variables');
});
