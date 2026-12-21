import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    FORMULA_ERRORS,
    normalizeFormulaError,
    parseCellRef,
    columnLabelToIndex,
    findCauseRefs,
    explainFormulaError,
    renderErrorTooltip,
    attachFormulaErrorTooltips,
} = await import('../../src/js/suite/apps/plexisum/formula-engine/error-explain.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function hover(el) {
    el.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, cancelable: true }));
}

test('normalizeFormulaError accepts strings and error-shaped objects', () => {
    assert.equal(normalizeFormulaError('#REF!'), '#REF!');
    assert.equal(normalizeFormulaError('  #DIV/0!  '), '#DIV/0!');
    assert.equal(normalizeFormulaError({ error: '#VALUE!' }), '#VALUE!');
    assert.equal(normalizeFormulaError({ code: '#N/A' }), '#N/A');
    assert.equal(normalizeFormulaError('#not-an-error'), null);
    assert.equal(normalizeFormulaError(42), null);
});

test('parseCellRef and columnLabelToIndex understand absolute and sheet-qualified refs', () => {
    assert.equal(columnLabelToIndex('A'), 0);
    assert.equal(columnLabelToIndex('AA'), 26);
    assert.equal(columnLabelToIndex('ZZZ'), -1);
    assert.deepEqual(parseCellRef('$B$7'), { sheet: null, row: 6, column: 1, ref: '$B$7' });
    const sheetRef = parseCellRef("'Q3 Data'!C2");
    assert.equal(sheetRef.sheet, 'Q3 Data');
    assert.equal(sheetRef.row, 1);
    assert.equal(sheetRef.column, 2);
    assert.equal(parseCellRef('nope'), null);
});

test('explainFormulaError covers the three headline errors with causes and fixes', () => {
    for (const code of ['#REF!', '#VALUE!', '#DIV/0!']) {
        const explanation = explainFormulaError(code, { formula: '=A1/B1' });
        assert.equal(explanation.code, code);
        assert.equal(explanation.title, FORMULA_ERRORS[code].title);
        assert.ok(explanation.summary.length > 0);
        assert.ok(explanation.causes.length >= 2);
        assert.ok(explanation.fixes.length >= 2);
    }
    assert.equal(explainFormulaError('=A1+1'), null, 'non-error values produce no explanation');
});

test('findCauseRefs locates the broken reference for #REF!', () => {
    const refs = findCauseRefs('=SUM(A1:C3)+D5#REF!', '#REF!');
    assert.ok(refs.length >= 1);
    assert.ok(refs.some((ref) => ref.ref === 'D5' && ref.row === 4 && ref.column === 3));
    assert.ok(refs[0].reason.length > 0);
});

test('findCauseRefs identifies the divisor cell for #DIV/0!', () => {
    const refs = findCauseRefs('=A1/$B$2', '#DIV/0!');
    assert.equal(refs.length, 1);
    assert.equal(refs[0].ref, '$B$2');
    assert.equal(refs[0].row, 1);
    assert.equal(refs[0].column, 1);
    assert.match(refs[0].reason, /blank or zero/);
    const literal = findCauseRefs('=A1/0', '#DIV/0!');
    assert.equal(literal[0].ref, '0');
});

test('findCauseRefs narrows #VALUE! to referenced text cells', () => {
    const cells = new Map([['0:0', { value: 10, value_type: 'number' }], ['0:1', { value: 'abc', value_type: 'text' }]]);
    const refs = findCauseRefs('=A1+B1', '#VALUE!', { getCell: (r, c) => cells.get(`${r}:${c}`) });
    assert.equal(refs.length, 1, 'only the text cell is flagged');
    assert.equal(refs[0].ref, 'B1');
    assert.match(refs[0].reason, /contains text/);
});

test('renderErrorTooltip renders causes, fixes and jump-to-cause buttons', () => {
    const jumps = [];
    const tooltip = renderErrorTooltip({
        code: '#DIV/0!', title: 'Division by zero', summary: 'Divides by zero.',
        causes: ['Divisor is blank'], fixes: ['Use IFERROR'],
        causeRefs: [{ ref: 'B1', row: 0, column: 1, reason: 'Divisor is blank' }],
    }, { onJump: (cause) => jumps.push(cause) });
    assert.equal(tooltip.getAttribute('role'), 'tooltip');
    assert.equal(tooltip.querySelector('.pserr-code').textContent, '#DIV/0!');
    assert.equal(tooltip.querySelectorAll('.pserr-section li').length, 2);
    const jump = tooltip.querySelector('.pserr-jump');
    assert.equal(jump.dataset.ref, 'B1');
    click(jump);
    assert.equal(jumps.length, 1);
    assert.equal(jumps[0].ref, 'B1');
});

