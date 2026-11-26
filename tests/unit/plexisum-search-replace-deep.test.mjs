import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    buildMatcher,
    matchPositions,
    replaceText,
    findMatches,
    buildReplacePreview,
    planReplacements,
    renderSearchReplacePanel,
    installSearchReplace,
} = await import('../../src/js/suite/apps/plexisum/local-viewer/search-replace.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

function makeSheets() {
    return [
        {
            id: 's1', name: 'Alpha',
            cells: new Map([
                [0, { value_type: 'text', value: 'alpha beta' }],
                [1, { value_type: 'text', value: 'Beta gamma' }],
                [2, { value_type: 'number', value: 5 }],
            ]),
        },
        {
            id: 's2', name: 'Beta',
            cells: [
                { row: 0, column: 0, value_type: 'text', value: 'beta only' },
                { row: 1, column: 0, value_type: 'text', value: 'nothing' },
            ],
        },
    ];
}

test('buildMatcher reports empty queries and invalid regexes', () => {
    assert.match(buildMatcher({ text: '' }).error, /Enter text/);
    assert.match(buildMatcher({ text: '(', useRegex: true }).error, /Invalid regular expression/);
    const plain = buildMatcher({ text: 'cat' });
    assert.equal(plain.needle, 'cat');
    assert.equal(plain.matchCase, false);
    const regex = buildMatcher({ text: 'c.t', useRegex: true });
    assert.equal(regex.useRegex, true);
});

test('matchPositions honours case, whole-word and regex modes', () => {
    const plain = buildMatcher({ text: 'cat' });
    assert.equal(matchPositions('Cat cat scatter', plain).length, 3);
    const caseSensitive = buildMatcher({ text: 'cat', matchCase: true });
    assert.equal(matchPositions('Cat cat scatter', caseSensitive).length, 2);
    const whole = buildMatcher({ text: 'cat', wholeWord: true });
    assert.equal(matchPositions('cat Cat scatter cat', whole).length, 3);
    const regex = buildMatcher({ text: 'c.t', useRegex: true });
    assert.equal(matchPositions('cat cut cot c.t', regex).length, 4);
});

test('findMatches searches the selected scope and returns stable addresses', () => {
    const sheets = makeSheets();
    const query = buildMatcher({ text: 'beta' });
    const all = findMatches({ sheets, scope: 'all', query });
    assert.equal(all.length, 3);
    assert.deepEqual(all.map((m) => [m.sheetName, m.address]), [['Alpha', 'A1'], ['Alpha', 'B1'], ['Beta', 'A1']]);
    const active = findMatches({ sheets, scope: 'active', activeSheetId: 's1', query });
    assert.equal(active.length, 2);
    const oneSheet = findMatches({ sheets, scope: 's2', query });
    assert.equal(oneSheet.length, 1);
    assert.equal(oneSheet[0].sheetName, 'Beta');
});

test('findMatches still matches formula text, and regex errors yield no matches', () => {
    const sheets = [{ id: 's1', name: 'S', cells: new Map([[0, { value_type: 'formula', formula: 'SUM(A1:A9)' }]]) }];
    const query = buildMatcher({ text: 'SUM', matchCase: true });
    const matches = findMatches({ sheets, scope: 'all', query });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].value, '=SUM(A1:A9)');
    assert.deepEqual(findMatches({ sheets, scope: 'all', query: { error: 'bad' } }), []);
});

test('replaceText and planReplacements preserve whole-word and regex semantics', () => {
    const plain = buildMatcher({ text: 'cat' });
    assert.equal(replaceText('cat Cat scatter', 'dog', plain), 'dog dog sdogter');
    const whole = buildMatcher({ text: 'cat', wholeWord: true });
    assert.equal(replaceText('cat scatter', 'dog', whole), 'dog scatter');
    const regex = buildMatcher({ text: 'a+', useRegex: true });
    assert.equal(replaceText('caaaat', 'X', regex), 'cXt');
    const matches = findMatches({ sheets: makeSheets(), scope: 'all', query: buildMatcher({ text: 'beta' }) });
    const plan = planReplacements(matches, 'DELTA', buildMatcher({ text: 'beta' }));
    assert.equal(plan.length, 3);
    assert.ok(plan.every((write) => write.value_type === 'text'));
    assert.deepEqual(plan[0], { sheetId: 's1', row: 0, column: 0, value: 'alpha DELTA', value_type: 'text' });
});

