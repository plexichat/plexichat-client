/**
 * PlexiStash drag overlay (`.plexistash-dropzone`) has a fixed dark
 * background rgb(8, 9, 14, 0.82) in every theme, but its label ink was
 * var(--text-primary, #fff), which resolves to oklch(15%) near-black in
 * the light theme (~1.0:1-1.6:1 on the overlay). The #fff fallback itself
 * clears AA (~12.3:1 even composited over a white page); the themed token
 * was the failure. The hint ink var(--text-muted) had the same defect
 * (oklch(45%) in light theme, ~1.6:1). Both inks must now be fixed light
 * tones that clear AA on the always-dark overlay in every theme.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/suite/plexistash.css', import.meta.url)),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in suite/plexistash.css`);
    return match[2];
}

test('dropzone overlay keeps its fixed dark background', () => {
    const overlay = ruleBody(CSS, '.plexistash-dropzone');
    assert.match(
        overlay,
        /background:\s*rgb\(\s*8,\s*9,\s*14,\s*0\.82\s*\)/,
        'the always-dark overlay backing is unchanged',
    );
});

test('dropzone label uses unconditional light ink, not the themed text token', () => {
    const inner = ruleBody(CSS, '.plexistash-dropzone-inner');
    assert.match(inner, /color:\s*#fff\s*;/, 'label ink is fixed white on the dark overlay');
    assert.doesNotMatch(
        inner,
        /--text-primary/,
        'label ink must not resolve through --text-primary (near-black in light theme)',
    );
});

test('dropzone hint uses a light muted ink that clears AA on the overlay', () => {
    const hint = ruleBody(CSS, '.plexistash-dropzone .plexistash-dropzone-hint');
    assert.match(
        hint,
        /color:\s*oklch\(\s*78%\s+0\s+0deg\s*\)\s*;/,
        'hint ink is the fixed light muted tone',
    );
    assert.doesNotMatch(
        hint,
        /--text-muted/,
        'hint ink must not resolve through --text-muted (oklch(45%) in light theme)',
    );
});
