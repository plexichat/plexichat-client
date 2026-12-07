/**
 * Composer attachment preview: the file-size hint (`.file-size`) sits in the
 * `.file-info` strip next to the filename. The strip always has a 50%-black
 * backing, but the hint had no colour rule and inherited `--text-primary`,
 * which is near-black in the light theme — leaving the size unreadable on the
 * dark strip. It must use the same light ink as `.file-name` in every theme.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in features/messages.css`);
    return match[2];
}

test('composer attachment size hint uses light ink on the dark info strip', () => {
    const size = ruleBody(CSS, '.attachment-preview-item .file-size');
    assert.match(
        size,
        /color:\s*white\s*;/,
        'size hint must use the same light ink as the filename so it stays legible in light theme',
    );
});

test('dark info strip and filename light ink are preserved', () => {
    const info = ruleBody(CSS, '.file-info');
    assert.match(
        info,
        /background:\s*rgb\(\s*0,\s*0,\s*0,\s*0\.5\s*\)/,
        'the fixed dark backing is unchanged',
    );
    const name = ruleBody(CSS, '.file-name');
    assert.match(name, /color:\s*white\s*;/, 'filename light ink is unchanged');
});
