// Usability/a11y regression: four dialog "Cancel" buttons carried
// aria-label="Close". The label overrode the visible text, so each dialog
// exposed two controls named "Close" (the header dismiss icon and Cancel) and
// voice-control users saying "Click Cancel" could not target the button
// (WCAG 2.5.3 Label in Name). A text button needs no name override: its
// content already names it. Assertions are scalar source checks -- no DOM
// construction or deep-diffing -- and must fail on the unfixed source.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(rel) {
    return readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

const FILES = [
    'src/js/features/forward.js',
    'src/js/features/profile.js',
    'src/js/features/reports.js',
    'src/js/features/thread.js',
];

/** Every text "Cancel" button in a file, with its attributes and position. */
function cancelButtons(src) {
    const out = [];
    const re = /<button\b([^>]*)>\s*Cancel\s*<\/button>/g;
    let match;
    while ((match = re.exec(src))) {
        out.push({ attrs: match[1], index: match.index });
    }
    return out;
}

for (const file of FILES) {
    test(`${file}: Cancel buttons keep their visible name`, () => {
        const src = read(file);
        const buttons = cancelButtons(src);
        assert.ok(buttons.length > 0, 'file still renders a Cancel action');
        for (const { attrs } of buttons) {
            const label = attrs.match(/aria-label\s*=\s*["']([^"']*)["']/)?.[1];
            if (label === undefined) continue; // name comes from content
            assert.match(
                label,
                /cancel/i,
                `aria-label ${JSON.stringify(label)} must contain the visible text "Cancel"`,
            );
        }
    });

    test(`${file}: icon-only dismiss controls stay named "Close"`, () => {
        const src = read(file);
        assert.match(
            src,
            /aria-label="Close"/,
            'the header dismiss icon keeps its accessible name',
        );
        for (const { attrs } of cancelButtons(src)) {
            assert.doesNotMatch(
                attrs,
                /aria-label\s*=\s*["']Close["']/,
                'Cancel must not duplicate the header dismiss name',
            );
        }
    });
}