test('buildReplacePreview returns before/after rows without mutating cells', () => {
    const sheets = makeSheets();
    const query = buildMatcher({ text: 'beta' });
    const matches = findMatches({ sheets, scope: 'all', query });
    const preview = buildReplacePreview(matches, 'X', query);
    assert.equal(preview.length, 3);
    assert.equal(preview[0].before, 'alpha beta');
    assert.equal(preview[0].after, 'alpha X');
    assert.equal(sheets[0].cells.get(0).value, 'alpha beta', 'source cells untouched');
});

test('renderSearchReplacePanel finds, previews and replaces through callbacks', () => {
    let found = null;
    let replaced = null;
    const panel = renderSearchReplacePanel({
        sheets: makeSheets(), activeSheetId: 's1',
        onFind: (options) => { found = options; },
        onReplace: (matches, replacement, options, mode) => { replaced = { matches, replacement, mode }; },
    });
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.ok(panel.querySelector('.psch-find'));
    assert.ok(panel.querySelector('.psch-scope'));
    assert.equal(panel.querySelector('.psch-scope').value, 'all');
    panel.querySelector('.psch-find').value = 'beta';
    click(panel.querySelector('.psch-find-btn'));
    assert.equal(found.text, 'beta');

    panel.querySelector('.psch-replace').value = 'X';
    const matches = findMatches({ sheets: makeSheets(), scope: 'all', query: buildMatcher({ text: 'beta' }) });
    panel.setMatches(matches, buildMatcher({ text: 'beta' }));
    assert.match(panel.querySelector('.psch-status').textContent, /3 matches/);
    assert.equal(panel.querySelectorAll('.psch-match-item').length, 3);
    assert.equal(panel.querySelectorAll('.psch-preview-table tbody tr').length, 3);
    assert.match(panel.querySelector('.psch-preview-table tbody tr td:last-child').textContent, /alpha X/);

    panel.querySelector('.psch-replace').value = 'X';
    click(panel.querySelector('.psch-replace-all'));
    assert.equal(replaced.replacement, 'X');
    assert.equal(replaced.mode.all, true);
    assert.equal(replaced.matches.length, 3);
});

test('installSearchReplace reads other sheets and writes replacements through the viewer API', () => {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    document.body.appendChild(root);
    const activeCells = new Map([[0 * 16384 + 0, { value_type: 'text', value: 'beta here' }]]);
    const otherCells = [{ row: 0, column: 0, value_type: 'text', value: 'beta there' }];
    const writes = [];
    const api = {
        commitCellEdit: (row, column, value) => writes.push({ sheet: 's1', row, column, value }),
        selectCell: () => {},
        loadSheet: () => {},
        updateDirtyUi: () => {},
    };
    const state = {
        sheets: [{ id: 's1', name: 'One' }, { id: 's2', name: 'Two' }],
        activeSheetId: 's1',
        cells: activeCells,
        dirty: false,
    };
    const handle = {
        getViewport: (sheetId) => ({ cells: String(sheetId) === 's2' ? otherCells : [] }),
        setCell: (sheetId, cell) => writes.push({ sheet: sheetId, ...cell }),
    };
    installSearchReplace({ state, handle, root, api });
    assert.equal(typeof api.openSearchReplace, 'function');
    api.openSearchReplace();
    const panel = root.querySelector('.plexisum-search-replace');
    assert.ok(panel);
    panel.querySelector('.psch-find').value = 'beta';
    click(panel.querySelector('.psch-find-btn'));
    assert.match(panel.querySelector('.psch-status').textContent, /2 matches/);

    panel.querySelector('.psch-replace').value = 'gamma';
    click(panel.querySelector('.psch-replace-all'));
    assert.equal(writes.length, 2);
    assert.deepEqual(writes.find((w) => w.sheet === 's1'), { sheet: 's1', row: 0, column: 0, value: 'gamma here' });
    assert.equal(writes.find((w) => w.sheet === 's2').value, 'gamma there');
    assert.equal(state.dirty, true);
});
