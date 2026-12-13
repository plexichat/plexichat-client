import { } from '../app/init.js';
import { readStorage } from '../storage.js';
import { fetchIceConfig } from './ice-fetch.js';
import { reportVoiceMediaFailure } from './media-permission.js';
// Voice state and the method groups merged onto VoiceManager by voice.js.
// Peer connections and the SFU session.

// Signalling frames are fed straight into RTCSessionDescription. A frame with
// an arbitrary `type` or an unbounded `sdp` string used to reach WebRTC
// unchecked; reject anything that is not a real SDP of a sane size.
const VOICE_SDP_TYPES = new Set(['offer', 'answer', 'pranswer', 'rollback']);
const MAX_VOICE_SDP_LENGTH = 256 * 1024;
function isValidVoiceSdp(data, expectedType) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const type = data.type || expectedType;
    // The declared type must agree with the opcode that delivered the frame.
    // Checking only that `type` is *some* known SDP value let a VOICE_SDP_ANSWER
    // carrying `type: 'offer'` (or a provisional/rollback type) through, where
    // it was applied with the wrong type and confused WebRTC's negotiation
    // state machine. A missing/falsy type still defaults to the expected one.
    if (type !== expectedType || !VOICE_SDP_TYPES.has(type)) return false;
    if (typeof data.sdp !== 'string' || data.sdp.length === 0 || data.sdp.length > MAX_VOICE_SDP_LENGTH) {
        return false;
    }
    return true;
}

// ICE candidates are another server-controlled frame. An unbounded candidate
// string or a malformed sdpMid / sdpMLineIndex used to be passed straight into
// RTCIceCandidate. Validate the shape and sizes before WebRTC sees it.
const MAX_VOICE_ICE_CANDIDATE_LENGTH = 4096;
const MAX_VOICE_SDP_MID_LENGTH = 128;
function isValidVoiceIceCandidate(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    if (typeof data.candidate !== 'string' || data.candidate.length > MAX_VOICE_ICE_CANDIDATE_LENGTH) return false;
    if (data.sdp_mid != null && (typeof data.sdp_mid !== 'string' || data.sdp_mid.length > MAX_VOICE_SDP_MID_LENGTH)) return false;
    if (data.sdp_mline_index != null && (!Number.isInteger(data.sdp_mline_index) || data.sdp_mline_index < 0 || data.sdp_mline_index > 256)) return false;
    return true;
}

// A signalling frame addressed to a channel we are not in must not open a peer
// connection. Normal frames always carry channel_id, so a mismatch means a
// stale or hostile frame; frames without the field keep their legacy behaviour.
function isFrameForCurrentChannel(vm, data) {
    if (data && data.channel_id != null &&
        String(data.channel_id) !== String(vm.currentChannelId)) return false;
    return true;
}

