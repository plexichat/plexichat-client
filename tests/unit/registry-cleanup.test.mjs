/**
 * The registry retention policy, and the job that applies it.
 *
 * ``scripts/registry-cleanup.cjs`` is what ``docker:cleanup_old_images`` runs.
 * The job it replaces could not delete anything -- it listed images of its own
 * dind daemon, which never holds the ones the build job pushed -- so these
 * tests pin the two things that make this one a policy: which tags are
 * candidates (release tags only, never ``latest``) and which of them are kept.
 * The last cases drive the real script against a stub API, because the failure
 * mode worth guarding is not the sorting but a run that reports success while
 * deleting the wrong tags, or nothing at all.
 *
 * Run with: node --test tests/unit/registry-cleanup.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const require = createRequire(import.meta.url);
const { parseReleaseTag, selectStaleTags, parseArgs } = require('../../scripts/registry-cleanup.cjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'registry-cleanup.cjs');

test('a release tag parses into comparable numbers, and nothing else does', () => {
    assert.deepEqual(parseReleaseTag('a.1.0-117'), { major: 1, minor: 0, build: 117 });
    for (const name of ['latest', 'dev', 'a.1.0-build5', 'a.1.0', '1.0.0', 'a.1.0-117-extra']) {
        assert.equal(parseReleaseTag(name), null, `${name} is not a release tag`);
    }
});

test('the build number is compared as a number, not as a string', () => {
    // A string sort puts '117' before '9', which would delete the newest build
    // and keep the oldest.
    const stale = selectStaleTags(['a.1.0-9', 'a.1.0-117', 'a.1.0-100'], { keep: 1 });
    assert.deepEqual(stale, ['a.1.0-9', 'a.1.0-100'], 'the two oldest builds, oldest first');
});

test('a newer minor or major outranks a larger build number', () => {
    assert.deepEqual(
        selectStaleTags(['a.1.0-999', 'a.1.1-1', 'a.2.0-1'], { keep: 1 }),
        ['a.1.0-999', 'a.1.1-1'],
    );
});

test('only release tags are candidates, so latest and moving tags survive', () => {
    const stale = selectStaleTags(
        ['latest', 'dev', 'a.1.0-build5', 'a.1.0-1', 'a.1.0-2', 'a.1.0-3'],
        { keep: 1 },
    );
    assert.deepEqual(stale, ['a.1.0-1', 'a.1.0-2']);
});

test('a repository within its retention deletes nothing', () => {
    assert.deepEqual(selectStaleTags(['a.1.0-1', 'a.1.0-2'], { keep: 5 }), []);
    assert.deepEqual(selectStaleTags([], { keep: 5 }), []);
    assert.deepEqual(selectStaleTags(['latest'], { keep: 1 }), []);
});

test('the policy cannot be told to keep nothing', () => {
    assert.throws(() => parseArgs(['--path', 'p/nginx', '--keep', '0']), /positive integer/);
    assert.throws(() => parseArgs(['--path', 'p/nginx', '--keep', 'lots']), /positive integer/);
});

/**
 * A stub of the container-registry API, recording what the script asks of it.
 * @param {{repositories?: object[], tags?: string[], refuse?: string, token?: string}} plan
 */
async function startRegistry(plan = {}) {
    const token = plan.token || 'test-token';
    const repositories = plan.repositories ?? [{ id: 7, path: 'plexichat/plexichat-client/nginx' }];
    const tags = plan.tags ?? [];
    const calls = { deletes: [], unauthenticated: 0 };
    const server = createServer((request, response) => {
        if (request.headers['private-token'] !== token) {
            calls.unauthenticated += 1;
            response.writeHead(401, { 'content-type': 'application/json' });
            response.end('{}');
            return;
        }
        const url = new URL(request.url, 'http://127.0.0.1');
        if (request.method === 'GET' && url.pathname.endsWith('/registry/repositories')) {
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end(JSON.stringify(repositories));
            return;
        }
        const tagMatch = /\/registry\/repositories\/(\d+)\/tags$/.exec(url.pathname);
        if (request.method === 'GET' && tagMatch) {
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end(JSON.stringify(tags.map((name) => ({ name }))));
            return;
        }
        const deleteMatch = /\/registry\/repositories\/(\d+)\/tags\/(.+)$/.exec(url.pathname);
        if (request.method === 'DELETE' && deleteMatch) {
            const name = decodeURIComponent(deleteMatch[2]);
            if (plan.refuse === name) {
                response.writeHead(403, { 'content-type': 'application/json' });
                response.end('{}');
                return;
            }
            calls.deletes.push(name);
            response.writeHead(204);
            response.end();
            return;
        }
        response.writeHead(404);
        response.end();
    });
    await new Promise((done) => {
        server.listen(0, '127.0.0.1', () => done());
    });
    return {
        apiBase: `http://127.0.0.1:${server.address().port}/api/v4/projects/1`,
        token,
        calls,
        // ``close()`` alone waits for the fetch keep-alive sockets to go idle,
        // which is how a stub server turns into a hung test run.
        close: () => new Promise((done) => {
            server.closeAllConnections();
            server.close(() => done());
        }),
    };
}

