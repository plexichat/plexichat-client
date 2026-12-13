/**
 * WCAG 1.4.1 (Use of Color) regression for the settings toggle's disabled state.
 *
 * `.toggle.toggle-disabled` (stamped by the settings code that disables
 * the switch; formerly a `:has(input:disabled)` scan) used to contain
 * only `cursor: not-allowed`:
 * the label text kept its enabled ink and the only other cue was a literal
 * `opacity: 0.5` on the sibling `.toggle-slider`, which is neither token-backed
 * nor a non-colour cue. Sibling disabled controls already carry dashed edge
 * cues. This test reads CSS from committed HEAD blobs via `git cat-file` and
 * uses scalar string assertions only -- no happy-dom DOM construction and no
 * deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function headBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync(
        'git',
        ['-C', REPO_ROOT, 'cat-file', '-p', `HEAD:${relPath}`],
        { encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 },
    );
}

/** Declaration body for an exact `selector { ... }` rule (brace-balanced). */
function ruleBody(source, selector) {
    const marker = selector + ' {';
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in committed CSS`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

const INPUTS_CSS = headBlob('src/css/components/inputs.css');
const RESET_CSS = headBlob('src/css/base/reset.css');

const DISABLED_TOGGLE = '.toggle.toggle-disabled';
const SLIDER_DISABLED = '.toggle input:disabled + .toggle-slider';

test('disabled toggle label still advertises the state with not-allowed', () => {
    const rule = ruleBody(INPUTS_CSS, DISABLED_TOGGLE);
    assert.match(rule, /cursor:\s*not-allowed\s*;/);
});

test('disabled toggle label gains token-backed ink and a dashed non-colour cue', () => {
    const rule = ruleBody(INPUTS_CSS, DISABLED_TOGGLE);
    assert.match(rule, /color:\s*var\(--text-muted\)\s*;/, 'ink must use a theme token');
    assert.match(
        rule,
        /outline:\s*1px dashed var\(--border-strong\)\s*;/,
        'a dashed edge survives without colour perception',
    );
    assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i, 'no magic colour literals');
});

test('the cue is layout-neutral and exclusive to the disabled state', () => {
    const rule = ruleBody(INPUTS_CSS, DISABLED_TOGGLE);
    assert.equal(
        /\b(?:border|width|height|padding|margin|display|position)\s*:/.test(rule),
        false,
        'ink/outline only: the 44x24 slider and label box keep their geometry',
    );
    assert.match(rule, /outline-offset:\s*-1px\s*;/, 'outline is drawn inside the box');
    const base = ruleBody(INPUTS_CSS, '.toggle');
    assert.equal(base.includes('var(--text-muted)'), false, 'enabled toggle ink is untouched');
    assert.equal(base.includes('outline:'), false, 'enabled toggle has no dashed edge');
});

test('the original literal-opacity slider cue is left intact (non-vacuity)', () => {
    const slider = ruleBody(INPUTS_CSS, SLIDER_DISABLED);
    assert.match(slider, /opacity:\s*0\.5\s*;/, 'pre-existing slider dimming is unchanged');
    assert.equal(slider.includes('var(--'), false, 'the old cue was not token-backed');
});

test('forced-colors disabled mapping is preserved', () => {
    assert.match(RESET_CSS, /@media \(forced-colors: active\)/, 'forced-colors block is still present');
    assert.match(
        RESET_CSS,
        /input:disabled[\s\S]*?color:\s*GrayText\s*;/,
        'disabled ink still maps to GrayText',
    );
    assert.match(
        RESET_CSS,
        /\[aria-disabled="true"\][\s\S]*?border-color:\s*GrayText\s*;/,
        'aria-disabled edge still maps to GrayText',
    );
});
