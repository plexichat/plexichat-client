/**
 * scripts/apt-cache.sh must not re-run the base-image upgrade on every
 * pipeline.
 *
 * ``apt_upgrade_install`` used to call ``apt-get update`` and ``apt-get
 * upgrade`` unconditionally, which is why the cache could not shorten
 * lint:pre-commit: the update fetches the index over the network whatever is
 * cached, and the upgrade re-unpacks the base image's pending packages
 * (perl-base over an identical perl-base), 40-50s of a 54s step, on every run.
 * The upgrade now runs only once the restored index is older than
 * APT_UPGRADE_MAX_AGE_HOURS (a day).
 *
 * ``apt-get`` is stubbed with a one-line script on PATH, so these assertions
 * are about the sequence of commands the helper would run, not about apt.
 *
 * GNU find is required -- ``-newermt`` is what the helper ages the index with
 * and busybox's find has no equivalent -- so this skips on the musl jobs, where
 * the helper never runs anyway.
 *
 * Run with: node --test tests/unit/apt-cache-upgrade-age.test.mjs
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HELPER = path.resolve(HERE, '..', '..', 'scripts', 'apt-cache.sh');

const probe = spawnSync('find', ['.', '-maxdepth', '0', '-newermt', '-1 hours'], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
});
const skip = probe.status === 0
    ? false
    : 'GNU find is unavailable (apt-cache.sh only runs in the Debian jobs)';

/**
 * Source the helper with apt-get stubbed and run apt_upgrade_install.
 *
 * @param {{ageHours: number|null, packages?: string[], env?: Record<string,string>}} options
 *        ``ageHours: null`` restores no index at all.
 * @returns {string[]} The argument list of each ``apt-get`` call, in order.
 */
function aptCalls(options) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apt-cache-age-'));
    const lists = path.join(dir, 'lists');
    const archives = path.join(dir, 'archives');
    const project = path.join(dir, 'project');
    const bin = path.join(dir, 'bin');
    for (const created of [lists, archives, project, bin]) fs.mkdirSync(created);

    if (options.ageHours !== null) {
        const index = path.join(
            lists,
            'mirror_debian_dists_bookworm_main_binary-amd64_Packages',
        );
        fs.writeFileSync(index, 'Package: zip\n');
        const when = new Date(Date.now() - options.ageHours * 60 * 60 * 1000);
        fs.utimesSync(index, when, when);
    }

    const log = path.join(dir, 'apt-get.log');
    fs.writeFileSync(
        path.join(bin, 'apt-get'),
        '#!/bin/sh\nprintf "apt-get %s\\n" "$*" >> "$APT_STUB_LOG"\n',
        { mode: 0o755 },
    );

    const script = [
        `. "${HELPER}"`,
        `APT_LISTS_DIR="${lists}"`,
        `APT_ARCHIVES_DIR="${archives}"`,
        `apt_upgrade_install ${(options.packages ?? ['zip']).join(' ')}`,
    ].join('\n');
    const env = {
        ...process.env,
        CI_PROJECT_DIR: project,
        APT_STUB_LOG: log,
        PATH: `${bin}:${process.env.PATH}`,
        ...(options.env ?? {}),
    };

    try {
        execFileSync('sh', ['-c', script], { env, stdio: 'pipe' });
        return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : [];
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** The subcommand of each stubbed call: ``apt-get update`` -> ``delete``-style. */
const commands = (calls) => calls.map((line) => line.split(' ')[1]);

test('a fresh cached index skips the update and the upgrade', { skip }, () => {
    const calls = aptCalls({ ageHours: 1 });
    assert.deepEqual(
        commands(calls),
        ['install'],
        'with an index under a day old the helper must install and nothing else',
    );
    assert.match(calls[0], /--no-install-recommends zip$/, 'the packages must still be installed');
});

test('a day-old cached index refreshes and upgrades before installing', { skip }, () => {
    assert.deepEqual(
        commands(aptCalls({ ageHours: 30 })),
        ['update', 'upgrade', 'install'],
        'past a day the helper must refresh the index, apply upgrades, then install',
    );
});

test('no cached index at all refreshes and upgrades', { skip }, () => {
    assert.deepEqual(
        commands(aptCalls({ ageHours: null })),
        ['update', 'upgrade', 'install'],
        'the first run of a cold cache has nothing to go on and must refresh',
    );
});

test('APT_UPGRADE_MAX_AGE_HOURS moves the window', { skip }, () => {
    // A one-hour index is past a half-hour window, so the refresh comes back:
    // the constant is a default, not a hard-coded schedule.
    assert.deepEqual(
        commands(aptCalls({ ageHours: 1, env: { APT_UPGRADE_MAX_AGE_HOURS: '0.5' } })),
        ['update', 'upgrade', 'install'],
    );
});