test('attachFormulaErrorTooltips shows a tooltip only for error cells and can jump', () => {
    document.body.innerHTML = '';
    const grid = document.createElement('div');
    const bad = document.createElement('div');
    bad.dataset.cell = '0';
    const good = document.createElement('div');
    good.dataset.cell = '1';
    grid.append(bad, good);
    document.body.appendChild(grid);
    const cells = new Map([
        [0, { value_type: 'formula', formula: 'A1/B1', computed: { error: '#DIV/0!' } }],
        [1, { value_type: 'number', value: 5 }],
    ]);
    const jumped = [];
    const dispose = attachFormulaErrorTooltips(grid, {
        cells,
        onJump: (cause) => jumped.push(cause.ref),
    });
    hover(bad);
    const tooltip = document.querySelector('.plexisum-formula-error-tooltip');
    assert.ok(tooltip, 'tooltip shown for the error cell');
    assert.match(tooltip.textContent, /Division by zero/);
    click(tooltip.querySelector('.pserr-jump'));
    assert.equal(jumped.length, 1);
    assert.equal(document.querySelector('.plexisum-formula-error-tooltip'), null, 'tooltip hidden after jump');

    hover(good);
    assert.equal(document.querySelector('.plexisum-formula-error-tooltip'), null, 'no tooltip for healthy cell');
    dispose();
});

// The formula-error tooltip is position:fixed at coordinates taken once from
// the cell's rect. Scrolling the grid moves the cell but not the bubble, and a
// wheel scroll fires no mouseout, so it stayed pinned over unrelated cells
// until Escape or a pointer move. The shared tooltip (ui/tooltip.js) and the
// tier-limits tooltip (members.js) carry the same regression tests.
function errorGrid() {
    document.body.innerHTML = '';
    const grid = document.createElement('div');
    const bad = document.createElement('div');
    bad.dataset.cell = '0';
    grid.appendChild(bad);
    document.body.appendChild(grid);
    const cells = new Map([[0, { value_type: 'formula', formula: 'A1/B1', computed: { error: '#DIV/0!' } }]]);
    return { grid, bad, cells };
}

test('a visible formula error tooltip is dismissed when the grid scrolls', () => {
    const { grid, bad, cells } = errorGrid();
    const dispose = attachFormulaErrorTooltips(grid, { cells });
    hover(bad);
    assert.ok(document.querySelector('.plexisum-formula-error-tooltip'), 'tooltip shown');

    grid.dispatchEvent(new window.Event('scroll'));
    assert.equal(document.querySelector('.plexisum-formula-error-tooltip'), null,
        'scroll removes the stale bubble');
    dispose();
});

test('scrolling inside the tooltip scrollport keeps the explanation open', () => {
    const { grid, bad, cells } = errorGrid();
    const dispose = attachFormulaErrorTooltips(grid, { cells });
    hover(bad);
    const tooltip = document.querySelector('.plexisum-formula-error-tooltip');
    assert.ok(tooltip);

    tooltip.dispatchEvent(new window.Event('scroll'));
        assert.equal(document.querySelector('.plexisum-formula-error-tooltip') === tooltip, true, 'reading the scrollable explanation does not dismiss it');
    dispose();
});

test('the scroll listener is detached when the tooltip hides', () => {
    const { grid, bad, cells } = errorGrid();
    let added = 0;
    let removed = 0;
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    window.addEventListener = (type, listener, options) => {
        if (type === 'scroll') added += 1;
        return add(type, listener, options);
    };
    window.removeEventListener = (type, listener, options) => {
        if (type === 'scroll') removed += 1;
        return remove(type, listener, options);
    };

    try {
        const dispose = attachFormulaErrorTooltips(grid, { cells });
        hover(bad);
        assert.equal(added, 1, 'one capture scroll listener while visible');
        grid.dispatchEvent(new window.Event('scroll'));
        assert.equal(removed, 1, 'the scroll listener is removed on dismissal');
        dispose();
    } finally {
        window.addEventListener = add;
        window.removeEventListener = remove;
    }
});