export function createConnectionMethods() {
    return {
_getAudioConstraints() {
       const mic = readStorage('plexichat-voice-mic', '');
       return {
         deviceId: mic ? { exact: mic } : undefined,
         echoCancellation: readStorage('plexichat-echo-cancellation', 'true') !== 'false',
         noiseSuppression: readStorage('plexichat-noise-suppression', 'true') !== 'false',
         autoGainControl: true,
         acousticDefense: readStorage('plexichat-acoustic-defense', 'false') === 'true',
       };
     },

init() {
         this._acousticDefenseEnabled = readStorage('plexichat-acoustic-defense', 'false') === 'true';
         this._setupVoiceUI();
         this._setupWebSocketHandlers();
     },

async joinChannel(channelId) {
        // The join spans an ICE fetch and the microphone permission prompt, so
        // a double click (or two channels clicked in quick succession) used to
        // open two parallel joins: two getUserMedia prompts and two racing
        // VOICE_CONNECT frames. The attempt control must stay busy until the
        // in-flight attempt settles; ignore overlapping requests instead of
        // stacking them.
        if (this._joinInProgress) {
            return;
        }

        if (this.currentChannelId === channelId) {
            return;
        }

        // Check if we're on localhost (always allowed)
        const isLocalhost = window.location.hostname === 'localhost' ||
            window.location.hostname === '127.0.0.1' ||
            window.location.hostname === '::1';

        // Check if we're on HTTPS or localhost
        const isSecure = window.location.protocol === 'https:' || isLocalhost;

        if (!isSecure) {
            window.showToast('Voice chat requires HTTPS. Please access the site via HTTPS.', 'error');
            return;
        }

        // Check if mediaDevices is available
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            // On HTTPS but mediaDevices not available - likely self-signed cert issue
            // or browser doesn't support WebRTC
            const apiUrl = window.PLEXICHAT_API_URL || '';

            if (window.location.protocol === 'https:') {
                window.showToast('Voice chat requires accepting the server certificate first.', 'warning');
                this._showCertificateInstructions(apiUrl ? new URL(apiUrl).origin : window.location.origin);
            } else {
                window.showToast('Voice chat is not available. Your browser may not support WebRTC.', 'error');
            }
            return;
        }

        // Additional check for secure context
        if (!window.isSecureContext && !isLocalhost) {
            window.showToast('Voice chat requires a secure context (HTTPS or localhost).', 'error');
            return;
        }

        // Leave current channel if in one
        if (this.currentChannelId) {
            await this.leaveChannel();
        }

        // The rest of the join is asynchronous (ICE config fetch, then the
        // microphone permission prompt). Show an immediate, clearly-labelled
        // joining state so the click has visible feedback while we wait, without
        // marking the channel as actually connected.
        this._joinInProgress = true;
        this._joiningChannelId = channelId;
        this._joinCancelRequested = false;
        this._updateVoiceUI();

        try {
            // Fetch ICE servers from server (includes TURN credentials). The
            // request is time-boxed: with the uplink down this fetch used to
            // hang, so clicking a voice channel did nothing at all for a
            // minute or more before the join even started. Concurrent joins and
            // rapid switch/reconnect replays now share one request, and a
            // validated config is reused briefly (credential-scoped TTL) so a
            // re-join does not re-mint TURN credentials unnecessarily.
            try {
                const iceServers = await fetchIceConfig({
                    baseUrl: PlexiAPI.baseUrl,
                    token: PlexiAPI?.token || window.PLEXICHAT_TOKEN || '',
                    signal: this._iceFetchSignal(5000),
                    doFetch: (url, options) => fetch(url, options),
                });
                if (iceServers) {
                    this.iceServers = iceServers;
                    this.iceServersFetched = true;
                    console.log('Fetched ICE servers from server:', this.iceServers.length);
                }
            } catch (iceErr) {
                console.warn('Failed to fetch ICE servers, using fallback:', iceErr);
                // Keep fallback ICE servers
            }

            // The user clicked Disconnect while the ICE fetch was in flight:
            // honour it now instead of prompting for the microphone and
            // joining a channel they already left.
            if (this._joinCancelRequested) {
                return;
            }

            // Request microphone access
            this.localStream = await navigator.mediaDevices.getUserMedia({
                audio: this._getAudioConstraints(),
                video: false
            });

            // Same cancellation, requested while the permission prompt was
            // open. Release the just-acquired tracks rather than publishing
            // them to a channel the user has already left.
            if (this._joinCancelRequested) {
                this.localStream.getTracks().forEach(track => track.stop());
                this.localStream = null;
                return;
            }

            this.currentChannelId = channelId;
            // The connection is now real; drop the transient joining label so
            // the panel switches back to its normal "Connecting..." state.
            this._joinInProgress = false;
            this._joiningChannelId = null;

            // The join is signalled over the gateway socket; if that is not
            // open there is nothing to connect to, and waiting would just
            // leave the panel on "Connecting...".
            if (!AppState.ws || AppState.ws.readyState !== WebSocket.OPEN) {
                throw new Error('Not connected to the server yet');
            }

            // Send voice connect to server
            this._sendVoiceMessage(this.OPCODES.VOICE_CONNECT, {
                channel_id: channelId
            });

            // Start the watchdog before the UI shows "Connecting..." so a
            // silent voice server cannot leave it there indefinitely.
            this._startConnectWatchdog();

            // Setup speaking detection
            this._setupSpeakingDetection();

            // Start connection quality polling
            this._startConnectionStatsPolling();

            // Start TURN credential refresh
            this.startTurnRefresh();

            // Update UI
            this._updateVoiceUI();
            this._updateVoiceParticipants();
            window.showToast('Joined voice channel', 'success');

        } catch (err) {
            console.error('Failed to join voice channel:', err);
            if (err.name === 'NotAllowedError') {
                window.showToast('Microphone access denied. Please allow microphone access to use voice chat.', 'error');
            } else if (err.name === 'NotFoundError') {
                window.showToast('No microphone found. Please connect a microphone to use voice chat.', 'error');
            } else {
                window.showToast('Failed to join voice channel: ' + err.message, 'error');
            }
            this._cleanup();
        } finally {
            // Any path out of the join must clear the transient label; the
            // error path's _cleanup() resets other state but never touched
            // these fields.
            this._joinInProgress = false;
            this._joiningChannelId = null;
            this._joinCancelRequested = false;
            this._updateVoiceUI();
        }
    },

async leaveChannel() {
        if (!this.currentChannelId) {
            // Not connected yet, but a join may still be in flight (its
            // panel and Disconnect button are visible during the ICE fetch
            // and the mic prompt). Record the cancellation so that join
            // aborts at its next await instead of connecting anyway. The
            // join keeps _joinInProgress set until it settles, so the busy
            // guard still blocks a stacked second attempt meanwhile.
            if (this._joinInProgress) {
                this._joinCancelRequested = true;
            }
            return;
        }

        this._sendVoiceMessage(this.OPCODES.VOICE_DISCONNECT, {
            channel_id: this.currentChannelId
        });

        // Announce the successful leave while the panel is still visible:
        // _cleanup()/_updateVoiceUI() hide it immediately afterwards.
        this._announceVoiceDisconnect?.();

        this._cleanup();
        this._updateVoiceUI();
        window.showToast('Left voice channel', 'info');
    },

toggleMute() {
        this.isMuted = !this.isMuted;
        if (this.localStream) {
            this.localStream.getAudioTracks().forEach(track => {
                track.enabled = !this.isMuted;
            });
        }

        this._sendVoiceStateUpdate();
        this._updateVoiceUI();
        this._emitVoiceState();
    },

toggleDeafen() {
        this.isDeafened = !this.isDeafened;

        // Mute all remote audio
        this.remoteStreams.forEach((stream, peerId) => {
            const safePeerId = this._sanitizePeerId(peerId);
            const audioEl = document.getElementById(`voice-audio-${safePeerId}`);
            if (audioEl) {
                audioEl.muted = this.isDeafened;
            }
        });

        // Also mute self when deafened
        if (this.isDeafened && !this.isMuted) {
            this.isMuted = true;
            if (this.localStream) {
                this.localStream.getAudioTracks().forEach(track => {
                    track.enabled = false;
                });
            }
        }

        this._sendVoiceStateUpdate();
        this._updateVoiceUI();
        this._emitVoiceState();
    },

async toggleVideo() {
        if (!this.currentChannelId) return;

        // Starting the camera awaits the permission prompt, which can sit
        // open for seconds. There was no busy state on the toggle, so a
        // second click stacked another getUserMedia: the later stream
        // overwrote localVideoStream and the first stream's tracks were
        // never stopped (camera left running with no tile owning it).
        if (this._videoToggleInProgress) return;
        this._videoToggleInProgress = true;
        const sessionGeneration = this._sessionGeneration || 0;
        const channelIdAtToggleStart = this.currentChannelId;
        const videoBtn = document.getElementById('voice-video-btn');
        if (videoBtn) {
            videoBtn.disabled = true;
            videoBtn.setAttribute('aria-busy', 'true');
        }

        try {
            if (this.isVideoEnabled) {
                // Stop video
                const tracksToRemove = this.localVideoStream ? this.localVideoStream.getTracks() : [];
                // Remove senders from all peer connections (only camera tracks)
                this.peerConnections.forEach((pc) => {
                    pc.getSenders().forEach(sender => {
                        if (sender.track && tracksToRemove.includes(sender.track)) {
                            try { pc.removeTrack(sender); } catch { }
                        }
                    });
                });
                if (this.localVideoStream) {
                    this.localVideoStream.getTracks().forEach(track => track.stop());
                    this.localVideoStream = null;
                }
                this.isVideoEnabled = false;
            } else {
                // Start video
                const videoStream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        width: { ideal: 1280 },
                        height: { ideal: 720 },
                        frameRate: { ideal: 30 }
                    }
                });

                // Leaving (or switching channels) while the camera prompt
                // was open ran _cleanup(): it stopped the then-current
                // streams and bumped the session generation, but this
                // stream did not exist yet. Release the just-acquired
                // tracks instead of publishing/previewing a camera in a
                // session the user already left.
                if ((this._sessionGeneration || 0) !== sessionGeneration ||
                    this.currentChannelId !== channelIdAtToggleStart) {
                    videoStream.getTracks().forEach(track => {
                        try { track.stop(); } catch { }
                    });
                    this.isVideoEnabled = false;
                    return;
                }

                this.localVideoStream = videoStream;
                videoStream.getVideoTracks().forEach(track => {
                    // Add to all peer connections
                    this.peerConnections.forEach((pc) => pc.addTrack(track, videoStream));
                });

                this.isVideoEnabled = true;
                this._showLocalVideo(videoStream);
            }

            this._sendVoiceStateUpdate();
            this._updateVoiceUI();

        } catch (err) {
            console.error('Failed to toggle video:', err);
            // A denied or missing camera must be announced with a next step,
            // and the toggle must fall back to the real (off) state.
            // A failure after capture succeeded (e.g. addTrack throwing) must
            // also release the acquired tracks and preview, not leave a
            // phantom camera running with the toggle repainted off; the next
            // start would otherwise overwrite localVideoStream and leak the
            // first stream's tracks. Mirrors toggleScreenShare's catch.
            if (this.localVideoStream) {
                this.localVideoStream.getTracks().forEach(track => {
                    try { track.stop(); } catch { }
                });
                this.localVideoStream = null;
            }
            this.isVideoEnabled = false;
            this._hideLocalVideo();
            reportVoiceMediaFailure('camera', err,
                (message, type) => window.showToast(message, type),
                document.getElementById('voice-video-btn'));
        } finally {
            // Every settle path (started, stopped, denied) must release the
            // toggle and repaint its pressed state from the real flag: the
            // failure branch above flips isVideoEnabled without repainting,
            // so a denied camera previously left the button .active.
            this._videoToggleInProgress = false;
            const btn = document.getElementById('voice-video-btn');
            if (btn) {
                btn.disabled = false;
                btn.setAttribute('aria-busy', 'false');
            }
            this._updateVoiceUI();
        }
    },

