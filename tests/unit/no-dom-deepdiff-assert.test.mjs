// Permanent guard against the happy-dom swap-exhaustion class of bug.
//
// With happy-dom, an equality/deep-equality assertion whose operands are DOM
// objects makes Node recursively serialize the whole element graph while
// building the assertion message, growing ~100 MB/s until the host freezes.
// The safe form is a boolean assertion: `assert.ok(a === b, 'msg')`, which
// never inspects the operands.
//
// This test statically scans every client test source for the dangerous
// pattern. It also self-tests the detector so it cannot silently become a
// no-op (vacuous pass).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TESTS_ROOT = path.join(REPO_ROOT, 'tests');
const SELF = path.basename(fileURLToPath(import.meta.url));

const DANGEROUS = new Set([
    'equal', 'notEqual', 'strictEqual', 'notStrictEqual', 'deepEqual', 'deepStrictEqual',
]);

// Expressions that definitely resolve to a DOM node/element (no scalar terminal).
const NODE_EXPR = /(querySelector\s*\([^)]*\)|querySelectorAll\s*\([^)]*\)|\.firstElementChild|\.lastElementChild|\.firstChild\b|\.lastChild\b|\.parentNode|\.parentElement|\.nextSibling|\.previousSibling|\.nextElementSibling|\.previousElementSibling|\bactiveElement\b|\.children\s*\[|\.childNodes\s*\[|\.viewportContainer\b|document\s*\.\s*getElementById\s*\(|document\s*\.\s*createElement\s*\(|document\s*\.\s*body\b|document\s*\.\s*documentElement\b)/i;

// Calls that return a node/handle in this test suite (provenance for bare vars).
const NODE_CALL = /\b(indicator|findSurvivor|findByKey|ensureLiveRegion|getActiveDialog|menuButton)\s*\(/i;

// Operand endings that make it a scalar (safe to deep-diff).
const SCALAR_END = /(\.length|\.textContent|\.innerHTML|\.outerHTML|\.value|\.className|\.classList|\.id|\.tagName|\.nodeName|\.nodeType|\.disabled|\.checked|\.hidden|\.htmlFor|\.tabIndex|\.childElementCount|\.dataset(\.[\w-]+)?|\.style(\.[\w-]+|\.getPropertyValue\([^)]*\))?|\.getAttribute\([^)]*\)|\.hasAttribute\([^)]*\)|\.getPropertyValue\([^)]*\)|\.contains\([^)]*\)|\.matches\([^)]*\)|\.closest\([^)]*\)|\.getBoundingClientRect\(\)|\.map\(|\.filter\(|\.flatMap\(|\.join\(|\.split\(|\.toString\(|\.trim\(|\.includes\(|\.startsWith\(|\.endsWith\(|\.indexOf\(|\.getItem\()/;

function isScalarLiteral(a) {
    return /^['"`]/.test(a)
        || /^-?\d/.test(a)
        || /^(true|false|null|undefined|NaN|Infinity)\b/.test(a)
        || /^\[/.test(a) && !/querySelector/.test(a)
        || /^\{/.test(a);
}

function isNodeExpr(raw) {
    const a = raw.trim().replace(/\s+/g, ' ');
    if (isScalarLiteral(a)) return false;
    if (SCALAR_END.test(a)) return false;
    return NODE_EXPR.test(a);
}

// "definitely scalar" operand: cannot be a DOM object, so a diff cannot explode.
function definitelyScalar(raw) {
    const a = raw.trim();
    if (isScalarLiteral(a)) return true;
    if (SCALAR_END.test(a)) return true;
    if (/(===|!==|==|!=|\?\?|\|\||&&|\+|-(?![>\-])|\*|\/|%|>|<|\btypeof\b|\bJSON\.parse\b|\bparseFloat\b|\bparseInt\b|\bNumber\(|\bString\(|\bBoolean\(|\bMath\.)/.test(a)) return true;
    if (/^(stats|total|n|i|j|k|len|size|idx|index|ok|threw|changed|confirmed|accepted|active|disabled|value|result|html|markup|src|pub|resolved|first|second|before|after|warm|cold|hit|miss|clean|copy|reference|received|error|propagated|nav|canEdit|isConnected|calls?|reads?|hits?|peers|cycle|top|bottom)/i.test(a)) return true;
    return false;
}

function isBareVar(raw) {
    return /^[A-Za-z_$][\w$]*$/.test(raw.trim());
}

// Variables assigned a node-producing expression in the same source file.
function nodeVars(src) {
    const vars = new Set();
    const re = /\b(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g;
    let m;
    while ((m = re.exec(src))) {
        const rhs = m[2];
        if (isNodeExpr(rhs) || NODE_CALL.test(rhs)) {
            vars.add(m[1]);
        }
    }
    return vars;
}

function splitTop(s) {
    const args = [];
    let depth = 0, quote = null, start = 0;
    for (let i = 0; i < s.length; i += 1) {
        const c = s[i];
        if (quote) { if (c === '\\') { i += 1; continue; } if (c === quote) quote = null; continue; }
        if (`'"\``.includes(c)) { quote = c; continue; }
        if ('([{'.includes(c)) depth += 1;
        else if (')]}'.includes(c)) depth -= 1;
        else if (c === ',' && depth === 0) { args.push(s.slice(start, i).trim()); start = i + 1; }
    }
    args.push(s.slice(start).trim());
    return args.filter(Boolean);
}

// Pure detector: returns [{ line, method, text }] for dangerous assertions.
function scanSource(src) {
    const vars = nodeVars(src);
    const findings = [];
    const re = /\bassert\.(\w+)\s*\(/g;
    let m;
    while ((m = re.exec(src))) {
        if (!DANGEROUS.has(m[1])) continue;
        let i = m.index + m[0].length, depth = 1, quote = null;
        for (; i < src.length && depth > 0; i += 1) {
            const c = src[i];
            if (quote) { if (c === '\\') { i += 1; continue; } if (c === quote) quote = null; continue; }
            if (`'"\``.includes(c)) { quote = c; continue; }
            if (c === '(') depth += 1;
            else if (c === ')') depth -= 1;
        }
        const args = splitTop(src.slice(m.index + m[0].length, i - 1)).map((a) => a.trim());
        const operands = args.filter((a) => !isScalarLiteral(a));
        if (operands.length < 2) continue;
        const a = operands[0], b = operands[1];
        const strong = (x) => isNodeExpr(x)
            || NODE_CALL.test(x)
            || (isBareVar(x) && vars.has(x));
        const aStrong = strong(a), bStrong = strong(b);
        if (!aStrong && !bStrong) continue;
        // Two proven nodes are always dangerous. Only when exactly one side is
        // a proven node do we need to confirm the other side isn't a scalar.
        if (aStrong && bStrong) { /* flag */ }
        else {
            const other = aStrong ? b : a;
            if (definitelyScalar(other)) continue;
        }
        findings.push({
            line: src.slice(0, m.index).split('\n').length,
            method: m[1],
            text: src.slice(m.index, i).replace(/\s+/g, ' ').slice(0, 200),
        });
    }
    return findings;
}

function walk(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, out);
        else if (e.name.endsWith('.mjs')) out.push(p);
    }
    return out;
}

test('self-test: detector flags a known-bad DOM-node deep-diff assertion', () => {
    const bad = `
        import test from 'node:test';
        import { Window } from 'happy-dom';
        const window = new Window();
        const first = window.document.querySelector('div');
        const second = window.document.firstElementChild;
        assert.equal(first, second, 'same node');
    `;
    const findings = scanSource(bad);
    assert.ok(findings.length > 0, 'the detector must flag the synthetic bad snippet');
    assert.equal(findings[0].method, 'equal');
});

test('self-test: detector passes known-good boolean and scalar assertions', () => {
    const good = `
        import test from 'node:test';
        import { Window } from 'happy-dom';
        const first = window.document.querySelector('div');
        const second = window.document.firstElementChild;
        assert.ok(first !== second, 'different nodes');
        assert.ok(first === second, 'same node');
        assert.equal(first.textContent, 'hello');
        assert.equal(first.childElementCount, 2);
    `;
    assert.deepEqual(scanSource(good), [], 'boolean/scalar assertions must not be flagged');
});

test('no client test source contains a DOM-node deep-diff assertion', () => {
    const violations = [];
    for (const file of walk(TESTS_ROOT)) {
        if (path.basename(file) === SELF) continue; // self-test snippets live here
        const src = fs.readFileSync(file, 'utf8');
        if (!/happy-dom|Window\s*from/.test(src)) continue;
        for (const f of scanSource(src)) {
            violations.push(`${path.relative(REPO_ROOT, file)}:${f.line}: ${f.text}`);
        }
    }
    assert.deepEqual(violations, [], `dangerous DOM-node deep-diff assertions found:\n${violations.join('\n')}`);
});
