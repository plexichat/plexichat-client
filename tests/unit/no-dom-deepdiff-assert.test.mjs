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

// Every equality API that compares operands and may inspect/diff them on
// failure. The negated deep-equality variants are just as dangerous as their
// positive counterparts: Node still builds the same operand message.
const DANGEROUS = new Set([
    'equal', 'notEqual', 'strictEqual', 'notStrictEqual', 'deepEqual', 'deepStrictEqual',
    'notDeepEqual', 'notDeepStrictEqual',
]);

// Expressions that definitely resolve to a DOM node/element (no scalar terminal).
// Node-returning methods (closest, cloneNode, getRootNode, live collections, …)
// belong here, not in SCALAR_END: a method that returns a node is not a scalar.
const NODE_EXPR = /(querySelector\s*\([^)]*\)|querySelectorAll\s*\([^)]*\)|\.getElementsByTagName\s*\([^)]*\)|\.getElementsByClassName\s*\([^)]*\)|\.closest\s*\([^)]*\)|\.cloneNode\s*\([^)]*\)|\.getRootNode\s*\([^)]*\)|\.importNode\s*\([^)]*\)|\.elementFromPoint\s*\([^)]*\)|\.item\s*\([^)]*\)|\.firstElementChild|\.lastElementChild|\.firstChild\b|\.lastChild\b|\.parentNode|\.parentElement|\.nextSibling|\.previousSibling|\.nextElementSibling|\.previousElementSibling|\bactiveElement\b|\.children\b(?!\s*\.\w)|\.childNodes\b(?!\s*\.\w)|\.attributes\b(?!\s*\.\w)|\.viewportContainer\b|document\s*\.\s*getElementById\s*\(|document\s*\.\s*createElement\s*\(|document\s*\.\s*body\b|document\s*\.\s*documentElement\b)/i;

// Calls that return a node/handle in this test suite (provenance for bare vars).
const NODE_CALL = /\b(indicator|findSurvivor|findByKey|ensureLiveRegion|getActiveDialog|menuButton)\s*\(/i;

// Operand endings that make it a scalar (safe to deep-diff).
// `.closest(...)` is deliberately absent: it returns an Element, so it is a
// node source. Attribute/property terminals stay here so legitimate
// `assert.equal(el.getAttribute(...), 'x')` assertions remain allowed.
const SCALAR_END = /(\.length|\.textContent|\.innerHTML|\.outerHTML|\.value|\.className|\.classList|\.id|\.tagName|\.nodeName|\.nodeType|\.disabled|\.checked|\.hidden|\.htmlFor|\.tabIndex|\.childElementCount|\.dataset(\.[\w-]+)?|\.style(\.[\w-]+|\.getPropertyValue\([^)]*\))?|\.getAttribute\([^)]*\)|\.hasAttribute\([^)]*\)|\.getPropertyValue\([^)]*\)|\.contains\([^)]*\)|\.matches\([^)]*\)|\.getBoundingClientRect\(\)|\.map\(|\.filter\(|\.flatMap\(|\.join\(|\.split\(|\.toString\(|\.trim\(|\.includes\(|\.startsWith\(|\.endsWith\(|\.indexOf\(|\.getItem\()/;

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

// Array/object literals are not automatically safe: a deep diff of `[node]`
// or `{ node }` serializes the contained nodes just like the bare node does.
// Keep them in the operand set and inspect their members instead.
function isContainerLiteral(a) {
    return (a.startsWith('[') && a.endsWith(']')) || (a.startsWith('{') && a.endsWith('}'));
}

// True when an operand (or anything nested inside it) can resolve to a node.
// Handles the whole-tree assertion shapes the old detector missed: wrapped
// nodes, spreads/live collections and parenthesized operands.
function containsNode(raw, vars) {
    const a = raw.trim().replace(/\s+/g, ' ');
    if (isContainerLiteral(a)) {
        return splitTop(a.slice(1, -1)).some((member) => {
            const colon = member.indexOf(':');
            return containsNode(colon === -1 ? member : member.slice(colon + 1), vars);
        });
    }
    if (a.startsWith('...')) return containsNode(a.slice(3), vars);
    const from = a.match(/^Array\.from\s*\(([\s\S]*)\)$/);
    if (from) return containsNode(from[1], vars);
    if (a.startsWith('(') && a.endsWith(')')) return containsNode(a.slice(1, -1), vars);
    // Indexing a collection proven to hold nodes yields a node.
    const indexed = a.match(/^([A-Za-z_$][\w$]*)\s*\[[^\]]+\]$/);
    if (indexed && vars.has(indexed[1])) return true;
    if (isScalarLiteral(a)) return false;
    if (SCALAR_END.test(a)) return false;
    return isNodeExpr(a) || NODE_CALL.test(a) || (isBareVar(a) && vars.has(a));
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
        // Scalar literals are irrelevant, but keep container literals so their
        // contents can be inspected for nodes.
        const args = splitTop(src.slice(m.index + m[0].length, i - 1));
        const operands = args.filter((a) => !isScalarLiteral(a) || isContainerLiteral(a));
        if (operands.length < 2) continue;
        const a = operands[0], b = operands[1];
        const strong = (x) => containsNode(x, vars);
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
        const window = new Window();
        const first = window.document.querySelector('div');
        const second = window.document.firstElementChild;
        assert.ok(first !== second, 'different nodes');
        assert.ok(first === second, 'same node');
        assert.equal(first.textContent, 'hello');
        assert.equal(first.childElementCount, 2);
        assert.equal(first.getAttribute('id'), second.getAttribute('id'));
        assert.equal(first.closest('div').getAttribute('id'), 'x');
        assert.equal(first.children.length, 0);
        assert.deepEqual(first.dataset, second.dataset);
        assert.deepEqual({ a: first.textContent }, { a: 'hello' });
        assert.deepEqual([1, 2], [1, 2]);
        assert.deepEqual([...ids].sort(), ['1']);
        assert.notDeepEqual(scoresA, scoresB);
    `;
    assert.deepEqual(scanSource(good), [], 'boolean/scalar/attribute assertions must not be flagged');
});

test('self-test: detector flags deep-diff/whole-tree blind-spot patterns', () => {
    // Static snippets only: never create happy-dom nodes or run the assertion.
    const bad = `
        import test from 'node:test';
        import { Window } from 'happy-dom';
        const window = new Window();
        const first = window.document.querySelector('div');
        const second = window.document.firstElementChild;
        const rows = window.document.querySelectorAll('tr');
        const cells = window.document.querySelectorAll('td');
        assert.notDeepEqual(first, second, 'negated deep equality');
        assert.notDeepStrictEqual(first, second, 'negated strict deep equality');
        assert.deepEqual([first], [second], 'array-wrapped nodes');
        assert.deepStrictEqual({ node: first }, { node: second }, 'object-wrapped nodes');
        assert.deepEqual([...first.children], [...second.children], 'spread node lists');
        assert.deepEqual(Array.from(first.childNodes), Array.from(second.childNodes), 'Array.from lists');
        assert.equal(first.closest('div'), second, 'closest returns a node');
        assert.equal(first.cloneNode(true), second, 'cloneNode returns a node');
        assert.deepEqual(first.children, second.children, 'bare child collections');
        assert.equal(first.getElementsByTagName('span'), second.getElementsByTagName('span'), 'live collections');
        assert.equal((first), (second), 'parenthesized operands');
        assert.deepEqual(rows[0], cells[0], 'indexed node collections');
    `;
    const findings = scanSource(bad);
    const want = [
        'notDeepEqual', 'notDeepStrictEqual', 'deepEqual', 'deepStrictEqual',
        'deepEqual', 'deepEqual', 'equal', 'equal', 'deepEqual', 'equal', 'equal',
        'deepEqual',
    ];
    assert.deepEqual(
        findings.map((f) => f.method),
        want,
        'every blind-spot assertion pattern must be flagged, in source order',
    );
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