async toggleScreenShare() {
        if (!this.currentChannelId) return;

        // Starting a share awaits the getDisplayMedia picker, which can sit
        // open for seconds. toggleVideo() already guards this for the camera;
        // the screen toggle had no busy state, so a second click stacked
        // another getDisplayMedia whose stream overwrote screenStream and
        // leaked the first stream's tracks (capture left running, owned by
        // no preview tile, and published twice to peers).
        if (this._screenToggleInProgress) return;
        this._screenToggleInProgress = true;
        const sessionGeneration = this._sessionGeneration || 0;
        const channelIdAtToggleStart = this.currentChannelId;
        const screenBtn = document.getElementById('voice-screen-btn');
        if (screenBtn) {
            screenBtn.disabled = true;
            screenBtn.setAttribute('aria-busy', 'true');
        }

        try {
            if (this.isScreenSharing) {
                // Stop screen share
                if (this.screenStream) {
                    this.screenStream.getTracks().forEach(track => {
                        track.stop();
                        this.peerConnections.forEach((pc) => {
                            const sender = pc.getSenders().find(s => s.track === track);
                            if (sender) {
                                try { pc.removeTrack(sender); } catch { }
                            }
                        });
                    });
                    this.screenStream = null;
                }
                this.isScreenSharing = false;
                this._hideScreenShare();
            } else {
                // Start screen share
                const acquiredScreenStream = await navigator.mediaDevices.getDisplayMedia({
                    video: {
                        cursor: 'always',
                        displaySurface: 'monitor'
                    },
                    audio: true
                });

                // Same leave-during-the-picker race as toggleVideo: the
                // session was torn down while getDisplayMedia was pending,
                // so release the just-acquired capture instead of
                // resurrecting a share in a channel the user already left.
                if ((this._sessionGeneration || 0) !== sessionGeneration ||
                    this.currentChannelId !== channelIdAtToggleStart) {
                    acquiredScreenStream.getTracks().forEach(track => {
                        try { track.stop(); } catch { }
                    });
                    this.isScreenSharing = false;
                    return;
                }
                this.screenStream = acquiredScreenStream;

                // Handle user stopping share via browser UI. Guard both
                // absence of a video track (audio-only captures dereferenced
                // [0] and threw into the permission-error path) and staleness:
                // an ended event from a replaced stream must not stop the
                // share that superseded it, and one arriving while this
                // toggle is mid-stop is dropped by the busy guard above
                // instead of re-entering and restarting a share.
                const sharedStream = this.screenStream;
                const videoTrack = sharedStream.getVideoTracks()[0];
                if (videoTrack) {
                    videoTrack.onended = () => {
                        if (this.screenStream === sharedStream) {
                            this.toggleScreenShare();
                        }
                    };
                }

                this.screenStream.getTracks().forEach(track => {
                    this.peerConnections.forEach((pc) => pc.addTrack(track, this.screenStream));
                });

                this.isScreenSharing = true;
                this._showScreenShare(this.screenStream);
            }

            this._sendVoiceStateUpdate();
            this._updateVoiceUI();

        } catch (err) {
            console.error('Failed to toggle screen share:', err);
            // getDisplayMedia rejects with NotAllowedError both when the user
            // cancels and when permission is denied. Silence left the toggle
            // looking as if nothing had happened, so always announce an
            // actionable error and restore the true pressed state.
            // A failure after capture succeeded (e.g. addTrack throwing) must
            // also release the acquired tracks and preview, not leave a
            // phantom share running with the toggle repainted off.
            if (this.screenStream) {
                this.screenStream.getTracks().forEach(track => {
                    try { track.stop(); } catch { }
                });
                this.screenStream = null;
            }
            this.isScreenSharing = false;
            this._hideScreenShare();
            reportVoiceMediaFailure('screen share', err,
                (message, type) => window.showToast(message, type),
                document.getElementById('voice-screen-btn'));
        } finally {
            // Every settle path (started, stopped, denied) must release the
            // toggle and repaint its pressed state from the real flag: the
            // failure branch above flips isScreenSharing without repainting,
            // so a denied picker previously left the button .active.
            this._screenToggleInProgress = false;
            const btn = document.getElementById('voice-screen-btn');
            if (btn) {
                btn.disabled = false;
                btn.setAttribute('aria-busy', 'false');
            }
            this._updateVoiceUI();
        }
    },

