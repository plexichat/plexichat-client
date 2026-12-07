/**
 * Column-mapping step shown before a CSV/XLSX import.
 *
 * CSV is fully rewritten client-side (skipped columns dropped, value types
 * normalised, delimiter canonicalised to comma) before it reaches the import
 * API. XLSX is a binary format whose cell types the server preserves, so its
 * dialog previews the workbook's real columns when the browser can inflate the
 * OOXML part and otherwise falls back to generic column labels; the mapping is
 * still surfaced so the user can review/cancel the import deliberately.
 */
import { createDialog } from './ui-dialog.js';

const DELIMITERS = [',', ';', '\t', '|'];

/** Split a single delimited line, honouring RFC-4180 quotes. */
function splitLine(line, delimiter) {
    const fields = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"') {
                if (line[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
            } else field += ch;
        } else if (ch === '"') {
            quoted = true;
        } else if (ch === delimiter) {
            fields.push(field);
            field = '';
        } else {
            field += ch;
        }
    }
    fields.push(field);
    return fields;
}

/** Split a delimited document into logical (quote-aware) lines. */
function splitRows(text) {
    const rows = [];
    let row = '';
    let quoted = false;
    const source = String(text ?? '').replace(/\r\n?/g, '\n');
    for (let i = 0; i < source.length; i += 1) {
        const ch = source[i];
        if (ch === '"') {
            // A quote toggles state unless it is a doubled quote inside a
            // quoted field, which the state machine handles on the next pass.
            if (quoted && source[i + 1] === '"') { row += '""'; i += 1; continue; }
            quoted = !quoted;
            row += ch;
        } else if (ch === '\n' && !quoted) {
            rows.push(row);
            row = '';
        } else {
            row += ch;
        }
    }
    if (row !== '' || rows.length === 0) rows.push(row);
    return rows;
}

/**
 * Detect the delimiter and split a delimited document into rows.
 * @param {string} text
 * @param {{maxRows?: number}} [options]
 * @returns {{delimiter: string, headers: string[], rows: string[][], rowCount: number}}
 */
export function parseDelimited(text, { maxRows = 6 } = {}) {
    const rawRows = splitRows(text);
    const firstLine = rawRows[0] || '';
    let delimiter = ',';
    let best = -1;
    for (const candidate of DELIMITERS) {
        const count = splitLine(firstLine, candidate).length - 1;
        if (count > best) { best = count; delimiter = candidate; }
    }
    const rows = rawRows.map((line) => splitLine(line, delimiter));
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    return {
        delimiter,
        headers: Array.from({ length: width }, (_, i) => rows[0]?.[i] ?? `Column ${i + 1}`),
        rows: rows.slice(0, Math.max(1, maxRows)).map((row) => (
            Array.from({ length: width }, (_, i) => row[i] ?? '')
        )),
        rowCount: rows.length,
    };
}

/** Coerce a source cell to the requested import type. */
export function normalizeValue(value, type) {
    const text = String(value ?? '');
    if (type === 'number') {
        const trimmed = text.trim();
        if (trimmed === '') return '';
        const number = Number(trimmed.replace(/,/g, ''));
        return Number.isFinite(number) ? String(number) : text;
    }
    if (type === 'date') {
        const trimmed = text.trim();
        if (!trimmed) return '';
        const date = new Date(trimmed);
        return Number.isNaN(date.getTime()) ? text : date.toISOString().slice(0, 10);
    }
    return text;
}

