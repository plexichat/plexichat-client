/**
 * Arity-table audit.
 *
 * ``arity.js`` moves the fixed-arity check ahead of argument evaluation; the
 * server engine mirrors it as ``_ARITY`` in ``_formula_core.py``. The two
 * tables have to stay in step, and every function that enforces an argument
 * count in its own body has to be covered by the table -- otherwise a
 * wrong-arity call with an error operand leaks the error instead of answering
 * #VALUE!, which is exactly the bug ``RSQ(1/0)`` used to be.
 *
 * Three things are pinned here:
 *
 * - every entry in the table names a function the engine actually registers,
 *   so a renamed or removed function cannot leave a stale entry behind;
 * - every function whose body carries an arity guard is either in the table or
 *   one of the documented self-checking branching forms;
 * - the server table is the client table minus the documented client-only
 *   names, with identical bounds on every shared name.
 *
 * Run with: node --test tests/unit/formula-arity.test.mjs
 * Set PLEXICHAT_SERVER_PATH when the two repositories are not siblings.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FUNCTION_ARITY } from '../../src/js/suite/apps/plexisum/formula-engine/arity.js';
import { LogicalFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/logical.js';
import { LookupFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/lookup.js';
import { AggregateFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/aggregate.js';
import { TextFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/text.js';
import { DateFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/date.js';
import { MathFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/math.js';
import { TrigFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/trig.js';
import { AdvancedFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/advanced.js';
import { InformationFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/information.js';
import { FinancialFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/financial.js';
import { StatisticalFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/statistical/index.js';
import { EngineeringFunctions } from '../../src/js/suite/apps/plexisum/formula-engine/functions/engineering.js';

const MODULES = [
    LogicalFunctions, LookupFunctions, AggregateFunctions, TextFunctions,
    DateFunctions, MathFunctions, TrigFunctions, AdvancedFunctions,
    InformationFunctions, FinancialFunctions, StatisticalFunctions,
    EngineeringFunctions,
];
const REGISTERED = new Map();
for (const functions of MODULES) {
    for (const [name, fn] of Object.entries(functions)) {
        if (typeof fn === 'function') REGISTERED.set(name, fn);
    }
}

// The branching forms read the raw argument nodes and enforce their own bounds
// (IF takes 2 or 3; IFS/SWITCH/CHOOSE take a variable list), so they stay out
// of the table on purpose and check themselves before evaluating anything.
const SELF_CHECKING = new Set(['IF', 'IFS', 'SWITCH', 'CHOOSE']);

// The arity guard this engine's function bodies use: an argument count
// compared to a literal, either straight off the evaluated list or through the
// ``count`` local the lazy forms read from the raw nodes.
const ARITY_GUARD = /(?:args|rawArgs)\.length\s*(?:[<>!=]=?|===|!==)\s*\d|\bcount\s*(?:[<>]=?)\s*\d/;

test('every table entry names a registered function', () => {
    const stale = Object.keys(FUNCTION_ARITY).filter((name) => !REGISTERED.has(name));
    assert.deepEqual(stale, [], 'arity.js names a function the engine does not register');
});

test('every in-body arity guard is tabled or self-checking', () => {
    const uncovered = [];
    for (const [name, fn] of REGISTERED) {
        if (FUNCTION_ARITY[name] || SELF_CHECKING.has(name)) continue;
        if (ARITY_GUARD.test(fn.toString())) uncovered.push(name);
    }
    assert.deepEqual(
        uncovered,
        [],
        'these functions enforce an argument count in their body but are not in '
        + 'arity.js: add the bounds to the table (and the server mirror in '
        + '_formula_core.py) or record the name as self-checking',
    );
});

// The documented names the server engine does not implement: it answers #NAME?
// for them, so they appear in the client table only and must never gain a
// server entry (which would turn a #NAME? into a #VALUE!).
const CLIENT_ONLY = new Set([
    'ANDARRAY', 'ARRAYFORMULA', 'CHOOSECOLS', 'CHOOSEROWS', 'DROP', 'EXPAND',
    'FILTER', 'GROWTH', 'HSTACK', 'INFO', 'ISOMITTED', 'LAMBDA', 'LET',
    'LINEST', 'LOGEST', 'ORARRAY', 'RANDARRAY', 'RANDBETWEEN', 'SEQUENCE',
    'SORT', 'TAKE', 'TOCOL', 'TOROW', 'TREND', 'UNIQUE', 'VSTACK',
    'WRAPCOLS', 'WRAPROWS',
]);

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER_CORE = join('src', 'core', 'suite', 'sum', '_formula_core.py');

/** The sibling server checkout, or the path PLEXICHAT_SERVER_PATH names. */
function serverCorePath() {
    const roots = [];
    if (process.env.PLEXICHAT_SERVER_PATH) roots.push(process.env.PLEXICHAT_SERVER_PATH);
    roots.push(join(HERE, '..', '..', '..', 'plexichat'));
    for (const root of roots) {
        const candidate = join(root, SERVER_CORE);
        if (existsSync(candidate)) return candidate;
    }
    return null;
}

/** Parse the server's ``_ARITY`` literal into a name -> [min, max, step] map. */
function parseServerArity(source) {
    const block = source.match(
        /_ARITY:\s*Dict\[str,\s*Tuple\[int,\s*Optional\[int\],\s*Optional\[int\]\]\]\s*=\s*\{([\s\S]*?)\n\}/,
    );
    assert.ok(block, 'could not find the _ARITY table in _formula_core.py');
    const table = new Map();
    for (const line of block[1].split('\n')) {
        const entry = line.match(
            /^\s*"([A-Z0-9.]+)":\s*\(\s*(\d+),\s*(None|\d+),\s*(None|\d+)\s*\),/,
        );
        if (!entry) continue;
        const [, name, min, max, step] = entry;
        table.set(name, [
            Number(min),
            max === 'None' ? Infinity : Number(max),
            step === 'None' ? undefined : Number(step),
        ]);
    }
    return table;
}

test('the server arity table mirrors the client table', (t) => {
    const path = serverCorePath();
    if (path === null) {
        t.skip('the server table lives in the plexichat checkout; set '
            + 'PLEXICHAT_SERVER_PATH when the two are not siblings');
        return;
    }
    const server = parseServerArity(readFileSync(path, 'utf8'));

    const serverOnly = [...server.keys()].filter((name) => !FUNCTION_ARITY[name]);
    assert.deepEqual(
        serverOnly,
        [],
        'the server has arity entries the client arity.js lacks; add them to both',
    );

    const mismatched = [];
    for (const [name, bounds] of server) {
        const ours = FUNCTION_ARITY[name];
        if (!ours) continue;
        const [min, max, step] = ours;
        if (min !== bounds[0] || max !== bounds[1] || step !== bounds[2]) {
            mismatched.push(`${name}: client ${JSON.stringify(ours)} server ${JSON.stringify(bounds)}`);
        }
    }
    assert.deepEqual(mismatched, [], 'the two arity tables disagree on these bounds');

    const clientOnly = [...Object.keys(FUNCTION_ARITY)]
        .filter((name) => !server.has(name))
        .sort();
    assert.deepEqual(
        clientOnly,
        [...CLIENT_ONLY].sort(),
        'the client-only arity entries changed; keep them in step with the '
        + 'server table and the READMEs',
    );
});
