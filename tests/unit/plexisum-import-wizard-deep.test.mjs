import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ items: [] }),
});

const {
    parseDelimited,
    detectColumnType,
    buildColumnProfiles,
    normalizeMapping,
    validateMapping,
    applyMapping,
    serializeDelimited,
    renderImportWizard,
} = await import('../../src/js/suite/apps/plexisum/workspace/io.js');

function fire(el, type) {
    el.dispatchEvent(new window.Event(type, { bubbles: true, cancelable: true }));
}

test('parseDelimited handles quoting, escaped quotes, embedded newlines and CRLF', () => {
    const rows = parseDelimited('\uFEFFname,note,qty\r\nA1,"hello, world",2\r\nA2,"line1\n""quoted""",3\r\n');
    assert.deepEqual(rows, [
        ['name', 'note', 'qty'],
        ['A1', 'hello, world', '2'],
        ['A2', 'line1\n"quoted"', '3'],
    ]);
});

test('serializeDelimited round-trips values containing delimiters and quotes', () => {
    const rows = [['a', 'b,c'], ['d"e', 'f\ng']];
    const text = serializeDelimited(rows);
    const parsed = parseDelimited(text);
    assert.deepEqual(parsed, [['a', 'b,c'], ['d"e', 'f\ng']]);
});

test('detectColumnType picks the dominant type and reports confidence', () => {
    assert.equal(detectColumnType(['1', '2.5', '-3', '4e2']).type, 'number');
    assert.equal(detectColumnType(['true', 'YES', 'n', 'false']).type, 'boolean');
    assert.equal(detectColumnType(['2024-01-31', '12/24/2024', '2025-06-01']).type, 'date');
    assert.equal(detectColumnType(['=A1+1', '=SUM(B:B)']).type, 'formula');
    assert.equal(detectColumnType(['alpha', 'beta']).type, 'text');
    const empty = detectColumnType(['', null]);
    assert.equal(empty.type, 'text');
    assert.equal(empty.confidence, 0);
    const mixed = detectColumnType(['10', 'abc']);
    assert.ok(mixed.confidence > 0 && mixed.confidence < 1);
});

test('buildColumnProfiles and normalizeMapping detect names and honour overrides', () => {
    const rows = [['Part', 'Qty', 'Active'], ['A-1', '12', 'yes'], ['B-2', '7', 'no']];
    const profiles = buildColumnProfiles(rows, { headerRow: true });
    assert.deepEqual(profiles.map((p) => p.header), ['Part', 'Qty', 'Active']);
    assert.equal(profiles[1].type, 'number');
    assert.equal(profiles[2].type, 'boolean');
    const mapping = normalizeMapping(rows, [null, { type: 'text', name: 'Count' }], true);
    assert.equal(mapping[0].type, 'text');
    assert.equal(mapping[1].type, 'text');
    assert.equal(mapping[1].name, 'Count');
    assert.equal(mapping[2].enabled, true);
});

test('validateMapping flags invalid values with actionable corrections', () => {
    const rows = [['Qty', 'When'], ['12', '2024-01-01'], ['oops', 'not-a-date'], ['3', '2025-02-02']];
    const mapping = [{ type: 'number' }, { type: 'date' }];
    const errors = validateMapping(rows, mapping, { headerRow: true });
    assert.equal(errors.length, 2);
    assert.deepEqual(errors.map((e) => [e.row, e.column]), [[2, 0], [2, 1]]);
    assert.equal(errors[0].severity, 'error');
    assert.equal(errors[0].correction, null);
    assert.match(errors[0].message, /not a number/);
});

test('applyMapping blanks bad cells, prefixes formulas and logs every correction', () => {
    const rows = [['Formula', 'Flag'], ['A1+1', 'true'], ['=B2', 'maybe']];
    const mapping = [{ type: 'formula' }, { type: 'boolean' }];
    const result = applyMapping(rows, mapping, { headerRow: true });
    assert.deepEqual(result.rows, [
        ['Formula', 'Flag'],
        ['=A1+1', true],
        ['=B2', ''],
    ]);
    const severities = result.corrections.map((c) => c.severity);
    assert.ok(severities.includes('info'), 'missing = is an informational correction');
    assert.ok(severities.includes('error'), 'bad boolean is an error correction');
    assert.deepEqual(result.headers, ['Formula', 'Flag']);
    // Source rows are never mutated.
    assert.equal(rows[1][0], 'A1+1');
});

test('applyMapping can disable a column and treat first row as data', () => {
    const rows = [['42', 'drop'], ['7', 'drop']];
    const result = applyMapping(rows, [{ type: 'number' }, { enabled: false }], { headerRow: false });
    assert.deepEqual(result.rows, [[42, ''], [7, '']]);
});

test('renderImportWizard shows detected types, preview and correctable errors', () => {
    const rows = [
        ['Item', 'Qty'],
        ['Widget', '10'],
        ['Gadget', 'nope'],
        ['Doohickey', '20'],
        ['Thing', '30'],
    ];
    let applied = null;
    const wizard = renderImportWizard({ rows, headerRow: true, onApply: (result) => { applied = result; } });
    assert.equal(wizard.getAttribute('role'), 'dialog');
    assert.equal(wizard.querySelectorAll('.piw-column-card').length, 2);
    const types = [...wizard.querySelectorAll('.piw-column-type')].map((s) => s.value);
    assert.deepEqual(types, ['text', 'number']);
    const errorItems = wizard.querySelectorAll('.piw-error-item');
    assert.equal(errorItems.length, 1);
    assert.match(errorItems[0].textContent, /not a number/);
    assert.ok(wizard.querySelector('.piw-preview-table td.is-error'), 'bad cell highlighted in preview');

    // Correcting the column to text removes the error and keeps the raw value.
    fire(wizard.querySelector('.piw-error-fix'), 'click');
    assert.equal(wizard.querySelectorAll('.piw-error-item').length, 0);

    // Applying returns normalized rows through the callback.
    fire(wizard.querySelector('.piw-apply'), 'click');
    assert.ok(applied, 'onApply fired');
    assert.equal(applied.rows[2][1], 'nope');
    assert.equal(document.querySelector('.plexisum-import-wizard'), null, 'wizard removed after apply');
});

test('renderImportWizard toggling header re-detects and cancelling removes the dialog', () => {
    const rows = [['1', '2'], ['3', '4']];
    let cancelled = false;
    const wizard = renderImportWizard({ rows, headerRow: true, onCancel: () => { cancelled = true; } });
    document.body.appendChild(wizard);
    const checkbox = wizard.querySelector('.piw-header-checkbox');
    assert.equal(checkbox.checked, true);
    checkbox.checked = false;
    fire(checkbox, 'change');
    assert.deepEqual([...wizard.querySelectorAll('.piw-column-type')].map((s) => s.value), ['number', 'number']);
    fire(wizard.querySelector('.piw-cancel'), 'click');
    assert.equal(cancelled, true);
    assert.equal(document.querySelector('.plexisum-import-wizard'), null);
});
