/**
 * Motion budget for the always-loaded stylesheets.
 *
 * Before: the settings toggle animated `left`, and the mobile app container
 * animated `height`, so every frame of those transitions forced a fresh layout
 * pass. After: the toggle slides with a compositor-only `transform` and the
 * container applies its keyboard-driven height in a single layout pass.
 *
 * This guard parses base/, components/, utilities/ and themes/ CSS so a new
 * layout-animating transition or keyframe cannot slip back in unnoticed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_ROOT = fileURLToPath(new URL('../../src/css/', import.meta.url));
const SCOPES = ['base', 'components', 'utilities', 'themes'];

/**
 * Reviewed exceptions. An independently-owned module may animate a layout
 * property for a reason that does not affect the shell (for example a toast's
 * timer bar filling its own track). Keep this map as small as possible: every
 * entry needs a reason, and a new property in an existing file still fails.
 */
const ALLOWED_LAYOUT_TRANSITIONS = new Map([
    // The toast timer bar is a self-contained width indicator; it is not part
    // of the app shell's layout and never reflows other content.
    ['toast-center.css', new Set(['width'])],
]);

/** Layout properties whose animation forces per-frame layout/paint work. */
const LAYOUT_PROPS = [
    'left', 'right', 'top', 'bottom', 'inset',
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'flex', 'flex-basis', 'border-width', 'font-size',
];

function files(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...files(full));
        else if (entry.name.endsWith('.css')) out.push(full);
    }
    return out;
}

const sheets = SCOPES.flatMap((scope) => files(path.join(CSS_ROOT, scope)));

/** Blank out comments while keeping newlines, so positions stay stable. */
function stripComments(source) {
    return source.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
}

/** Find the matching closing brace for the `{` at `open`. */
function blockEnd(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return source.length - 1;
}

/** Every transition declaration, with the file and 1-based line. */
function transitions() {
    const found = [];
    for (const file of sheets) {
        const text = fs.readFileSync(file, 'utf8');
        const clean = stripComments(text);
        const lines = clean.split('\n');
        for (let lineNo = 0; lineNo < lines.length; lineNo += 1) {
            const line = lines[lineNo];
            const at = line.indexOf('transition:');
            if (at === -1) continue;
            found.push({
                file: path.basename(file),
                line: lineNo + 1,
                value: line.slice(at + 'transition:'.length).split(';')[0].trim(),
            });
        }
    }
    return found;
}

/** Every declaration inside a @keyframes block. */
function keyframeDeclarations() {
    const found = [];
    for (const file of sheets) {
        const clean = stripComments(fs.readFileSync(file, 'utf8'));
        let from = 0;
        while (true) {
            const at = clean.indexOf('@keyframes', from);
            if (at === -1) break;
            const open = clean.indexOf('{', at);
            if (open === -1) break;
            const close = blockEnd(clean, open);
            const body = clean.slice(open + 1, close);
            for (const match of body.matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)) {
                found.push({
                    file: path.basename(file),
                    property: match[1].toLowerCase(),
                    value: match[2].trim(),
                });
            }
            from = close + 1;
        }
    }
    return found;
}

test('the stylesheet tree is actually scanned', () => {
    assert.ok(sheets.length >= 15, `expected the owned stylesheet tree, found ${sheets.length} files`);
    assert.ok(transitions().length > 20);
    assert.ok(keyframeDeclarations().length > 20);
});

test('no transition animates a layout property', () => {
    const offenders = transitions().filter(({ file, value }) => {
        const allowed = ALLOWED_LAYOUT_TRANSITIONS.get(file) || new Set();
        const names = value.split(',').map((part) => part.trim().split(/\s+/)[0]);
        return names.some((name) => LAYOUT_PROPS.includes(name) && !allowed.has(name));
    });
    assert.deepEqual(offenders, [], 'layout properties cannot be tweened — use transform or opacity');
});

test('no keyframe animates a layout property', () => {
    const offenders = keyframeDeclarations().filter(({ property }) => LAYOUT_PROPS.includes(property));
    assert.deepEqual(offenders, [], 'keyframes may only animate compositor/paint properties');
});

test('the settings toggle uses a compositor transform for its travel', () => {
    const inputs = fs.readFileSync(new URL('../../src/css/components/inputs.css', import.meta.url), 'utf8');
    const slider = inputs.slice(inputs.indexOf('.toggle-slider::after'));
    const beforeChecked = slider.slice(0, slider.indexOf('.toggle input:checked + .toggle-slider::after'));
    const checked = slider.slice(slider.indexOf('.toggle input:checked + .toggle-slider::after'));
    assert.doesNotMatch(beforeChecked.slice(0, 900), /transition:[^;]*\bleft\b/);
    assert.match(checked.slice(0, 120), /transform:\s*translateX\(18px\)/);
    assert.doesNotMatch(checked.slice(0, 120), /\bleft:\s*21px/);
});