_getLocalUserId() {
        return String(AppState.currentUser?.id || '');
    },

_isPoliteFor(peerUserId) {
        // Perfect negotiation: arbitrarily pick "polite" side to resolve glare.
        // Higher user_id becomes polite (will rollback on collision), lower becomes impolite.
        // Snowflake ids exceed Number.MAX_SAFE_INTEGER, so compare as strings.
        const me = this._getLocalUserId() || '0';
        const peer = String(peerUserId || '0');
        if (!me || !peer || me === '0' || peer === '0') return true;
        if (me.length !== peer.length) return me.length > peer.length;
        return me > peer;
    },

_ensurePeerConnection(peerUserId) {
        // Kept local so this choke point stays self-contained.
        const MAX_VOICE_PEER_ID_LENGTH = 64;
        const MAX_VOICE_PEER_CONNECTIONS = 64;
        // Only scalar ids are real peer ids. Stringifying an object/array here
        // used to produce "[object Object]" and open a bogus connection.
        if (typeof peerUserId !== 'string' && typeof peerUserId !== 'number') return null;
        const peerId = String(peerUserId);
        if (!peerId || peerId.length > MAX_VOICE_PEER_ID_LENGTH ||
            peerId === this._getLocalUserId()) return null;
        if (this.peerConnections.has(peerId)) return this.peerConnections.get(peerId);
        // Cap the total across every ingress path, not just VOICE_SERVER_UPDATE.
        if (this.peerConnections.size >= MAX_VOICE_PEER_CONNECTIONS) {
            console.warn('Voice peer connection limit reached; ignoring new peer');
            return null;
        }

        const pc = new RTCPeerConnection({
            iceServers: this.iceServers,
            iceCandidatePoolSize: 10
        });

        pc.__makingOffer = false;

        pc.onicecandidate = (event) => {
            if (event.candidate) {
                this._sendVoiceMessage(this.OPCODES.VOICE_ICE_CANDIDATE, {
                    channel_id: this.currentChannelId,
                    target_user_id: peerId,
                    candidate: event.candidate.candidate,
                    sdp_mid: event.candidate.sdpMid,
                    sdp_mline_index: event.candidate.sdpMLineIndex
                });
            }
        };

        pc.ontrack = (event) => {
            const stream = event.streams && event.streams[0] ? event.streams[0] : new MediaStream([event.track]);
            this.remoteStreams.set(peerId, stream);
            this._addRemoteAudio(peerId, stream);
            if (event.track.kind === 'video') {
                this._showRemoteVideo(peerId, stream);
            }
            this._updateVoiceParticipants();
        };

        pc.onconnectionstatechange = () => {
            const state = pc.connectionState;
            console.log('Voice peer connection state:', peerId, state);
            if (state === 'connected') {
                // The retry budget is per outage, not per call. Without this
                // reset a peer that recovered three times over a long call was
                // removed for good on the fourth blip ("Max reconnect attempts
                // reached") even though every earlier reconnect had worked.
                // Only the live connection may clear it: a stale handler from
                // a replaced pc must not wipe the new one's attempts.
                if (this.peerConnections.get(peerId) === pc) {
                    this._peerReconnectAttempts.delete(peerId);
                }
            }
            if (state === 'failed' || state === 'disconnected') {
                this._updateVoiceParticipants();
                this._attemptReconnect();
            }
        };

        pc.onnegotiationneeded = async () => {
            try {
                pc.__makingOffer = true;
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                this._sendVoiceMessage(this.OPCODES.VOICE_SDP_OFFER, {
                    channel_id: this.currentChannelId,
                    target_user_id: peerId,
                    type: offer.type,
                    sdp: offer.sdp
                });
            } catch (e) {
                console.warn('Negotiation failed for', peerId, e);
            } finally {
                pc.__makingOffer = false;
            }
        };

        // Add local tracks (mic always, plus optional video/screen)
        if (this.localStream) {
            this.localStream.getAudioTracks().forEach(track => pc.addTrack(track, this.localStream));
        }
        if (this.localVideoStream) {
            this.localVideoStream.getVideoTracks().forEach(track => pc.addTrack(track, this.localVideoStream));
        }
        if (this.screenStream) {
            this.screenStream.getTracks().forEach(track => pc.addTrack(track, this.screenStream));
        }

        this.peerConnections.set(peerId, pc);
        this.peers.add(peerId);
        return pc;
    },

