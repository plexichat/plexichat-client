/**
 * `.status-message` (utilities/helpers.css) declares `animation: fadeIn`,
 * but no `@keyframes fadeIn` existed anywhere in the committed cascade: the
 * declaration was a dead reference and login/status messages snapped into
 * place instead of fading in. The keyframe is now defined next to its only
 * consumer, animating opacity only so it stays on the compositor and the
 * global prefers-reduced-motion clamp in base/reset.css still collapses it.
 *
 * Scalar stylesheet-text assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

const HELPERS = read('../../src/css/utilities/helpers.css');
const RESET = read('../../src/css/base/reset.css');
const CSS_ROOT = fileURLToPath(new URL('../../src/css/', import.meta.url));

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

function ruleBody(source, literal) {
    const at = source.indexOf(literal);
    assert.notEqual(at, -1, `missing CSS rule starting with \`${literal}\``);
    return blockBody(source, at);
}

/** Every committed CSS file, recursively, for duplicate-name detection. */
function cssFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...cssFiles(full));
        else if (entry.name.endsWith('.css')) out.push(full);
    }
    return out;
}

const cleanHelpers = strip(HELPERS);

test('non-vacuity: status messages still request the fadeIn entrance', () => {
    const base = ruleBody(cleanHelpers, '.status-message {');
    assert.match(base, /animation:\s*fadeIn\s+0\.3s\s+ease-out\s*;/,
        'authored timing/easing must be preserved');
});

test('fadeIn keyframe is actually defined (the dead reference is fixed)', () => {
    const at = cleanHelpers.indexOf('@keyframes fadeIn');
    assert.notEqual(at, -1, 'no @keyframes fadeIn in the stylesheet');
    const frames = blockBody(cleanHelpers, at);
    assert.match(frames, /from\s*\{[^}]*opacity:\s*0\b/, 'from frame starts transparent');
    assert.match(frames, /to\s*\{[^}]*opacity:\s*1\b/, 'to frame ends opaque');
});

test('fadeIn is defined exactly once across the owned stylesheet tree', () => {
    const definitions = [];
    for (const file of cssFiles(CSS_ROOT)) {
        const text = strip(fs.readFileSync(file, 'utf8'));
        const re = /@keyframes\s+fadeIn\b/g;
        let match;
        while ((match = re.exec(text))) definitions.push(file);
    }
    assert.deepEqual(definitions, [path.join(CSS_ROOT, 'utilities', 'helpers.css')],
        'one canonical definition, colocated with the only consumer');
});

test('the new keyframe animates only opacity and adds no motion outside reduced-motion collapse', () => {
    const at = cleanHelpers.indexOf('@keyframes fadeIn');
    const frames = blockBody(cleanHelpers, at);
    assert.doesNotMatch(frames, /\b(?:transform|width|height|top|left|right|bottom|margin|padding|display)\s*:/,
        'opacity-only keeps the entrance compositor-friendly');
    assert.match(RESET, /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
        'global reduced-motion guard still present');
    assert.match(RESET, /animation-duration:\s*0\.01ms\s*!important/,
        'the new entrance still collapses under prefers-reduced-motion');
});
