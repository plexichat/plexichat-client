/**
 * The cross-engine probe has to run on a bare Python interpreter.
 *
 * The parity job installs python3 and the server checkout and nothing else, but
 * that checkout sits in a shared build directory where another project's
 * pipeline can leave a ``.venv`` behind -- one that exists and runs while
 * having none of the server's runtime dependencies. The probe used to import
 * the engine as ``src.core.suite.sum.formulas``, which executes
 * ``src/core/__init__.py`` and through it the database, auth and settings
 * modules, and therefore PyYAML: on such an interpreter the probe died with
 * ``ModuleNotFoundError: No module named 'yaml'`` and every cross-engine test
 * reported the interpreter's traceback instead of a semantic disagreement. It
 * now loads the engine directory directly (see the probe's docstring), so what
 * the engine answers must not depend on the interpreter's site-packages.
 *
 * ``python -S`` is the teeth of that: it drops site-packages, leaving the
 * standard library alone, and the run below must answer exactly what the
 * ordinary interpreter answers. Like the other cross-engine files it skips
 * when there is no server checkout and fails when one is required.
 *
 * Run with: node --test tests/unit/formula-probe-isolation.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SERVER } from './formula_server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROBE = join(HERE, 'cross_engine_probe.py');
const TABLE = join(HERE, 'data', 'formula-parity-cases.json');

// A spread of the engine's families rather than one trivial answer, so a probe
// that loaded something other than this engine would be caught by the
// comparison below.
const FORMULAS = [
    '1+1',
    'SUM(A1:A3)',
    'MID("hello",1.9,1.9)',
    'SUBSTITUTE("aaaa","a","b",2.5)',
    'NETWORKDAYS(DATE(2024,1,10),DATE(2024,1,1),DATE(2024,1,2))',
    'XLOOKUP(0,1,0,SUM(A1:A3))',
    'OFFSET(A1,0,0,1e9,1e9)',
];

/** Run one batch through the probe, with extra python flags when given. */
function probe(flags) {
    const completed = spawnSync(
        SERVER.requirePython(),
        [...flags, PROBE, TABLE, SERVER.requireRoot()],
        {
            input: JSON.stringify({ formulas: FORMULAS }),
            encoding: 'utf8',
            timeout: 120000,
        },
    );
    assert.equal(completed.status, 0, SERVER.probeFailure(completed));
    return JSON.parse(completed.stdout).results;
}

test('the probe answers with no site-packages', { skip: SERVER.probeSkip }, () => {
    const bare = probe(['-S']);

    // A probe that could not load the engine answers every formula with
    // ``throw``, which the comparison below would otherwise accept as two
    // identical failures.
    const throws = bare.filter((result) => result.kind === 'throw');
    assert.deepEqual(
        throws,
        [],
        `the bare interpreter could not evaluate the engine: ${JSON.stringify(throws)}`,
    );

    assert.deepEqual(bare, probe([]));
});