_isSfuSessionMessage(data) {
        if (data && data.renegotiation === true) return true;
        const fromUserId = String((data && (data.from_user_id || data.user_id)) || '');
        const me = this._getLocalUserId();
        return !!fromUserId && !!me && fromUserId === me;
    },

_ensureSfuSession() {
        if (this._sfuSession) return this._sfuSession;
        if (typeof RTCPeerConnection === 'undefined') return null;

        const pc = new RTCPeerConnection({
            iceServers: this.iceServers,
            iceCandidatePoolSize: 10
        });
        pc.__makingOffer = false;

        pc.onicecandidate = (event) => {
            if (event.candidate) {
                this._sendVoiceMessage(this.OPCODES.VOICE_ICE_CANDIDATE, {
                    channel_id: this.currentChannelId,
                    candidate: event.candidate.candidate,
                    sdp_mid: event.candidate.sdpMid,
                    sdp_mline_index: event.candidate.sdpMLineIndex
                });
            }
        };

        pc.ontrack = (event) => {
            const stream = event.streams && event.streams[0]
                ? event.streams[0]
                : new MediaStream([event.track]);
            const key = `sfu-${event.track.kind}`;
            this._sfuRemoteStreams.set(key, stream);
            if (event.track.kind === 'audio') {
                this._addRemoteAudio(key, stream);
            } else if (event.track.kind === 'video') {
                this._showRemoteVideo(key, stream);
            }
        };

        pc.onconnectionstatechange = () => {
            console.log('Voice SFU session state:', pc.connectionState);
        };

        pc.onnegotiationneeded = async () => {
            try {
                pc.__makingOffer = true;
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                this._sendVoiceMessage(this.OPCODES.VOICE_SDP_OFFER, {
                    channel_id: this.currentChannelId,
                    type: offer.type,
                    sdp: offer.sdp
                });
            } catch (e) {
                console.warn('SFU negotiation failed:', e);
            } finally {
                pc.__makingOffer = false;
            }
        };

        // The SFU forwards this client's media to the other members, so its
        // local tracks (mic, plus optional video/screen) are published here.
        if (this.localStream) {
            this.localStream.getAudioTracks().forEach((track) => pc.addTrack(track, this.localStream));
        }
        if (this.localVideoStream) {
            this.localVideoStream.getVideoTracks().forEach((track) => pc.addTrack(track, this.localVideoStream));
        }
        if (this.screenStream) {
            this.screenStream.getTracks().forEach((track) => pc.addTrack(track, this.screenStream));
        }

        this._sfuSession = pc;
        return pc;
    },

