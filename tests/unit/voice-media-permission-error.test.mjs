/**
 * UX sweep: camera / screen-share permission failures in the voice flow.
 *
 * The screen-share toggle swallowed NotAllowedError as a silent user cancel,
 * the camera toggle showed a bare "Camera access denied" toast with no way to
 * recover, and neither path restored the toggle's pressed state. Both now go
 * through one reporter: an announced error with a recovery hint plus a real
 * (unpressed) toggle state.
 *
 * Plain stubs and scalar/attribute assertions only -- no happy-dom, no DOM
 * deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    voiceMediaErrorMessage,
    setVoiceTogglePressed,
    reportVoiceMediaFailure,
} from '../../src/js/voice/media-permission.js';

function toastStub() {
    const calls = [];
    return {
        calls,
        notify(message, type) { calls.push({ message, type }); },
    };
}

function buttonStub(initialPressed = true) {
    const attrs = Object.create(null);
    attrs['aria-pressed'] = String(initialPressed);
    const classes = new Set(initialPressed ? ['active'] : []);
    return {
        attrs,
        classes,
        getAttribute(key) {
            return Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null;
        },
        setAttribute(key, value) { attrs[key] = String(value); },
        classList: {
            toggle(name, force) {
                if (force) classes.add(name); else classes.delete(name);
                return Boolean(force);
            },
        },
    };
}

const connectionSource = readFileSync(
    new URL('../../src/js/voice/connection.js', import.meta.url), 'utf8',
);

test('denied devices produce an announced error with a recovery hint', () => {
    const cases = [
        ['camera', 'camera'],
        ['microphone', 'microphone'],
        ['screen share', 'screen sharing'],
    ];
    for (const [device, subject] of cases) {
        const message = voiceMediaErrorMessage(device, { name: 'NotAllowedError' });
        assert.match(message, /denied/i, `${device}: error is named as a denial`);
        assert.match(message, new RegExp(subject, 'i'), `${device}: names the device`);
        assert.match(message, /settings|browser|try again/i, `${device}: carries a recovery hint`);
    }
});

test('missing devices explain how to recover instead of failing silently', () => {
    assert.match(voiceMediaErrorMessage('camera', { name: 'NotFoundError' }), /connect a camera/i);
    assert.match(voiceMediaErrorMessage('microphone', { name: 'NotFoundError' }), /connect a microphone/i);
    assert.match(voiceMediaErrorMessage('screen share', { name: 'NotFoundError' }), /display connection/i);
    const fallback = voiceMediaErrorMessage('camera', { name: 'NotReadableError', message: 'busy' });
    assert.match(fallback, /permissions|browser/i);
    assert.match(fallback, /busy/, 'scalar detail is preserved for unknown errors');
});

test('denied screen share is reported and the toggle returns to unpressed', () => {
    const toast = toastStub();
    const btn = buttonStub(true);
    const message = reportVoiceMediaFailure(
        'screen share', { name: 'NotAllowedError' }, toast.notify, btn,
    );
    assert.equal(toast.calls.length, 1, 'failure is no longer silent');
    assert.equal(toast.calls[0].type, 'error', 'it is announced as an error');
    assert.equal(toast.calls[0].message, message, 'the announced text is the reported message');
    assert.match(message, /denied/i);
    assert.match(message, /try again/i, 'the announced error has a recovery hint');
    assert.equal(btn.getAttribute('aria-pressed'), 'false', 'pressed state returns to the true state');
    assert.equal(btn.classes.has('active'), false, 'visual active state is cleared too');
});

test('denied camera is reported with a hint and resets its toggle', () => {
    const toast = toastStub();
    const btn = buttonStub(true);
    reportVoiceMediaFailure('camera', { name: 'NotAllowedError' }, toast.notify, btn);
    assert.equal(toast.calls.length, 1);
    assert.match(toast.calls[0].message, /allow camera access/i);
    assert.equal(toast.calls[0].type, 'error');
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
    assert.equal(setVoiceTogglePressed(null, false), false, 'no button is a safe no-op');
});

test('both voice toggle catches route through the shared reporter', () => {
    assert.equal(connectionSource.includes("reportVoiceMediaFailure('camera', err,"), true,
        'camera failures are reported');
    assert.equal(connectionSource.includes("reportVoiceMediaFailure('screen share', err,"), true,
        'screen-share failures are reported');
    assert.equal(connectionSource.includes("window.showToast('Camera access denied', 'error')"), false,
        'bare camera error with no hint is gone');
    assert.equal(connectionSource.includes('// User cancelled - not an error'), false,
        'silent screen-share denial is gone');
});
