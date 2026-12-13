/**
 * PlexiSum sheet-tab drag affordances.
 *
 * Workspace sheet tabs are drag-reorderable (grid.js sets `tab.draggable` and
 * wires dragstart/dragover/drop), yet the base tab rule only advertised
 * `cursor: pointer` and the dragged tab had no visual state at all - unlike
 * the PlexiScript file tabs and launcher cards, which dim the source and show
 * a grab/grabbing cursor. These are bounded CSS/JS text assertions (no DOM,
 * no deep object diffs - see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceGridSource } from './helpers/workspace-grid-source.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHEET_CSS = fs.readFileSync(path.join(ROOT, 'src/css/suite/plexisum.css'), 'utf8');
const UNIVER_CSS = fs.readFileSync(path.join(ROOT, 'src/css/suite/plexisum-univer.css'), 'utf8');
const GRID_JS = workspaceGridSource();

/** Declaration block of the exact `selector { ... }` rule (flat rules only). */
function rule(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`${escaped}\\s*\\{([^{}]*)\\}`, 'm').exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    return match[1];
}

test('workspace sheet tabs still opt into drag reordering', () => {
    assert.match(GRID_JS, /tab\.draggable = true;/,
        'grid.js must keep the sheet tabs draggable for this contract to apply');
});

test('drag-enabled sheet tabs advertise a grab cursor', () => {
    const body = rule(SHEET_CSS, ".plexisum-sheet-tab[draggable='true']");
    assert.match(body, /cursor:\s*grab\s*;/,
        'a draggable tab must show the grab affordance');
    assert.doesNotMatch(body, /cursor:\s*(move|none)\s*;/,
        'the drag affordance must not fall back to move or none');
});

test('pressing a drag-enabled tab shows the grabbing cursor', () => {
    const body = rule(SHEET_CSS, ".plexisum-sheet-tab[draggable='true']:active");
    assert.match(body, /cursor:\s*grabbing\s*;/);
});

test('click-only sheet tabs keep the pointer cursor', () => {
    const match = /\.plexisum-sheet-tab,\s*\.plexisum-sheet-add\s*\{([^{}]*)\}/m.exec(SHEET_CSS);
    assert.ok(match, 'missing the shared .plexisum-sheet-tab, .plexisum-sheet-add rule');
    assert.match(match[1], /cursor:\s*pointer\s*;/,
        'local-viewer tabs and the add button are not draggable and stay pointer');
});

test('the dragged tab gets a ghost state', () => {
    const body = rule(UNIVER_CSS, '.plexisum-sheet-tab.is-dragging');
    assert.match(body, /opacity:\s*0\.55\s*;/, 'the source tab dims while dragging');
    assert.match(body, /cursor:\s*grabbing\s*;/);
});

test('app JS adds and clears the is-dragging ghost state', () => {
    assert.match(GRID_JS, /tab\.classList\.add\('is-dragging'\)/,
        'dragstart must paint the source tab');
    assert.match(GRID_JS, /classList\.remove\('is-drop-target', 'is-dragging'\)/,
        'dragend must clear both drag states');
    assert.match(GRID_JS, /querySelectorAll\('\.plexisum-sheet-tab\.is-dragging'\)/,
        'drop must clear the ghost before the strip re-renders');
});

test('the sheet-tab dragover advertises a move, not a copy', () => {
    assert.match(GRID_JS, /dataTransfer\.dropEffect = 'move'/,
        'reordering is a move; the drop cursor must not claim a copy');
});

test('the colour-dot control keeps its pointer cue inside a grab tab', () => {
    const body = rule(UNIVER_CSS, '.plexisum-sheet-color');
    assert.match(body, /cursor:\s*pointer\s*;/,
        'the role=button colour dot must not inherit the tab grab cursor');
});

test('the existing drop indicator is preserved', () => {
    const body = rule(UNIVER_CSS, '.plexisum-sheet-tab.is-drop-target');
    assert.match(body, /outline:\s*2px dashed/);
});