function csvField(value) {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Rewrite a delimited document using the chosen per-column mapping.
 * @param {string} text source content
 * @param {Array<{action?: string, type?: string, name?: string}>} mapping
 * @param {{includeHeader?: boolean, delimiter?: string}} [options]
 * @returns {string} canonical comma-delimited content
 */
export function transformDelimited(text, mapping, { includeHeader = true, delimiter } = {}) {
    const parsed = parseDelimited(text, { maxRows: Number.MAX_SAFE_INTEGER });
    const delim = delimiter || parsed.delimiter || ',';
    const rows = splitRows(text).map((line) => splitLine(line, delim));
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const plan = Array.from({ length: width }, (_, i) => ({
        action: mapping?.[i]?.action || 'import',
        type: mapping?.[i]?.type || 'auto',
        name: mapping?.[i]?.name,
    }));
    const kept = plan
        .map((column, index) => ({ ...column, index }))
        .filter((column) => column.action !== 'skip');
    if (!kept.length) return '';

    const output = [];
    rows.forEach((row, rowIndex) => {
        if (rowIndex === 0 && !includeHeader) return;
        const cells = kept.map((column) => {
            const raw = row[column.index] ?? '';
            if (rowIndex === 0 && column.name) return csvField(column.name);
            if (rowIndex === 0) return csvField(raw);
            return csvField(normalizeValue(raw, column.type));
        });
        output.push(cells.join(','));
    });
    return `${output.join('\n')}\n`;
}

const COLUMN_TYPES = [
    { value: 'auto', label: 'Import as-is' },
    { value: 'text', label: 'Text' },
    { value: 'number', label: 'Number' },
    { value: 'date', label: 'Date (YYYY-MM-DD)' },
];

function columnLabel(index) {
    let label = '';
    let n = index + 1;
    while (n > 0) {
        const rem = (n - 1) % 26;
        label = String.fromCharCode(65 + rem) + label;
        n = Math.floor((n - 1) / 26);
    }
    return label;
}

/**
 * Read the first worksheet of an XLSX buffer for a column preview. Uses the
 * browser's DecompressionStream; any failure returns generic labels so the
 * dialog stays usable in constrained environments.
 * @param {ArrayBuffer} buffer
 * @returns {Promise<{headers: string[], rows: string[][], source: string}>}
 */
export async function readXlsxPreview(buffer) {
    try {
        const bytes = new Uint8Array(buffer);
        const view = new DataView(buffer);
        const entries = new Map();
        // Local file headers: PK\x03\x04, name length @26, extra @28, data @30.
        for (let offset = 0; offset + 30 <= bytes.length; ) {
            if (view.getUint32(offset, true) !== 0x04034b50) break;
            const method = view.getUint16(offset + 8, true);
            const nameLength = view.getUint16(offset + 26, true);
            const extraLength = view.getUint16(offset + 28, true);
            const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
            const dataStart = offset + 30 + nameLength + extraLength;
            const compressedSize = view.getUint32(offset + 18, true);
            if (compressedSize && dataStart + compressedSize <= bytes.length) {
                entries.set(name, { bytes: bytes.subarray(dataStart, dataStart + compressedSize), method });
            }
            const next = dataStart + compressedSize;
            if (next <= offset) break;
            offset = next;
        }
        if (typeof DecompressionStream === 'undefined') throw new Error('no DecompressionStream');
        const inflate = async (name) => {
            const entry = entries.get(name);
            if (!entry) return '';
            if (entry.method === 0) return new TextDecoder().decode(entry.bytes);
            const stream = new Blob([entry.bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            return new TextDecoder().decode(await new Response(stream).arrayBuffer());
        };
        const sharedXml = await inflate('xl/sharedStrings.xml');
        const sheetXml = await inflate('xl/worksheets/sheet1.xml');
        if (!sheetXml) throw new Error('no first worksheet');
        const shared = Array.from(sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)).map((m) => (
            Array.from(m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((t) => t[1]).join('')
        ));
        const cellMap = new Map();
        for (const match of sheetXml.matchAll(/<c\b[^>]*\br="([A-Z]+)(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
            const col = match[1];
            let index = 0;
            for (const ch of col) index = index * 26 + (ch.charCodeAt(0) - 64);
            index -= 1;
            const isShared = /t="s"/.test(match[0]);
            const valueMatch = /<v>([\s\S]*?)<\/v>/.exec(match[3] || '');
            const raw = valueMatch ? valueMatch[1] : '';
            cellMap.set(`${match[2]}:${index}`, isShared ? (shared[Number(raw)] ?? raw) : raw);
        }
        const rowNumbers = Array.from(new Set(Array.from(cellMap.keys()).map((key) => Number(key.split(':')[0]))));
        const maxColumn = Math.max(0, ...Array.from(cellMap.keys()).map((key) => Number(key.split(':')[1])));
        const width = maxColumn + 1;
        const previewRows = rowNumbers.slice(0, 6).map((row) => (
            Array.from({ length: width }, (_, col) => cellMap.get(`${row}:${col}`) ?? '')
        ));
        return {
            headers: Array.from({ length: width }, (_, i) => (
                previewRows[0]?.[i] ? String(previewRows[0][i]).slice(0, 40) : columnLabel(i)
            )),
            rows: previewRows,
            source: 'xlsx',
        };
    } catch {
        return {
            headers: ['Column A', 'Column B', 'Column C', 'Column D'],
            rows: [],
            source: 'fallback',
        };
    }
}

/**
 * Open the mapping dialog.
 * @returns {Promise<{mapping: Array, includeHeader: boolean}|null>}
 */
export function openImportMappingDialog({
    doc,
    fileName = 'file',
    kind = 'csv',
    preview,
} = {}) {
    return new Promise((resolve) => {
        const docRef = doc || globalThis.document;
        const data = preview || { headers: [], rows: [], rowCount: 0 };
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            dialog.close();
            resolve(value);
        };
        const dialog = createDialog({
            doc: docRef,
            title: `Map columns — ${fileName}`,
            className: 'plexisum-import-dialog',
            onEscape: () => finish(null),
        });
        const intro = docRef.createElement('p');
        intro.className = 'plexisum-dialog-hint';
        intro.textContent = kind === 'xlsx'
            ? 'Review the columns found in this workbook. XLSX keeps its original cell types; you can cancel if this is the wrong file.'
            : 'Choose how each column should be imported. Skipped columns are removed from the imported sheet.';
        dialog.body.appendChild(intro);

        const headerToggle = docRef.createElement('label');
        headerToggle.className = 'plexisum-import-header-toggle';
        const checkbox = docRef.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = kind !== 'xlsx';
        checkbox.id = `plexisum-import-header-${Date.now()}`;
        headerToggle.append(checkbox, docRef.createTextNode(' First row contains column headers'));
        dialog.body.appendChild(headerToggle);

        const table = docRef.createElement('table');
        table.className = 'plexisum-mapping-table';
        const thead = docRef.createElement('thead');
        const headerRow = docRef.createElement('tr');
        for (const label of ['Source column', 'Preview', 'Import as']) {
            const th = docRef.createElement('th');
            th.scope = 'col';
            th.textContent = label;
            headerRow.appendChild(th);
        }
        thead.appendChild(headerRow);
        table.appendChild(thead);
        const tbody = docRef.createElement('tbody');

        data.headers.forEach((header, index) => {
            const tr = docRef.createElement('tr');
            const nameCell = docRef.createElement('td');
            nameCell.className = 'plexisum-mapping-name';
            nameCell.textContent = `${columnLabel(index)} · ${header || '(blank)'}`;

            const previewCell = docRef.createElement('td');
            previewCell.className = 'plexisum-mapping-preview';
            previewCell.textContent = data.rows.slice(0, 3)
                .map((row) => row[index]).filter((v) => v !== undefined && v !== '')
                .slice(0, 3).join('  ·  ') || '—';

            const actionCell = docRef.createElement('td');
            const select = docRef.createElement('select');
            select.setAttribute('aria-label', `Import setting for column ${columnLabel(index)}`);
            const options = [
                { value: 'import:auto', label: 'Include column' },
                ...COLUMN_TYPES.filter((t) => t.value !== 'auto')
                    .map((t) => ({ value: `import:${t.value}`, label: `As ${t.label}` })),
                { value: 'skip:skip', label: 'Skip column' },
            ];
            for (const option of options) {
                const el = docRef.createElement('option');
                el.value = option.value;
                el.textContent = option.label;
                select.appendChild(el);
            }
            if (index === 0) select.dataset.autofocus = 'true';
            actionCell.appendChild(select);
            tr.append(nameCell, previewCell, actionCell);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        dialog.body.appendChild(table);

        dialog.addButton('Cancel', { onClick: () => finish(null) });
        dialog.addButton('Import columns', {
            kind: 'primary',
            autofocus: data.headers.length === 0,
            onClick: () => {
                const mapping = Array.from(tbody.querySelectorAll('select')).map((select) => {
                    const [action, type] = select.value.split(':');
                    return { action, type };
                });
                finish({ mapping, includeHeader: checkbox.checked });
            },
        });
        dialog.open();
    });
}

export { columnLabel };
