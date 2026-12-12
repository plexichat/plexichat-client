/**
 * The workspace grid's source, as one string, for the source-pin tests.
 *
 * `workspace/grid.js` was split into phase modules once it passed the 1000-line
 * gate: the sheet-tab strip, the conditional-format/filter helpers and the DOM
 * surface (a11y row tree, resize grips, drag selection, fill handle, keyboard
 * navigation) each install onto `api` from their own module. The behaviour is
 * unchanged and the pins below are the same ones they always were -- they just
 * have to read the file the code now lives in.
 *
 * Concatenating in install order keeps assertions that look for a call after a
 * definition working, and keeps the pin honest: the text still has to exist
 * somewhere in the workspace grid's own code.
 */

import fs from 'node:fs';

const PHASES = ['grid', 'grid-sheet-tabs', 'grid-conditional', 'grid-surface'];

export function workspaceGridSource() {
    return PHASES
        .map((name) => fs.readFileSync(
            new URL(`../../../src/js/suite/apps/plexisum/workspace/${name}.js`, import.meta.url),
            'utf8',
        ))
        .join('\n');
}
