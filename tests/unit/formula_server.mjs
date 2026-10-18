/**
 * Locating the PlexiSum server checkout, and the interpreter the cross-engine
 * probe runs under.
 *
 * The differential files beside this module compare the client engine with the
 * server engine, which lives in the separate ``plexichat`` repository, so they
 * can only run where that checkout and a usable Python both exist. Deciding
 * that is easy to get wrong in a way that reddens the pipeline for a reason
 * that has nothing to do with the engines, so two rules pin it down:
 *
 * - In CI the checkout is not part of this project. A runner reuses its build
 *   directory across jobs, so an earlier ``test:e2e`` leaves a ``../plexichat``
 *   tree behind, and comparing against whatever revision that happens to be is
 *   not a comparison worth making. CI therefore has to name the checkout with
 *   ``PLEXICHAT_SERVER_PATH``; the sibling directory is only guessed at
 *   locally.
 * - A checkout on its own is not enough, because the interpreter has to be able
 *   to run the probe. Deciding that with ``existsSync(root/.venv/bin/python)``
 *   is not enough either: on a runner with no usable Python the probe dies with
 *   ENOENT, and the assertion used to report that as the word ``undefined``.
 *   The interpreter is now run once before it is trusted, and both the checkout
 *   and the interpreter are named in the message when they are not there.
 *
 * The dedicated ``test:formula_parity`` job clones the server repository and
 * sets ``PLEXICHAT_REQUIRE_SERVER=1``. A required environment turns every
 * missing piece into a failure instead of a skip, so that job cannot pass by
 * quietly not comparing the engines at all.
 *
 * Run with: node --test tests/unit/*.test.mjs
 * Set PLEXICHAT_SERVER_PATH (and PLEXICHAT_PYTHON) when the two repositories
 * are not siblings.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The server module the probe imports; its presence identifies a checkout. */
const SERVER_ENTRY = join('src', 'core', 'suite', 'sum', 'formulas.py');

// A CI runner's sibling directory belongs to another job, not to this
// checkout, so it is never used there.
const IN_CI = Boolean(process.env.CI);

// A provisioning run must fail rather than skip: see the header.
const REQUIRED = ['1', 'true', 'yes'].includes(
    String(process.env.PLEXICHAT_REQUIRE_SERVER ?? '').toLowerCase(),
);

/**
 * The server checkout to compare against.
 * @returns {{root: string|null, problem: string|null}} The checkout, and why
 *     there is none when there is not.
 */
function locateRoot() {
    const configured = process.env.PLEXICHAT_SERVER_PATH;
    if (configured) {
        const root = resolve(configured);
        if (existsSync(join(root, SERVER_ENTRY))) return { root, problem: null };
        return {
            root: null,
            problem: `PLEXICHAT_SERVER_PATH names ${root}, which has no ${SERVER_ENTRY}`,
        };
    }
    if (IN_CI) {
        return {
            root: null,
            problem: 'CI has to name the server checkout with PLEXICHAT_SERVER_PATH: '
                + "the sibling directory is another job's build directory, not this "
                + "project's checkout",
        };
    }
    const sibling = resolve(HERE, '..', '..', '..', 'plexichat');
    if (existsSync(join(sibling, SERVER_ENTRY))) return { root: sibling, problem: null };
    return {
        root: null,
        problem: `there is no plexichat checkout at ${sibling}; set `
            + 'PLEXICHAT_SERVER_PATH when the two repositories are not siblings',
    };
}

/** Whether an interpreter can be started at all. */
function runs(candidate) {
    const version = spawnSync(candidate, ['-c', 'import sys'], {
        encoding: 'utf8',
        timeout: 60000,
    });
    return version.status === 0;
}

/**
 * An interpreter that can run the probe.
 * @param {string} root - The server checkout.
 * @returns {{python: string|null, problem: string|null}} The interpreter, and
 *     why there is none when there is not.
 */
function locatePython(root) {
    const configured = process.env.PLEXICHAT_PYTHON;
    if (configured) {
        // An explicitly named interpreter that does not run is a
        // misconfiguration, not a reason to quietly run a different one.
        return runs(configured)
            ? { python: configured, problem: null }
            : { python: null, problem: `PLEXICHAT_PYTHON names ${configured}, which cannot be run` };
    }
    // The checkout's own venv first -- that is the interpreter the server is
    // developed against -- then the names on PATH. A venv that runs is enough
    // even when it has none of the server's runtime dependencies: the probe
    // loads the engine directory directly and imports only the standard
    // library (see its docstring and formula-probe-isolation.test.mjs), so a
    // bare python3 is just as usable when there is no venv at all.
    const candidates = [
        join(root, '.venv', 'bin', 'python'),
        join(root, '.venv', 'Scripts', 'python.exe'),
        'python3',
        'python',
    ].filter((candidate) => !candidate.startsWith(root) || existsSync(candidate));
    for (const candidate of candidates) {
        if (runs(candidate)) return { python: candidate, problem: null };
    }
    return {
        python: null,
        problem: `none of these interpreters could be run: ${candidates.join(', ')}`,
    };
}

const located = locateRoot();
const interpreter = located.root === null
    ? { python: null, problem: null }
    : locatePython(located.root);

// The first thing that stops the probe from running, if anything does.
const probeProblem = located.problem ?? interpreter.problem;

/**
 * Turn a missing environment into a skip reason, except where the environment
 * is required -- there the test body runs and its require* call reports the
 * problem instead.
 * @param {string|null} problem - What is missing, or null when nothing is.
 * @returns {string|false} A reason for `{ skip }`, or false to run the test.
 */
function skipReason(problem) {
    if (problem === null || REQUIRED) return false;
    return problem;
}

export const SERVER = {
    /** The server checkout, or null when there is none to use. */
    root: located.root,

    /** The interpreter that runs the probe, or null when none could be run. */
    python: interpreter.python,

    /**
     * `{ skip: SERVER.checkoutSkip }` for a test that only reads files from the
     * checkout, `{ skip: SERVER.probeSkip }` for one that runs the probe. Both
     * are false under PLEXICHAT_REQUIRE_SERVER, where the require* call in the
     * test body is what reports the missing piece.
     */
    checkoutSkip: skipReason(located.problem),
    probeSkip: skipReason(probeProblem),

    /**
     * The server checkout, for a test that reads from it.
     * @returns {string} An absolute path.
     */
    requireRoot() {
        if (located.root === null) throw new Error(located.problem);
        return located.root;
    },

    /**
     * The interpreter that runs the cross-engine probe.
     * @returns {string} A path or a name on PATH.
     */
    requirePython() {
        if (interpreter.python === null) throw new Error(probeProblem);
        return interpreter.python;
    },

    /**
     * Why a probe process did not answer, for the assertion on its status.
     * ``spawnSync`` reports a process it could not start with ``status: null``
     * and no output at all, which used to reach the assertion as the word
     * "undefined" and name neither the probe nor the interpreter.
     * @param {import('node:child_process').SpawnSyncReturns<string>} completed
     * @returns {string} A description of the failure.
     */
    probeFailure(completed) {
        if (completed.error) {
            return `the server probe could not be started with ${interpreter.python}: `
                + (completed.error.code ?? completed.error.message);
        }
        if (completed.signal) {
            return `the server probe was killed by ${completed.signal}`;
        }
        return 'the server probe failed:\n' + (completed.stderr || completed.stdout);
    },
};
