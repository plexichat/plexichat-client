// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum "Versions &
// snapshots", "Share workbook" and "Range permissions" in-app dialogs declare
// role="dialog" but their visible titles were plain <strong> elements with no
// heading semantics, and each dialog's accessible name came from a detached
// aria-label. Give each visible title a stable id + role=heading (level 2) and
// name its dialog from it via aria-labelledby. Scalar source assertions only --
// no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC_URL = new URL('../../src/js/suite/apps/plexisum/workspace/panels-sharing.js', import.meta.url);
const SRC = readFileSync(SRC_URL, 'utf8');

function functionBody(name) {
    const start = SRC.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `panels-sharing.js must define ${name}`);
    const ends = [
        SRC.indexOf('\n    async function ', start + 1),
        SRC.indexOf('\n    function ', start + 1),
    ].filter((i) => i >= 0);
    return SRC.slice(start, ends.length ? Math.min(...ends) : SRC.length);
}

const CASES = [
    ['openVersionsPanel', 'versionsTitleId', 'plexisum-versions-title-', 'Versions & snapshots', 'Workbook versions'],
    ['openSharePanel', 'sharePanelTitleId', 'plexisum-share-title-', 'Share workbook', 'Share workbook'],
    ['openRangePanel', 'rangeTitleId', 'plexisum-range-title-', 'Range permissions', 'Range permissions'],
];

for (const [fn, idVar, idPrefix, title, oldLabel] of CASES) {
    test(`${fn} dialog is named from its visible heading id`, () => {
        const body = functionBody(fn);
        assert.ok(body.includes("panel.setAttribute('role', 'dialog')"), 'dialog role kept');
        assert.ok(body.includes(`panel.setAttribute('aria-labelledby', ${idVar})`),
            'dialog must be named via aria-labelledby pointing at its visible heading');
        assert.equal(body.includes(`panel.setAttribute('aria-label', '${oldLabel}')`), false,
            'the detached aria-label must be removed');
        assert.ok(body.includes('<strong id="${' + idVar + '}" role="heading" aria-level="2">' + title + '</strong>'),
            'visible title must be a level-2 heading carrying the referenced id');
        assert.ok(body.includes('const ' + idVar + ' = `' + idPrefix + '${++sharingPanelTitleSeq}`;'),
            'heading id must be unique per dialog instance');
    });
}

test('sharing panels have a module-level id sequence so stacked dialogs never share an id', () => {
    assert.ok(SRC.includes('let sharingPanelTitleSeq = 0;'),
        'module-level id sequence must exist so stacked dialogs never share an id');
});