async _answerServerOffer(data) {
        const pc = this._ensureSfuSession();
        if (!pc) return;
        const run = () => this._applyServerOffer(pc, data);
        const previous = this._sfuOfferChain || Promise.resolve();
        this._sfuOfferChain = previous.then(run, run);
        return this._sfuOfferChain;
    },

async _applyServerOffer(pc, data) {
        // A queued offer whose session was torn down while it waited has no
        // connection left to negotiate on.
        if (this._sfuSession !== pc) return;
        if (!isValidVoiceSdp(data, 'offer')) {
            console.warn('Ignoring malformed voice SDP offer');
            return;
        }
        try {
            if (pc.signalingState === 'have-local-offer') {
                // Glare: the server initiated while we had our own offer out.
                // Roll back and take theirs (the server is the authority on
                // the media plane). Rollback is only legal in this state -- in
                // `have-remote-offer` an earlier offer is mid-answer, which
                // the chain above prevents but a reset session can still
                // produce.
                await pc.setLocalDescription({ type: 'rollback' });
            }
            await pc.setRemoteDescription(new RTCSessionDescription({
                type: data.type || 'offer',
                sdp: data.sdp
            }));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            this._sendVoiceMessage(this.OPCODES.VOICE_SDP_ANSWER, {
                channel_id: this.currentChannelId,
                type: answer.type,
                sdp: answer.sdp
            });
        } catch (err) {
            console.error('Failed to answer server SDP offer:', err);
        }
    },

