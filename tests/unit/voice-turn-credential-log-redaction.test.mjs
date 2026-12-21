// Regression: handleVoiceServerUpdate() logged the raw VOICE_SERVER_UPDATE
// gateway frame to the browser console. That frame carries the ICE/TURN list,
// whose entries include short-lived `username` / `credential` secrets minted
// for the session. Mirroring them to console hands the secret to any in-page
// script or extension (CWE-532). Scalar/string assertions only — no DOM diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redactVoiceCredentialsForLog } from '../../src/js/voice/ids.js';

const TURN_USER = 'turn-user-1A2b3C4d5E6f';
const TURN_CRED = 'turn-cred-9Z8y7X6w5V4u';

test('TURN username and credential are masked in the log-safe view', () => {
    const frame = {
        session_id: 'voice-session-1',
        ice_servers: [
            { urls: 'stun:stun.example.org:3478' },
            { urls: 'turn:turn.example.org:3478', username: TURN_USER, credential: TURN_CRED, credentialType: 'password' },
        ],
        peers: ['7', '8'],
    };
    const safe = redactVoiceCredentialsForLog(frame);
    const text = JSON.stringify(safe);
    assert.equal(text.includes(TURN_USER), false, 'TURN username leaked into log view');
    assert.equal(text.includes(TURN_CRED), false, 'TURN credential leaked into log view');
    assert.equal(safe.ice_servers[1].username, '[REDACTED]');
    assert.equal(safe.ice_servers[1].credential, '[REDACTED]');
    assert.equal(safe.ice_servers[1].credentialType, 'password', 'non-secret field preserved');
    assert.equal(safe.ice_servers[0].urls, 'stun:stun.example.org:3478');
    assert.equal(safe.session_id, 'voice-session-1');
    assert.deepEqual(safe.peers, ['7', '8']);
});

test('the original frame keeps real credentials for WebRTC (no in-place mutation)', () => {
    const frame = { ice_servers: [{ urls: 'turn:turn.example.org:3478', username: TURN_USER, credential: TURN_CRED }] };
    const safe = redactVoiceCredentialsForLog(frame);
    assert.notEqual(safe, frame);
    assert.equal(frame.ice_servers[0].credential, TURN_CRED);
    assert.equal(frame.ice_servers[0].username, TURN_USER);
});

test('handleVoiceServerUpdate never logs the raw gateway frame', () => {
    const source = readFileSync(new URL('../../src/js/voice/session.js', import.meta.url), 'utf8');
    const offenders = [];
    source.split('\n').forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return;
        if (/console\.(log|warn|error|debug)\s*\(/.test(line)
            && /\bdata\b/.test(line)
            && !/redactVoiceCredentialsForLog\(data\)/.test(line)) {
            offenders.push(`${i + 1}: ${line.trim()}`);
        }
    });
    assert.deepEqual(offenders, [], `raw voice gateway frame logged:\n${offenders.join('\n')}`);
});


test('TURN credentials embedded in ICE urls are masked in the log-safe view', () => {
    const URL_USER = 'turn-user-1A2b3C4d5E6f';
    const URL_CRED = 'turn-cred-9Z8y7X6w5V4u';
    const inline = 'turn:' + URL_USER + ':' + URL_CRED + '@turn.example.org:3478?transport=udp';
    const frame = { ice_servers: [{ urls: [inline, 'stun:stun.example.org:3478'] }] };
    const safe = redactVoiceCredentialsForLog(frame);
    const text = JSON.stringify(safe);
    assert.equal(text.includes(URL_USER), false, 'TURN username in urls leaked into log view');
    assert.equal(text.includes(URL_CRED), false, 'TURN credential in urls leaked into log view');
    assert.equal(safe.ice_servers[0].urls[0], 'turn:[REDACTED]@turn.example.org:3478?transport=udp');
    assert.equal(safe.ice_servers[0].urls[1], 'stun:stun.example.org:3478', 'non-secret URL preserved');
});

test('string urls with inline credentials are masked without mutating the frame', () => {
    const inline = 'turns:u:p@turn.example.org:5349';
    const frame = { ice_servers: [{ urls: inline }] };
    const safe = redactVoiceCredentialsForLog(frame);
    assert.equal(safe.ice_servers[0].urls, 'turns:[REDACTED]@turn.example.org:5349');
    assert.equal(frame.ice_servers[0].urls, inline, 'original frame untouched');
});

// RFC 3986 wants '@' in userinfo percent-encoded, but TURN URLs are assembled
// from operator config verbatim: an email-style TURN account
// (turn:alice@example.com:pw@host) or a password containing '@' carries a raw
// one. Masking only up to the FIRST '@' left the rest of the userinfo -- the
// password included -- visible in the log view.
test('a raw @ inside TURN userinfo leaves no credential in the log view', () => {
    const emailUser = 'turn:alice@example.com:s3cret-pw@turn.example.org:3478';
    const passwordAt = 'turns:user:p@ss@turn.example.org:5349';
    const frame = { ice_servers: [{ urls: [emailUser, passwordAt] }] };
    const safe = redactVoiceCredentialsForLog(frame);
    const text = JSON.stringify(safe);
    assert.equal(text.includes('s3cret-pw'), false, 'TURN password leaked after a raw @');
    assert.equal(text.includes('example.com'), false, 'TURN username leaked after a raw @');
    assert.equal(text.includes('ss@'), false, 'TURN password tail leaked after a raw @');
    assert.equal(safe.ice_servers[0].urls[0], 'turn:[REDACTED]@turn.example.org:3478');
    assert.equal(safe.ice_servers[0].urls[1], 'turns:[REDACTED]@turn.example.org:5349');
});

// The same VOICE_SERVER_UPDATE frame also carries a media-plane `token`
// (the backend's VoiceServerInfo mints it for the SFU). It is a bearer
// capability, so masking only the ICE credentials still echoed the voice
// session token to the console.
const VOICE_TOKEN = 'voice-media-token-4Qm7Lp2Xc9Vb';

test('the voice server bearer token is masked in the log-safe view', () => {
    const frame = {
        endpoint: 'wss://voice.example.org',
        token: VOICE_TOKEN,
        session_id: 'voice-session-1',
        ice_servers: [{ urls: 'stun:stun.example.org:3478' }],
    };
    const safe = redactVoiceCredentialsForLog(frame);
    assert.equal(JSON.stringify(safe).includes(VOICE_TOKEN), false, 'voice server token leaked into log view');
    assert.equal(safe.token, '[REDACTED]');
    assert.equal(safe.endpoint, 'wss://voice.example.org', 'non-secret field preserved');
    assert.equal(safe.session_id, 'voice-session-1');
    assert.equal(frame.token, VOICE_TOKEN, 'original frame untouched');
});