/**
 * Run the script the way the job does, and report its exit status rather than
 * throwing on a non-zero one.
 *
 * Asynchronous on purpose: the stub API lives in this process, so a blocking
 * ``spawnSync`` would stop the event loop that has to answer the child's
 * requests and deadlock the very run under test. The timeout bounds a child
 * that hangs before it can be asserted about.
 */
async function runCleanup(args) {
    const options = { cwd: ROOT, encoding: 'utf8', timeout: 60000 };
    try {
        const { stdout, stderr } = await execFileAsync(process.execPath, [SCRIPT, ...args], options);
        return { status: 0, stdout, stderr };
    } catch (error) {
        return {
            status: typeof error.code === 'number' ? error.code : null,
            stdout: error.stdout || '',
            stderr: error.stderr || '',
        };
    }
}

test('the job deletes exactly the superseded release tags and no others', async (t) => {
    const registry = await startRegistry({
        tags: ['latest', 'a.1.0-5', 'a.1.0-6', 'a.1.0-7', 'a.1.0-8', 'a.1.0-build3'],
    });
    t.after(() => registry.close());

    const run = await runCleanup([
        '--api-base', registry.apiBase, '--token', registry.token,
        '--path', 'plexichat/plexichat-client/nginx', '--keep', '2',
    ]);

    assert.equal(run.status, 0, `expected a clean run:\n${run.stdout}\n${run.stderr}`);
    assert.deepEqual(registry.calls.deletes, ['a.1.0-5', 'a.1.0-6'], 'the oldest two, oldest first');
    assert.equal(registry.calls.unauthenticated, 0, 'every request carries the token header');
    assert.match(run.stdout, /deleted 2 tag\(s\)/);
});

test('nothing is sent when the repository is within its retention', async (t) => {
    const registry = await startRegistry({ tags: ['latest', 'a.1.0-8', 'a.1.0-7'] });
    t.after(() => registry.close());

    const run = await runCleanup([
        '--api-base', registry.apiBase, '--token', registry.token,
        '--path', 'plexichat/plexichat-client/nginx', '--keep', '5',
    ]);

    assert.equal(run.status, 0, `expected a clean run:\n${run.stdout}\n${run.stderr}`);
    assert.deepEqual(registry.calls.deletes, [], 'a policy that deleted nothing must send nothing');
    assert.match(run.stdout, /nothing to delete/);
});

test('--dry-run reports the policy without deleting', async (t) => {
    const registry = await startRegistry({ tags: ['a.1.0-1', 'a.1.0-2', 'a.1.0-3'] });
    t.after(() => registry.close());

    const run = await runCleanup([
        '--api-base', registry.apiBase, '--token', registry.token,
        '--path', 'plexichat/plexichat-client/nginx', '--keep', '1', '--dry-run',
    ]);

    assert.equal(run.status, 0, `expected a clean run:\n${run.stdout}\n${run.stderr}`);
    assert.deepEqual(registry.calls.deletes, []);
    assert.match(run.stdout, /would delete a\.1\.0-1/);
});

test('a repository the registry does not have is an error that names what it does have', async (t) => {
    const registry = await startRegistry({
        repositories: [{ id: 7, path: 'plexichat/plexichat-client/nginx' }],
    });
    t.after(() => registry.close());

    const run = await runCleanup([
        '--api-base', registry.apiBase, '--token', registry.token,
        '--path', 'plexichat/plexichat-client/web', '--keep', '2',
    ]);

    assert.equal(run.status, 2, `expected a refusal:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /no registry repository at 'plexichat\/plexichat-client\/web'/);
    assert.match(run.stderr, /plexichat\/plexichat-client\/nginx/, 'the message names the real path');
});

test('a refused delete fails the run and says what the token needs', async (t) => {
    const registry = await startRegistry({
        tags: ['a.1.0-1', 'a.1.0-2'],
        refuse: 'a.1.0-1',
    });
    t.after(() => registry.close());

    const run = await runCleanup([
        '--api-base', registry.apiBase, '--token', registry.token,
        '--path', 'plexichat/plexichat-client/nginx', '--keep', '1',
    ]);

    assert.equal(run.status, 1, `expected the refusal to fail the job:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /FAILED to delete a\.1\.0-1: 403/);
    assert.match(run.stderr, /REGISTRY_CLEANUP_TOKEN/);
    assert.match(run.stderr, /1 tag\(s\) could not be deleted/);
});
