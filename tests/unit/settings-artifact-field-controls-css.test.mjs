/**
 * Artifact-settings control alignment guard.
 *
 * The artifact settings sections share one `.setting-field` markup pattern:
 * a block label above a full-width, theme-coloured select. The shared CSS rule
 * was written when only Scribe and Script existed, so the selects later added
 * to Board, Sum and Stash were left at their browser-default intrinsic width —
 * narrow, misaligned controls sitting next to identical full-width siblings.
 * Their labels were likewise left inline rather than stacked.
 *
 * Reads the committed stylesheet/HTML as text: scalar/attribute assertions
 * only, no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const html = readFileSync(
    new URL('../../src/settings.html', import.meta.url),
    'utf8',
);

const SECTIONS = ['plexiscribe', 'plexiscript', 'whiteboard', 'plexisum', 'plexistash'];
const plainCss = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** First rule whose selector list contains `anchor`: prelude + block as scalars. */
function ruleFor(anchor) {
    const at = plainCss.indexOf(anchor);
    assert.notEqual(at, -1, `missing CSS rule anchored at ${anchor}`);
    const open = plainCss.indexOf('{', at);
    assert.notEqual(open, -1, `no declaration block for ${anchor}`);
    const close = plainCss.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for ${anchor}`);
    const prev = plainCss.lastIndexOf('}', open);
    return {
        prelude: plainCss.slice(prev + 1, open),
        block: plainCss.slice(open + 1, close),
    };
}

const selectRule = ruleFor('#plexiscribe-section select');
const labelRule = ruleFor('#plexiscribe-section .setting-field label');
const fieldRule = ruleFor('#plexiscribe-section .setting-field');

test('the newly covered artifact sections really render selects', () => {
    for (const section of ['whiteboard', 'plexisum', 'plexistash']) {
        const start = html.indexOf(`<section id="${section}-section"`);
        assert.notEqual(start, -1, `${section} settings section missing from settings.html`);
        const end = html.indexOf('</section>', start);
        assert.ok(end > start, `${section} section is not closed`);
        assert.match(html.slice(start, end), /<select\b/, `${section} renders a select`);
    }
});

test('the shared full-width themed select rule covers every artifact section', () => {
    for (const section of SECTIONS) {
        assert.match(
            selectRule.prelude,
            new RegExp(`#${section}-section\\s+select\\b`),
            `${section} select must get the shared full-width theming`,
        );
    }
    assert.match(selectRule.block, /width:\s*100%\s*;/, 'select width must stay full');
    assert.match(
        selectRule.block,
        /border:\s*1px solid var\(--text-muted\)\s*;/,
        'the edge must use the theme-aware field border token',
    );
    assert.match(
        selectRule.block,
        /background:\s*var\(--bg-primary\)\s*;/,
        'the fill must follow the active theme surface token',
    );
    assert.match(
        selectRule.block,
        /color:\s*var\(--text-primary\)\s*;/,
        'the ink must follow the active theme text token',
    );
    assert.doesNotMatch(
        selectRule.block,
        /#[0-9a-f]{3,8}\b/i,
        'no hardcoded dark-only palette may survive in the shared select rule',
    );
});

test('block labels and field spacing cover every artifact section', () => {
    for (const section of SECTIONS) {
        assert.match(
            labelRule.prelude,
            new RegExp(`#${section}-section\\s+\\.setting-field\\s+label\\b`),
            `${section} labels must stack above their controls`,
        );
        assert.match(
            fieldRule.prelude,
            new RegExp(`#${section}-section\\s+\\.setting-field\\b`),
            `${section} fields must keep the shared bottom spacing`,
        );
    }
    assert.match(labelRule.block, /display:\s*block\s*;/, 'labels must stay block-level');
    assert.match(fieldRule.block, /margin-bottom:\s*12px\s*;/, 'field spacing must stay');
});