async handleSDPOffer(data) {
        try {
            if (!isFrameForCurrentChannel(this, data)) {
                console.warn('Ignoring voice SDP offer for another channel');
                return;
            }
            if (!isValidVoiceSdp(data, 'offer')) {
                console.warn('Ignoring malformed voice SDP offer');
                return;
            }
            if (!isValidVoiceSdp(data, 'offer')) {
                console.warn('Ignoring malformed voice SDP offer');
                return;
            }
            if (!isValidVoiceSdp(data, 'offer')) {
                console.warn('Ignoring malformed voice SDP offer');
                return;
            }
            // A server-initiated renegotiation (a track newly forwarded to an
            // already-connected client) is addressed to this client's own SFU
            // session, not to a mesh peer.
            if (this._isSfuSessionMessage(data)) {
                await this._answerServerOffer(data);
                return;
            }

            const fromUserId = String(data.from_user_id || data.user_id || '');
            if (!fromUserId) return;
            const pc = this._ensurePeerConnection(fromUserId);
            if (!pc) return;

            const polite = this._isPoliteFor(fromUserId);
            const offerCollision = pc.__makingOffer || pc.signalingState !== 'stable';
            if (offerCollision) {
                if (!polite) {
                    // Impolite side ignores glare.
                    return;
                }
                // Polite side rolls back and accepts remote offer.
                await pc.setLocalDescription({ type: 'rollback' });
            }

            await pc.setRemoteDescription(new RTCSessionDescription({
                type: data.type || 'offer',
                sdp: data.sdp
            }));

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            this._sendVoiceMessage(this.OPCODES.VOICE_SDP_ANSWER, {
                channel_id: this.currentChannelId,
                target_user_id: fromUserId,
                type: answer.type,
                sdp: answer.sdp
            });
        } catch (err) {
            console.error('Failed to handle SDP offer:', err);
        }
    },

