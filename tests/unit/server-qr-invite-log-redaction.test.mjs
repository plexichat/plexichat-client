// Regression: the live server Join QR scanner logged the raw scanned payload.
// That payload is an invite capability URL whose /invite/{code} path segment
// authorizes joining the server; echoing it to the browser console hands the
// token to any in-page script or extension (CWE-532). Scalar/string assertions
// only - no DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redactInviteCodeForLog } from '../../src/js/modules/servers/parts/invite-qr-log.js';

const CODE = 'InviteCapability7f3aQ';
const PAYLOAD = `https://chat.example/invite/${CODE}`;

test('invite capability code is masked in the log-safe view', () => {
    const safe = redactInviteCodeForLog(PAYLOAD);
    assert.equal(safe.includes(CODE), false, 'invite code leaked into console log');
    assert.match(safe, /\/invite\/\[REDACTED\]$/);
    assert.match(safe, /^https:\/\/chat\.example\//, 'non-secret structure preserved');
});

test('token-bearing query values are masked too', () => {
    const safe = redactInviteCodeForLog(`https://chat.example/invite/${CODE}?ticket=${CODE}&foo=1`);
    assert.equal(safe.includes(CODE), false, 'code or ticket leaked into console log');
    assert.match(safe, /[?&]ticket=\[REDACTED\]/);
    assert.match(safe, /foo=1/);
});

test('redaction does not mutate the original payload', () => {
    const original = PAYLOAD;
    const safe = redactInviteCodeForLog(original);
    assert.equal(original, PAYLOAD);
    assert.notEqual(safe, original);
    assert.equal(redactInviteCodeForLog(null), '');
});

test('both committed QR scanners log only the redacted payload', () => {
    for (const rel of [
        'src/js/modules/servers/parts/server-join-ui.js',
        'src/js/modules/servers/qr-scanner.js',
    ]) {
        const source = readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
        const offenders = [];
        source.split('\n').forEach((line, i) => {
            if (/^\s*\/\//.test(line)) return;
            if (/console\.(log|warn|error|debug)\s*\(/.test(line)
                && /Server QR Code detected/.test(line)
                && !/redactInviteCodeForLog\(data\)/.test(line)) {
                offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
            }
        });
        assert.deepEqual(offenders, [], `raw invite QR payload logged:\n${offenders.join('\n')}`);
    }
});
