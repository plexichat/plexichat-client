// Invariants for the client's cheap security lints. Each case drives the real
// script against an isolated fixture checkout so a formatting trick that hides
// a violation from the line scanner cannot silently regress.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPTS = {
    postmessage: path.join(REPO, 'scripts/check-postmessage-origin.mjs'),
    links: path.join(REPO, 'scripts/check-unsafe-links.mjs'),
};

/** Run a guard from a throwaway checkout containing one fixture module. */
function runGuard(name, source, t) {
    const root = mkdtempSync(path.join(tmpdir(), 'sec100-lint-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(path.join(root, 'src/js'), { recursive: true });
    writeFileSync(path.join(root, 'src/js/fixture.js'), source);
    const result = spawnSync(process.execPath, [SCRIPTS[name]], {
        cwd: root,
        encoding: 'utf8',
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

test('postMessage wildcard hidden behind a comment is rejected', (t) => {
    const { status, output } = runGuard('postmessage', `
        export function send(data) {
            window.postMessage(data, /* any origin */ "*");
        }
    `, t);
    assert.equal(status, 1, output);
    assert.match(output, /to any origin/);
});

test('postMessage wildcard with a trailing comment is rejected', (t) => {
    const { status, output } = runGuard('postmessage', `
        export function send(data) {
            parent.postMessage(data, "*" /* any origin */);
        }
    `, t);
    assert.equal(status, 1, output);
    assert.match(output, /to any origin/);
});

test('postMessage wildcard assembled from literals is rejected', (t) => {
    for (const target of ['"*" + ""', '("*" + ``)', '"" + \'*\'']) {
        const { status, output } = runGuard('postmessage', `
            export function send(data) {
                window.postMessage(data, ${target});
            }
        `, t);
        assert.equal(status, 1, `${target}: ${output}`);
        assert.match(output, /to any origin/);
    }
});

test('postMessage to a fixed origin still passes', (t) => {
    const { status, output } = runGuard('postmessage', `
        export function send(data) {
            window.postMessage(data, "https://trusted.example");
        }
    `, t);
    assert.equal(status, 0, output);
});

test('target=_blank is caught in every common attribute spelling', (t) => {
    const spellings = [
        'target="_blank"',
        "target='_blank'",
        'target=`_blank`',
        'target=_blank',
        'TARGET="_BLANK"',
        'target={"_blank"}',
    ];
    for (const attribute of spellings) {
        const { status, output } = runGuard('links',
            `export const html = \`<a ${attribute} href="https://x">x</a>\`;\n`, t);
        assert.equal(status, 1, `${attribute}: ${output}`);
        assert.match(output, /target="_blank" without rel/);
    }
});

test('target=_blank with noopener still passes and _blankish is not a target', (t) => {
    const safe = runGuard('links',
        'export const html = `<a target="_blank" rel="noopener noreferrer">x</a>`;\n', t);
    assert.equal(safe.status, 0, safe.output);

    const unrelated = runGuard('links',
        'export const html = `<a target="_blankish" href="https://x">x</a>`;\n', t);
    assert.equal(unrelated.status, 0, unrelated.output);
});
