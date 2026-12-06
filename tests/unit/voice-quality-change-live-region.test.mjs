/**
 * A11y regression: voice connection-quality degradation used to be a colour
 * dot only. Mutating a dot's aria-label is silent to a screen reader that is
 * not focused on it, so nobody was told the call degraded and nothing cleared
 * a stale degraded message on recovery. Quality now mirrors into one polite
 * live region, written only on a level change (never per frame). All fakes are
 * plain stubs and every assertion is scalar/attribute based -- no happy-dom
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUiMethods } from '../../src/js/voice/ui.js';
import {
    createVoiceQualityAnnouncer,
    VOICE_QUALITY_MESSAGE,
    VOICE_QUALITY_LIVE_REGION_ID,
} from '../../src/js/voice/media-permission.js';

function regionStub() {
    const attrs = Object.create(null);
    return {
        textContent: '',
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        setAttribute(name, value) { attrs[name] = value; },
    };
}

function dotStub() {
    const attrs = Object.create(null);
    return {
        style: {},
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        setAttribute(name, value) { attrs[name] = value; },
    };
}

test('a degraded quality level is announced as text in a polite live region', () => {
    const region = regionStub();
    const announcer = createVoiceQualityAnnouncer(region);
    assert.equal(announcer.noteQuality('Poor'), true);
    assert.equal(region.textContent, VOICE_QUALITY_MESSAGE.Poor);
    assert.equal(region.textContent.indexOf('poor') !== -1, true, 'message is plain text');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
});

test('repeated frames at the same level never flood the live region', () => {
    const region = regionStub();
    const announcer = createVoiceQualityAnnouncer(region);
    assert.equal(announcer.noteQuality('Fair'), true);
    const first = region.textContent;
    for (let i = 0; i < 60; i += 1) {
        assert.equal(announcer.noteQuality('Fair'), false, 'steady frame wrote again');
    }
    assert.equal(region.textContent, first, 'steady frames changed the region');
});

test('a real level change replaces the message exactly once', () => {
    const region = regionStub();
    const announcer = createVoiceQualityAnnouncer(region);
    announcer.noteQuality('Poor');
    assert.equal(announcer.noteQuality('Poor'), false);
    assert.equal(announcer.noteQuality('Fair'), true);
    assert.equal(region.textContent, VOICE_QUALITY_MESSAGE.Fair);
    assert.equal(region.textContent.indexOf(VOICE_QUALITY_MESSAGE.Poor), -1);
});

test('recovery to Good and reset clear the degraded message', () => {
    const region = regionStub();
    const announcer = createVoiceQualityAnnouncer(region);
    announcer.noteQuality('Poor');
    assert.equal(region.textContent.length > 0, true);
    assert.equal(announcer.noteQuality('Good'), true);
    assert.equal(region.textContent, '');
    announcer.noteQuality('Fair');
    announcer.reset();
    assert.equal(region.textContent, '');
    assert.equal(announcer.noteQuality('Fair'), true, 'reset re-arms announcements');
});

test('the voice UI announces the worst tracked quality and clears on recovery', () => {
    const region = regionStub();
    const dot = dotStub();
    globalThis.document = {
        getElementById(id) { return id === VOICE_QUALITY_LIVE_REGION_ID ? region : null; },
        querySelector() { return dot; },
    };
    const vm = {
        ...createUiMethods(),
        _connectionQuality: new Map(),
        _sanitizePeerId(id) { return String(id); },
        _voiceQualityAnnouncer: createVoiceQualityAnnouncer(region),
        _voiceQualityAnnouncerRegion: region,
    };
    vm._connectionQuality.set('p1', { rtt: 20, packetLoss: 0, jitter: 1 });
    vm._connectionQuality.set('p2', { rtt: 200, packetLoss: 10, jitter: 1 });

    vm._updateParticipantQuality('p1');
    assert.equal(region.textContent, VOICE_QUALITY_MESSAGE.Poor,
        'the worst peer quality is announced, not the good peer being painted');

    // Repeated good-peer frames at a steady level must not clear or re-announce.
    for (let i = 0; i < 10; i += 1) vm._updateParticipantQuality('p1');
    assert.equal(region.textContent, VOICE_QUALITY_MESSAGE.Poor);

    // Recovery of every tracked peer clears the message.
    vm._connectionQuality.set('p2', { rtt: 20, packetLoss: 0, jitter: 1 });
    vm._updateParticipantQuality('p1');
    assert.equal(region.textContent, '');
});
