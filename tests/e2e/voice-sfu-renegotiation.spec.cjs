// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

/**
 * A server-initiated SFU renegotiation, driven through the real client.
 *
 * The unit suite (``tests/unit/voice-sfu-renegotiation.test.mjs``) pins the
 * routing rules against a stubbed ``RTCPeerConnection``: it shows the frames go
 * to the right handler, but it cannot show that the browser's own stack accepts
 * the server's offer and emits a valid answer. That is what this spec adds.
 *
 * A genuine ``RTCPeerConnection`` in the page generates the offer the SFU would
 * send when it begins forwarding a track to an already-connected peer; the real
 * gateway dispatcher (``op 22``) routes it; and the answer is asserted to be the
 * connection's own negotiated local description, not a fixture. A reverse test
 * pins that an ordinary mesh peer's offer still travels the mesh path.
 */

const VOICE_CHANNEL = 'channel-1';
const SDP_OFFER_OPCODE = 22;
const SDP_ANSWER_OPCODE = 23;

/**
 * Build a real offer in the page, standing in for the SFU starting to forward
 * media (audio always, video optionally) to a connected peer.
 *
 * @returns {Promise<{type: string, sdp: string, mlines: number, mids: string[]}>}
 */
async function buildServerOffer(page, { video = true } = {}) {
    return page.evaluate(async ({ video }) => {
        const pc = new RTCPeerConnection();
        pc.addTransceiver('audio', { direction: 'sendonly' });
        if (video) pc.addTransceiver('video', { direction: 'sendonly' });
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sdp = offer.sdp;
        pc.close();
        return {
            type: offer.type,
            sdp,
            mlines: (sdp.match(/^m=/gm) || []).length,
            mids: (sdp.match(/^a=mid:\S*$/gm) || []).sort(),
        };
    }, { video });
}

/**
 * Boot the mocked app, pin the voice channel, and record the voice frames the
 * client sends. The harness replaces ``window.WebSocket`` with a no-op stub, so
 * ``_sendVoiceMessage`` would otherwise discard its payload at the socket.
 */
async function openVoiceSession(page, { channelId = VOICE_CHANNEL } = {}) {
    const { session } = await authenticateWithMocks(page);
    expect(session.status).toBe(200);
    await page.evaluate((channelId) => {
        const vm = window.VoiceManager;
        if (!vm) throw new Error('VoiceManager missing from the app bundle');
        vm.currentChannelId = channelId;
        const frames = [];
        window.__voiceFrames = frames;
        const original = vm._sendVoiceMessage;
        vm._sendVoiceMessage = function (opcode, data) {
            // Capture the session's own local description *at send time*: a
            // later renegotiation would overwrite it before the test compares
            // the two.
            const pc = vm._sfuSession;
            const localSdp = pc && pc.localDescription ? pc.localDescription.sdp : null;
            frames.push({ opcode, data, localSdp });
            return original.call(this, opcode, data);
        };
    }, channelId);
}

/** Deliver a VOICE_SDP_OFFER frame exactly as the gateway dispatcher would. */
async function deliverOffer(page, data) {
    await page.evaluate(({ op, data }) => {
        window.WebSocketManager.handleMessage({ op, d: data });
    }, { op: SDP_OFFER_OPCODE, data });
}

/** Wait for the nth answer and return every answer payload sent so far. */
async function waitForAnswers(page, count = 1) {
    await page.waitForFunction(
        ({ op, count }) => (window.__voiceFrames || []).filter((f) => f.opcode === op).length >= count,
        { op: SDP_ANSWER_OPCODE, count },
    );
    return page.evaluate(
        (op) => (window.__voiceFrames || []).filter((f) => f.opcode === op).map((f) => f.data),
        SDP_ANSWER_OPCODE,
    );
}

/** Snapshot the SFU peer connection's negotiation state. */
async function sfuState(page) {
    return page.evaluate(() => {
        const pc = window.VoiceManager._sfuSession;
        if (!pc) return null;
        const answer = (window.__voiceFrames || []).find((f) => f.opcode === 23);
        return {
            signalingState: pc.signalingState,
            remoteType: pc.remoteDescription && pc.remoteDescription.type,
            localType: pc.localDescription && pc.localDescription.type,
            answerMatchedLocalAtSend: Boolean(
                answer && answer.localSdp && answer.localSdp === answer.data.sdp,
            ),
            offersSent: (window.__voiceFrames || []).filter((f) => f.opcode === 22).length,
        };
    });
}

/** Abort an SDP assertion with the offending text for diagnosis. */
function showSdp(sdp) {
    return `SDP answer was:\n${String(sdp || '').split('\r\n').slice(0, 24).join('\r\n')}`;
}