async handleSDPAnswer(data) {
        try {
            if (!isFrameForCurrentChannel(this, data)) {
                console.warn('Ignoring voice SDP answer for another channel');
                return;
            }
            if (!isValidVoiceSdp(data, 'answer')) {
                console.warn('Ignoring malformed voice SDP answer');
                return;
            }
            if (!isValidVoiceSdp(data, 'answer')) {
                console.warn('Ignoring malformed voice SDP answer');
                return;
            }
            if (!isValidVoiceSdp(data, 'answer')) {
                console.warn('Ignoring malformed voice SDP answer');
                return;
            }
            // The server's answer to this client's own offer is addressed to
            // the client itself, so it belongs on the SFU session; the per-peer
            // mesh lookup would never find a connection for it.
            if (this._isSfuSessionMessage(data)) {
                const sfu = this._ensureSfuSession();
                if (!sfu) return;
                // A late or duplicated answer (the offer it belongs to was
                // already rolled back) would throw and leave the session
                // wedged, so apply it only where an answer is expected.
                if (sfu.signalingState !== 'have-local-offer') {
                    console.warn('Ignoring stale SFU answer in state:', sfu.signalingState);
                    return;
                }
                await sfu.setRemoteDescription(new RTCSessionDescription({
                    type: data.type || 'answer',
                    sdp: data.sdp
                }));
                return;
            }

            const fromUserId = String(data.from_user_id || data.user_id || '');
            if (!fromUserId) return;
            const pc = this.peerConnections.get(fromUserId);
            if (!pc) return;
            // An answer is only valid against an offer of ours that is still
            // outstanding. A stale, replayed or spoofed answer arriving while
            // no local offer is out (e.g. after a glare rollback, or before
            // any offer was sent at all) would otherwise be applied anyway and
            // overwrite the peer's negotiated session description, forcing its
            // signalling state. Apply the same guard the SFU path uses above.
            if (pc.signalingState !== 'have-local-offer') {
                console.warn('Ignoring stale mesh SDP answer in state:', pc.signalingState);
                return;
            }
            await pc.setRemoteDescription(new RTCSessionDescription({
                type: data.type || 'answer',
                sdp: data.sdp
            }));
        } catch (err) {
            console.error('Failed to set remote description:', err);
        }
    },

async handleICECandidate(data) {
        try {
            if (!isFrameForCurrentChannel(this, data)) {
                console.warn('Ignoring voice ICE candidate for another channel');
                return;
            }
            if (!isValidVoiceIceCandidate(data)) {
                console.warn('Ignoring malformed voice ICE candidate');
                return;
            }
            // Candidates for this client's own SFU session are self-addressed.
            if (this._isSfuSessionMessage(data)) {
                const sfu = this._ensureSfuSession();
                if (!sfu) return;
                if (sfu.remoteDescription) {
                    await sfu.addIceCandidate(new RTCIceCandidate({
                        candidate: data.candidate,
                        sdpMid: data.sdp_mid,
                        sdpMLineIndex: data.sdp_mline_index
                    }));
                }
                return;
            }

            const fromUserId = String(data.from_user_id || data.user_id || '');
            if (!fromUserId) return;
            // Fail closed: a candidate is a follow-up to an offer/answer that
            // already established the peer. It must never CREATE a peer. The
            // old `get(...) || _ensurePeerConnection(...)` let a single
            // server/peer-controlled ICE frame with an arbitrary `from_user_id`
            // open a new RTCPeerConnection, which publishes our local tracks and
            // fires onnegotiationneeded -> a VOICE_SDP_OFFER carrying our ICE
            // candidates (and therefore our IP addresses) to the named user.
            // A hostile or spoofed signalling frame could turn any voice frame
            // into an unsolicited WebRTC call to a chosen id, leaking network
            // metadata and forcing an SDP exchange. handleSDPAnswer already
            // looks up only; ICE candidates must do the same.
            const pc = this.peerConnections.get(fromUserId);
            if (!pc) return;

            await pc.addIceCandidate(
                new RTCIceCandidate({
                    candidate: data.candidate,
                    sdpMid: data.sdp_mid,
                    sdpMLineIndex: data.sdp_mline_index
                })
            );
        } catch (err) {
            console.error('Failed to add ICE candidate:', err);
        }
    }
    };
}