test.describe('SFU-initiated renegotiation in a real browser', () => {
    test.beforeEach(async ({ browserName }) => {
        // Only Chromium is exercised: the assertion is about a live
        // RTCPeerConnection actually negotiating, which the mobile/WebKit
        // projects do not add coverage for but can flake on.
        test.skip(browserName !== 'chromium', 'real SDP negotiation is exercised on Chromium');
    });

    test('a server-initiated offer is answered on the client SFU session', async ({ page }) => {
        await openVoiceSession(page);
        const offer = await buildServerOffer(page);

        await deliverOffer(page, {
            channel_id: VOICE_CHANNEL,
            from_user_id: 'pw-user',
            renegotiation: true,
            type: offer.type,
            sdp: offer.sdp,
        });

        const [answer] = await waitForAnswers(page);
        expect(answer, 'the client sent no SDP answer').toBeTruthy();
        expect(answer.channel_id).toBe(VOICE_CHANNEL);

        const sdp = String(answer.sdp || '');
        const diagnosis = showSdp(sdp);
        expect(sdp.startsWith('v=0'), diagnosis).toBe(true);
        // A real answer comes from a live stack and so carries a DTLS
        // fingerprint; a fabricated one would not.
        expect(sdp, diagnosis).toMatch(/^a=fingerprint:sha-256 .+$/m);
        // It must answer the offer's m-lines one for one.
        expect((sdp.match(/^m=/gm) || []).length, diagnosis).toBe(offer.mlines);
        expect((sdp.match(/^a=mid:\S*$/gm) || []).sort(), diagnosis).toEqual(offer.mids);
        // The client only receives the forwarded media; it sends nothing here.
        expect(sdp, diagnosis).toMatch(/^a=recvonly$/m);

        const state = await sfuState(page);
        expect(state, 'no SFU session was created').not.toBeNull();
        expect(state.signalingState).toBe('stable');
        expect(state.remoteType).toBe('offer');
        expect(state.localType).toBe('answer');
        // The bytes sent were the connection's own negotiated answer at the
        // moment it was sent, not a fixture and not a stale copy.
        expect(state.answerMatchedLocalAtSend).toBe(true);
        // Answering the server's renegotiation must not itself open a new
        // negotiation: the client has nothing new to send.
        expect(state.offersSent, 'the client answered the server offer with an offer of its own').toBe(0);
    });

    test('a self-addressed offer is recognised without the renegotiation flag', async ({ page }) => {
        await openVoiceSession(page);
        const offer = await buildServerOffer(page, { video: false });

        await deliverOffer(page, {
            channel_id: VOICE_CHANNEL,
            from_user_id: 'pw-user',
            type: offer.type,
            sdp: offer.sdp,
        });

        const [answer] = await waitForAnswers(page);
        expect(answer).toBeTruthy();
        expect(answer.channel_id).toBe(VOICE_CHANNEL);
        expect((String(answer.sdp).match(/^m=/gm) || []).length).toBe(offer.mlines);
    });

    test('an offer arriving while the client has its own pending is answered after a rollback', async ({ page }) => {
        await openVoiceSession(page);

        // Put the client's own SFU session into "have-local-offer" first: the
        // glare case the rollback exists for.
        const before = await page.evaluate(async () => {
            const pc = window.VoiceManager._ensureSfuSession();
            pc.addTransceiver('audio', { direction: 'sendrecv' });
            await pc.setLocalDescription(await pc.createOffer());
            return pc.signalingState;
        });
        expect(before).toBe('have-local-offer');

        const offer = await buildServerOffer(page);
        await deliverOffer(page, {
            channel_id: VOICE_CHANNEL,
            renegotiation: true,
            type: offer.type,
            sdp: offer.sdp,
        });

        const [answer] = await waitForAnswers(page);
        expect(answer).toBeTruthy();

        const state = await sfuState(page);
        // Applying the server's offer while a local offer was pending is only
        // possible after a rollback: without one, setRemoteDescription throws
        // InvalidStateError, no answer goes out, and the remote description
        // stays null. The client may then legitimately re-offer (perfect
        // negotiation), so only the applied offer is asserted here.
        expect(state.remoteType).toBe('offer');
    });

    test('a mesh peer offer is still handled on the mesh path, not the SFU session', async ({ page }) => {
        await openVoiceSession(page);
        const offer = await buildServerOffer(page, { video: false });

        await deliverOffer(page, {
            channel_id: VOICE_CHANNEL,
            from_user_id: 'friend-1',
            type: offer.type,
            sdp: offer.sdp,
        });

        const [answer] = await waitForAnswers(page);
        expect(answer).toBeTruthy();
        // The mesh answer is addressed back to the peer...
        expect(answer.target_user_id).toBe('friend-1');
        // ...and the SFU session was not dragged into it.
        const sfu = await page.evaluate(() => ({
            hasSession: Boolean(window.VoiceManager._sfuSession),
            hasRemote: Boolean(
                window.VoiceManager._sfuSession && window.VoiceManager._sfuSession.remoteDescription,
            ),
        }));
        expect(sfu.hasSession).toBe(false);
        expect(sfu.hasRemote).toBe(false);
    });
});
