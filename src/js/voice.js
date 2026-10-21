/**
 * Plexichat Voice/Video/Screen Share Module
 * Multi-peer (mesh) WebRTC using the gateway for signaling.
 */

/**
 * Normalize ``id`` / ``*_id`` / ``*_ids`` / ``*Id`` / ``*Ids`` fields to
 * decimal strings.
 *
 * Mirror of ``src/js/snowflakes.js``. Voice frames are written straight to
 * ``AppState.ws`` (they bypass the websocket ``send`` funnel), so the ids must
 * be normalized here. This module is loaded as a plain script by the DOM tests,
 * which eval the source and cannot resolve an ESM import, hence the local
 * copy rather than an import of the shared helper.
 */
function stringifySnowflakeIds(value) {
    if (Array.isArray(value)) {
        return value.map(function (item) { return stringifySnowflakeIds(item); });
    }
    if (value && typeof value === 'object') {
        var out = {};
        Object.keys(value).forEach(function (key) {
            var item = value[key];
            if (key === 'id' || key.endsWith('_id') || key.endsWith('_ids') ||
                key.endsWith('Id') || key.endsWith('Ids')) {
                if (Array.isArray(item)) {
                    out[key] = item.map(function (v) { return v == null ? v : String(v); });
                } else {
                    out[key] = item == null ? item : String(item);
                }
            } else {
                out[key] = stringifySnowflakeIds(item);
            }
        });
        return out;
    }
    return value;
}

var VoiceManager = window.VoiceManager || {
    // Connection state
    peerConnections: new Map(), // peerUserId(string) -> RTCPeerConnection
    remoteStreams: new Map(),   // peerUserId(string) -> MediaStream
    localStream: null,
    localVideoStream: null,
    screenStream: null,

    // Voice state
    currentChannelId: null,
    isMuted: false,
    isDeafened: false,
    isVideoEnabled: false,
    isScreenSharing: false,
    isSpeaking: false,
    _recordingActive: false,
    _consented: false,
    _pttMode: false,
    _pttKey: 'KeyV',
    _contextMenuBindTimer: null,
    _speakingDetectionEnabled: true,
    _connectionStatsInterval: null,
    _turnRefreshTimer: null,
    _peerReconnectAttempts: new Map(),
    _peerAudioElements: new Map(),
    _connectionQuality: new Map(),
    _videoLayoutGrid: true,

    // The client's own session with the server SFU. The server keeps ONE peer
    // connection per user, so a renegotiation the server starts (pushed as
    // VOICE_SDP_OFFER flagged `renegotiation`) is addressed to this client
    // itself -- it belongs on this connection, not on a per-peer mesh one.
    _sfuSession: null,
    _sfuRemoteStreams: new Map(),

    // ICE servers (STUN/TURN) - fetched from server, with fallback
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun3.l.google.com:19302' }
    ],
    iceServersFetched: false,

    // How long the panel may sit on "Connecting..." before the join is
    // declared dead. Without this the status only ever changed in the
    // VOICE_SERVER_UPDATE handler, so an unreachable voice server (or a dead
    // uplink) left the channel looking like it was still connecting forever.
    VOICE_CONNECT_TIMEOUT_MS: 15000,
    _connectWatchdog: null,

    // Peers currently in-channel (strings)
    peers: new Set(),

    // Audio analysis for speaking detection
    audioContext: null,
    analyser: null,
    speakingThreshold: 0.01,
    speakingCheckInterval: null,

    // WebSocket opcodes for voice
    OPCODES: {
        VOICE_STATE_UPDATE: 4,
        VOICE_CONNECT: 20,
        VOICE_DISCONNECT: 21,
        VOICE_SDP_OFFER: 22,
        VOICE_SDP_ANSWER: 23,
        VOICE_ICE_CANDIDATE: 24,
        VOICE_SPEAKING: 25,
        VOICE_QUALITY: 26
    },

    /**
     * Get audio constraints from localStorage settings
     */
_getAudioConstraints() {
       return {
         deviceId: localStorage.getItem('plexichat-voice-mic')
           ? { exact: localStorage.getItem('plexichat-voice-mic') } : undefined,
         echoCancellation: localStorage.getItem('plexichat-echo-cancellation') !== 'false',
         noiseSuppression: localStorage.getItem('plexichat-noise-suppression') !== 'false',
         autoGainControl: true,
         acousticDefense: this._acousticDefenseEnabled,
       };
     },

    /**
     * Initialize voice manager
     */
init() {
         this._acousticDefenseEnabled = localStorage.getItem('plexichat-acoustic-defense') === 'true';
         this._setupVoiceUI();
         this._setupWebSocketHandlers();
     },

    /**
     * Join a voice channel
     */
    async joinChannel(channelId) {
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

        try {
            // Fetch ICE servers from server (includes TURN credentials). The
            // request is time-boxed: with the uplink down this fetch used to
            // hang, so clicking a voice channel did nothing at all for a
            // minute or more before the join even started.
            try {
                const iceResponse = await fetch(`${PlexiAPI.baseUrl}/voice/ice-servers`, {
                    headers: {
                        'Authorization': `Bearer ${PlexiAPI?.token || window.PLEXICHAT_TOKEN || ''}`
                    },
                    signal: this._iceFetchSignal(5000)
                });
                if (iceResponse.ok) {
                    const iceData = await iceResponse.json();
                    if (iceData.ice_servers && iceData.ice_servers.length > 0) {
                        this.iceServers = iceData.ice_servers;
                        this.iceServersFetched = true;
                        console.log('Fetched ICE servers from server:', this.iceServers.length);
                    }
                }
            } catch (iceErr) {
                console.warn('Failed to fetch ICE servers, using fallback:', iceErr);
                // Keep fallback ICE servers
            }

            // Request microphone access
            this.localStream = await navigator.mediaDevices.getUserMedia({
                audio: this._getAudioConstraints(),
                video: false
            });

            this.currentChannelId = channelId;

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
        }
    },

    /**
     * Leave current voice channel
     */
    async leaveChannel() {
        if (!this.currentChannelId) return;

        this._sendVoiceMessage(this.OPCODES.VOICE_DISCONNECT, {
            channel_id: this.currentChannelId
        });

        this._cleanup();
        this._updateVoiceUI();
        window.showToast('Left voice channel', 'info');
    },

    /**
     * Toggle microphone mute
     */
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

    /**
     * Toggle deafen (mute all incoming audio)
     */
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

    /**
     * Toggle video
     */
    async toggleVideo() {
        if (!this.currentChannelId) return;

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
            if (err.name === 'NotAllowedError') {
                window.showToast('Camera access denied', 'error');
            } else {
                window.showToast('Failed to access camera: ' + err.message, 'error');
            }
        }
    },

    /**
     * Toggle screen sharing
     */
    async toggleScreenShare() {
        if (!this.currentChannelId) return;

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
                this.screenStream = await navigator.mediaDevices.getDisplayMedia({
                    video: {
                        cursor: 'always',
                        displaySurface: 'monitor'
                    },
                    audio: true
                });

                // Handle user stopping share via browser UI
                this.screenStream.getVideoTracks()[0].onended = () => {
                    this.toggleScreenShare();
                };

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
            if (err.name === 'NotAllowedError') {
                // User cancelled - not an error
            } else {
                window.showToast('Failed to share screen: ' + err.message, 'error');
            }
        }
    },

    /**
     * Fetch ICE servers (STUN/TURN) from the server
     * This includes TURN credentials for NAT traversal
     */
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
        const peerId = String(peerUserId);
        if (!peerId || peerId === this._getLocalUserId()) return null;
        if (this.peerConnections.has(peerId)) return this.peerConnections.get(peerId);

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

    /**
     * Whether a signaling frame belongs to this client's own SFU session.
     *
     * The server's media plane has a single peer connection per user, so both
     * the answer to this client's offer and any server-initiated
     * renegotiation are addressed to the client itself. Those must not be
     * routed through the per-peer mesh lookup, which would drop them.
     */
    _isSfuSessionMessage(data) {
        if (data && data.renegotiation === true) return true;
        const fromUserId = String((data && (data.from_user_id || data.user_id)) || '');
        const me = this._getLocalUserId();
        return !!fromUserId && !!me && fromUserId === me;
    },

    /**
     * Get (or create) this client's peer connection to the server SFU.
     */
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

    /**
     * Answer a server-initiated offer on this client's SFU session.
     *
     * The gateway dispatcher does not await this handler, and the server can
     * send one renegotiation per newly forwarded producer. Two offers can
     * therefore be in flight at once, and answering them concurrently puts
     * the connection through states the spec forbids (apply offer #2 while
     * #1 is still `have-remote-offer`) and can leave the second producer
     * unaudible until the next reconnect. Serialize them on this chain: the
     * second offer is applied only after the first answer has been sent.
     */
    async _answerServerOffer(data) {
        const pc = this._ensureSfuSession();
        if (!pc) return;
        const run = () => this._applyServerOffer(pc, data);
        const previous = this._sfuOfferChain || Promise.resolve();
        this._sfuOfferChain = previous.then(run, run);
        return this._sfuOfferChain;
    },

    /**
     * Apply one server offer to the SFU session (runs on the offer chain).
     */
    async _applyServerOffer(pc, data) {
        // A queued offer whose session was torn down while it waited has no
        // connection left to negotiate on.
        if (this._sfuSession !== pc) return;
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

    /**
     * Handle incoming SDP offer from server
     */
    async handleSDPOffer(data) {
        try {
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
            await pc.setRemoteDescription(new RTCSessionDescription({
                type: data.type || 'answer',
                sdp: data.sdp
            }));
        } catch (err) {
            console.error('Failed to set remote description:', err);
        }
    },

    /**
     * Handle incoming ICE candidate from server
     */
    async handleICECandidate(data) {
        try {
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
            const pc = this.peerConnections.get(fromUserId) || this._ensurePeerConnection(fromUserId);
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
    },

    /**
     * Handle voice state update from server
     */
    handleVoiceStateUpdate(data) {
        const userId = data.user_id;
        const channelId = data.channel_id;

        if (!this.currentChannelId) return;

        // Handle recording state
        if (data.recording !== undefined) {
            this._handleRecordingUpdate(data);
            return;
        }

        // Someone left the channel we were in.
        if (!channelId) {
            this._removePeer(String(userId));
            return;
        }

        // Someone joined our current channel: ensure peer connection.
        if (String(channelId) === String(this.currentChannelId) && String(userId) !== this._getLocalUserId()) {
            this._ensurePeerConnection(String(userId));
        }

        this._updateVoiceParticipants();
    },

    handleQualityUpdate(data) {
        const peerId = data.peer_id || data.from_user_id;
        if (!peerId) return;
        this._connectionQuality.set(peerId, {
            rtt: data.rtt || 0,
            packetLoss: data.packet_loss || 0,
            jitter: data.jitter || 0
        });
        this._updateParticipantQuality(peerId);
    },

    /**
     * Handle voice server update from server (connection info)
     */
    handleVoiceServerUpdate(data) {
        console.log('Voice server update received:', data);

        // The join is acknowledged: stop the watchdog that would otherwise
        // tear the channel down on a slow but working connection.
        this._clearConnectWatchdog();

        // Update ICE servers if provided
        if (data.ice_servers && data.ice_servers.length > 0) {
            this.iceServers = data.ice_servers;
            this.iceServersFetched = true;
            console.log('Updated ICE servers from server:', this.iceServers.length);
        }

        // Store session ID if provided
        if (data.session_id) {
            this.voiceSessionId = data.session_id;
        }

        // Connect to all existing peers (mesh).
        const peers = Array.isArray(data.peers) ? data.peers : [];
        peers.forEach((peerId) => this._ensurePeerConnection(String(peerId)));
        this._updateVoiceParticipants();

        // Update connection status
        const statusEl = document.getElementById('voice-connection-status');
        if (statusEl) {
            statusEl.textContent = 'Connected to voice server';
            statusEl.className = 'voice-status connected';
        }
    },

    /**
     * Handle speaking state update
     */
    handleSpeakingUpdate(data) {
        const userId = data.user_id;
        const speaking = data.speaking;
        const volume = data.volume;

        const safePeerId = this._sanitizePeerId(userId);
        const participantEl = document.querySelector(`[data-voice-user="${safePeerId}"]`);
        if (participantEl) {
            participantEl.classList.toggle('speaking', speaking);
            const fill = participantEl.querySelector('.voice-volume-fill');
            if (fill && volume !== undefined) {
                const pct = Math.min(100, Math.round(volume * 100));
                fill.style.width = pct + '%';
            }
        }
    },

    /**
     * Setup speaking detection using audio analysis
     * AudioContext is created here after user gesture (joining voice channel)
     * to avoid autoplay policy violations
     */
_setupSpeakingDetection() {
         if (!this.localStream) return;

         if (this.speakingCheckInterval) {
             clearInterval(this.speakingCheckInterval);
             this.speakingCheckInterval = null;
         }
         if (this.audioContext) {
             try {
                 this.audioContext.close().catch(e => console.warn('Error closing AudioContext:', e));
             } catch { }
             this.audioContext = null;
         }

         try {
             const AudioContextClass = window.AudioContext || window.webkitAudioContext;
             if (!AudioContextClass) {
                 console.warn('AudioContext not supported');
                 this._speakingDetectionEnabled = false;
                 return;
             }
             this.audioContext = new AudioContextClass();
           } catch (err) {
              console.warn('AudioContext not available, speaking detection disabled', err);
             this.audioContext = null;
             this._speakingDetectionEnabled = false;
             return;
         }

         if (this.audioContext.state === 'suspended') {
             this.audioContext.resume().catch(() => {});
         }

         try {
             this.analyser = this.audioContext.createAnalyser();
             this.analyser.fftSize = this._acousticDefenseEnabled ? 512 : 256;
             this.analyser.smoothingTimeConstant = this._acousticDefenseEnabled ? 0.6 : 0.8;

              if (!this.localStream || this.localStream.getAudioTracks().length === 0) {
                  return;
              }

              const source = this.audioContext.createMediaStreamSource(this.localStream);
              source.connect(this.analyser);

              const dataArray = new Uint8Array(this.analyser.frequencyBinCount);

            this.speakingCheckInterval = setInterval(() => {
                if (!this.audioContext || !this.analyser) {
                    if (this.speakingCheckInterval) {
                        clearInterval(this.speakingCheckInterval);
                        this.speakingCheckInterval = null;
                    }
                    return;
                }

                if (this.isMuted) {
                    if (this.isSpeaking) {
                        this.isSpeaking = false;
                        this._sendSpeakingState(false);
                        this._updateLocalSpeakingUI();
                    }
                    return;
                }

                this.analyser.getByteTimeDomainData(dataArray);
                let sum = 0;
                for (let i = 0; i < dataArray.length; i++) {
                    const value = (dataArray[i] - 128) / 128;
                    sum += value * value;
                }
                const rms = Math.sqrt(sum / dataArray.length);

                const wasSpeaking = this.isSpeaking;
                this.isSpeaking = rms > (this._acousticDefenseEnabled ? this.speakingThreshold * 1.5 : this.speakingThreshold);

                if (wasSpeaking !== this.isSpeaking) {
                    this._sendSpeakingState(this.isSpeaking);
                }
                this._updateLocalSpeakingUI(rms);
            }, 200);
        } catch (err) {
            console.warn('Failed to setup speaking detection:', err);
            this.audioContext = null;
            this.analyser = null;
        }
    },

    /**
     * Send speaking state to server
     */
    _sendSpeakingState(speaking, volume) {
        this._sendVoiceMessage(this.OPCODES.VOICE_SPEAKING, {
            channel_id: this.currentChannelId,
            speaking: speaking,
            volume: volume || 0
        });
    },

    /**
     * Send voice state update to server
     */
    _sendVoiceStateUpdate() {
        if (!AppState.ws || AppState.ws.readyState !== WebSocket.OPEN) return;

        // Voice frames bypass the websocket ``send`` funnel (they write to
        // ``AppState.ws`` directly), so normalize ids here too.
        AppState.ws.send(JSON.stringify(stringifySnowflakeIds({
            op: this.OPCODES.VOICE_STATE_UPDATE,
            d: {
                channel_id: this.currentChannelId,
                self_mute: this.isMuted,
                self_deaf: this.isDeafened,
                self_video: this.isVideoEnabled,
                self_stream: this.isScreenSharing
            }
        })));
    },

    /**
     * Send voice message via WebSocket
     */
    _sendVoiceMessage(opcode, data) {
        if (!AppState.ws || AppState.ws.readyState !== WebSocket.OPEN) return;

        // Signaling payloads carry channel_id / target_user_id / peer_id;
        // stringify them at this single choke point so every caller is safe.
        AppState.ws.send(JSON.stringify(stringifySnowflakeIds({
            op: opcode,
            d: data
        })));
    },

    /**
     * AbortSignal that fires after ``ms``, or undefined when unsupported.
     *
     * Kept as a tiny helper so the time-box is applied at the call site
     * instead of relying on the browser's default (which can be minutes).
     */
    _iceFetchSignal(ms) {
        try {
            return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
                ? AbortSignal.timeout(ms)
                : undefined;
        } catch {
            return undefined;
        }
    },

    /**
     * Stop waiting for the voice server to acknowledge the join.
     */
    _clearConnectWatchdog() {
        if (this._connectWatchdog) {
            clearTimeout(this._connectWatchdog);
            this._connectWatchdog = null;
        }
    },

    /**
     * Fail a join that the voice server never acknowledged.
     *
     * VOICE_SERVER_UPDATE is the only message that moves the panel off
     * "Connecting...". If the voice server is unreachable -- or the whole
     * gateway link is down -- that message never arrives, and the channel
     * used to look like it was still connecting forever. Say so, release
     * the microphone and drop the voice state instead of hanging.
     */
    _startConnectWatchdog() {
        this._clearConnectWatchdog();
        this._connectWatchdog = setTimeout(() => {
            this._connectWatchdog = null;
            const statusEl = document.getElementById('voice-connection-status');
            if (statusEl) {
                statusEl.textContent = 'Voice unavailable';
                statusEl.className = 'voice-status failed';
            }
            window.showToast(
                'Could not reach the voice server. Check your connection and try again.',
                'error'
            );
            if (this.currentChannelId) {
                this._sendVoiceMessage(this.OPCODES.VOICE_DISCONNECT, {
                    channel_id: this.currentChannelId
                });
            }
            this.currentChannelId = null;
            this._cleanup();
            this._updateVoiceUI();
            this._updateVoiceParticipants();
        }, this.VOICE_CONNECT_TIMEOUT_MS);
    },

    /**
     * Setup WebSocket handlers for voice events
     */
    _setupWebSocketHandlers() {
        // These will be called from websocket.js handleMessage
        window.VoiceManager = this;
    },

    /**
     * Sanitize peer ID for use in DOM element IDs
     */
    _sanitizePeerId(peerId) {
        // Only allow alphanumeric, dash, underscore
        return String(peerId).replace(/[^a-zA-Z0-9_-]/g, '');
    },

    /**
     * Add remote audio element
     */
    _addRemoteAudio(peerId, stream) {
        const safePeerId = this._sanitizePeerId(peerId);
        let audioEl = document.getElementById(`voice-audio-${safePeerId}`);
        if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.id = `voice-audio-${safePeerId}`;
            audioEl.autoplay = true;
            audioEl.muted = this.isDeafened;
            document.body.appendChild(audioEl);
        }
        audioEl.srcObject = stream;
    },

    /**
     * Remove remote stream
     */
    _removeRemoteStream(peerId) {
        this.remoteStreams.delete(String(peerId));
        const safePeerId = this._sanitizePeerId(peerId);

        const audioEl = document.getElementById(`voice-audio-${safePeerId}`);
        if (audioEl) {
            audioEl.srcObject = null;
            audioEl.remove();
        }

        const videoEl = document.getElementById(`voice-video-${safePeerId}`);
        if (videoEl) {
            videoEl.srcObject = null;
            videoEl.remove();
        }

        this._updateVoiceParticipants();
    },

    _removePeer(peerUserId) {
        const peerId = String(peerUserId);
        const pc = this.peerConnections.get(peerId);
        if (pc) {
            try { pc.close(); } catch { }
        }
        this.peerConnections.delete(peerId);
        this.peers.delete(peerId);
        this._removeRemoteStream(peerId);
    },

    /**
     * Show local video preview
     */
    _showLocalVideo(stream) {
        const container = document.getElementById('voice-video-container');
        if (!container) return;

        let videoEl = document.getElementById('voice-video-local');
        if (!videoEl) {
            videoEl = document.createElement('video');
            videoEl.id = 'voice-video-local';
            videoEl.className = 'voice-video local';
            videoEl.autoplay = true;
            videoEl.muted = true;
            videoEl.playsInline = true;
            container.appendChild(videoEl);
        }
        videoEl.srcObject = stream;
        container.classList.remove('hidden');
    },

    /**
     * Show remote video
     */
    _showRemoteVideo(peerId, stream) {
        const container = document.getElementById('voice-video-container');
        if (!container) return;

        const safePeerId = this._sanitizePeerId(peerId);
        let videoEl = document.getElementById(`voice-video-${safePeerId}`);
        if (!videoEl) {
            videoEl = document.createElement('video');
            videoEl.id = `voice-video-${safePeerId}`;
            videoEl.className = 'voice-video remote';
            videoEl.autoplay = true;
            videoEl.playsInline = true;
            container.appendChild(videoEl);
        }
        videoEl.srcObject = stream;
        container.classList.remove('hidden');
    },

    /**
     * Show screen share
     */
    _showScreenShare(stream) {
        const container = document.getElementById('voice-video-container');
        if (!container) return;

        let videoEl = document.getElementById('voice-screen-share');
        if (!videoEl) {
            videoEl = document.createElement('video');
            videoEl.id = 'voice-screen-share';
            videoEl.className = 'voice-video screen-share';
            videoEl.autoplay = true;
            videoEl.muted = true;
            videoEl.playsInline = true;
            container.appendChild(videoEl);
        }
        videoEl.srcObject = stream;
        container.classList.remove('hidden');
    },

    /**
     * Hide screen share
     */
    _hideScreenShare() {
        const videoEl = document.getElementById('voice-screen-share');
        if (videoEl) {
            videoEl.srcObject = null;
            videoEl.remove();
        }

        const container = document.getElementById('voice-video-container');
        if (container && container.children.length === 0) {
            container.classList.add('hidden');
        }
    },

    /**
     * Setup voice UI elements
     */
    _setupVoiceUI() {
        // Voice controls panel (shown when in voice)
        let voicePanel = document.getElementById('voice-panel');
        if (!voicePanel) {
            voicePanel = document.createElement('div');
            voicePanel.id = 'voice-panel';
            voicePanel.className = 'voice-panel hidden';
            voicePanel.innerHTML = `
                <div class="voice-info">
                    <span class="voice-channel-name"></span>
                    <span class="voice-status" id="voice-connection-status">Connecting...</span>
                </div>
                <div id="voice-recording-indicator" class="recording-indicator hidden">
                    <span class="recording-dot"></span> Recording
                </div>
                <div class="voice-participants" id="voice-participants"></div>
                <div class="voice-controls">
                    <button class="voice-btn" id="voice-ptt-btn" title="Push to Talk">
                        <i class="ph ph-keyboard"></i>
                    </button>
                    <button class="voice-btn" id="voice-video-btn" title="Video">
                        <i class="ph ph-video-camera"></i>
                    </button>
                    <button class="voice-btn" id="voice-screen-btn" title="Share Screen">
                        <i class="ph ph-monitor"></i>
                    </button>
                    <button class="voice-btn" id="voice-fullscreen-btn" title="Fullscreen Video">
                        <i class="ph ph-arrows-out"></i>
                    </button>
                    <button class="voice-btn danger" id="voice-disconnect-btn" title="Disconnect">
                        <i class="ph ph-phone-slash"></i>
                    </button>
                </div>
            `;

            const userPanel = document.querySelector('.user-panel');
            if (userPanel) {
                userPanel.parentNode.insertBefore(voicePanel, userPanel);
            }

            // Setup button handlers
            document.getElementById('voice-video-btn')?.addEventListener('click', () => this.toggleVideo());
            document.getElementById('voice-screen-btn')?.addEventListener('click', () => this.toggleScreenShare());
            document.getElementById('voice-disconnect-btn')?.addEventListener('click', () => this.leaveChannel());
            document.getElementById('voice-ptt-btn')?.addEventListener('click', () => this.togglePttMode());
            document.getElementById('voice-fullscreen-btn')?.addEventListener('click', () => this.toggleVideoFullscreen());
        }

        // Video container
        let videoContainer = document.getElementById('voice-video-container');
        if (!videoContainer) {
            videoContainer = document.createElement('div');
            videoContainer.id = 'voice-video-container';
            videoContainer.className = 'voice-video-container hidden';
            document.querySelector('.content-area')?.appendChild(videoContainer);
        }
    },

    /**
    /**
     * Notify the rest of the UI that voice mute/deafen state changed.
     */
    _emitVoiceState() {
        try {
            window.dispatchEvent(new CustomEvent('voice-state-changed', {
                detail: { muted: this.isMuted, deafened: this.isDeafened }
            }));
        } catch { /* no-op */ }
    },

    /**
     * Update voice UI state
     */
    _updateVoiceUI() {
        const voicePanel = document.getElementById('voice-panel');
        if (!voicePanel) return;

        if (this.currentChannelId) {
            voicePanel.classList.remove('hidden');

            // Update channel name
            const channelName = voicePanel.querySelector('.voice-channel-name');
            const channel = AppState.channels[AppState.currentServer?.id]?.find(c => c.id === this.currentChannelId);
            if (channelName && channel) {
                channelName.textContent = channel.name;
            }

            // Update button states
            document.getElementById('voice-mute-btn')?.classList.toggle('active', this.isMuted);
            document.getElementById('voice-deafen-btn')?.classList.toggle('active', this.isDeafened);
            document.getElementById('voice-video-btn')?.classList.toggle('active', this.isVideoEnabled);
            document.getElementById('voice-screen-btn')?.classList.toggle('active', this.isScreenSharing);
        } else {
            voicePanel.classList.add('hidden');
        }

        // Update channel list to show connected state
        document.querySelectorAll('.channel-item.voice-channel').forEach(el => {
            el.classList.toggle('connected', el.dataset.channelId === this.currentChannelId);
        });
    },

    /**
     * Update local speaking UI indicator
     */
    _updateLocalSpeakingUI(rms) {
        const localParticipant = document.querySelector('[data-voice-user="local"]');
        if (localParticipant) {
            localParticipant.classList.toggle('speaking', this.isSpeaking);
            const fill = localParticipant.querySelector('.voice-volume-fill');
            if (fill && rms !== undefined) {
                const pct = Math.min(100, Math.round(rms * 100));
                fill.style.width = pct + '%';
            }
        }
    },

    /**
     * Update voice participants list
     */
    _updateVoiceParticipants() {
        const container = document.getElementById('voice-participants');
        if (!container) return;

        container.innerHTML = '';

        if (this.currentChannelId) {
            const localEl = document.createElement('div');
            localEl.className = 'voice-participant';
            localEl.dataset.voiceUser = 'local';
            localEl.innerHTML = `
                <div class="voice-participant-avatar" style="background: ${getAvatarColor(AppState.currentUser?.id)}"></div>
                <span class="voice-participant-name">${window.escapeHtml(AppState.currentUser?.username || 'You')}</span>
                ${this._pttMode ? '<span class="voice-participant-ptt-hint">Hold V to speak</span>' : ''}
                ${this.isMuted ? '<span class="voice-participant-muted"><i class="ph ph-speaker-x"></i></span>' : ''}
                <span class="voice-quality-dot" style="background:green"></span>
                <div class="voice-volume-bar"><div class="voice-volume-fill" style="width:0%"></div></div>
            `;
            container.appendChild(localEl);
        }

        this.remoteStreams.forEach((stream, peerId) => {
            const safePeerId = this._sanitizePeerId(peerId);
            const el = document.createElement('div');
            el.className = 'voice-participant';
            el.dataset.voiceUser = safePeerId;
            el.innerHTML = `
                <div class="voice-participant-avatar" style="background: ${getAvatarColor(safePeerId)}"></div>
                <span class="voice-participant-name">User</span>
                <span class="voice-quality-dot" style="background:green"></span>
                <div class="voice-volume-bar"><div class="voice-volume-fill" style="width:0%"></div></div>
            `;
            el.addEventListener('contextmenu', (e) => this._showParticipantContextMenu(e, peerId));
            container.appendChild(el);
        });
    },

    /**
     * Attempt to reconnect after connection failure
     */
    async _attemptReconnect() {
        const channelId = this.currentChannelId;
        if (!channelId) return;
        for (const [peerId, pc] of [...this.peerConnections]) {
            if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                const attempts = this._peerReconnectAttempts.get(peerId) || 0;
                if (attempts >= 3) {
                    console.warn('Max reconnect attempts reached for', peerId);
                    this._removePeer(peerId);
                    continue;
                }
                this._peerReconnectAttempts.set(peerId, attempts + 1);
                try { pc.close(); } catch { /* ignore */ }
                this.peerConnections.delete(peerId);
                this.peers.delete(peerId);
                const newPc = this._ensurePeerConnection(peerId);
                if (newPc) {
                    try {
                        newPc.__makingOffer = true;
                        const offer = await newPc.createOffer();
                        await newPc.setLocalDescription(offer);
                        this._sendVoiceMessage(this.OPCODES.VOICE_SDP_OFFER, {
                            channel_id: this.currentChannelId,
                            target_user_id: peerId,
                            type: offer.type,
                            sdp: offer.sdp
                        });
                    } catch (e) {
                        console.warn('Reconnect offer failed for', peerId, e);
                    } finally {
                        newPc.__makingOffer = false;
                    }
                }
            }
        }
    },

    /**
     * Show certificate instructions modal for self-signed certs
     */
    _showCertificateInstructions(serverUrl) {
        if (document.getElementById('voice-cert-modal')) return;

        const modal = document.createElement('div');
        modal.id = 'voice-cert-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning">
                <div class="modal-header">
                    <h2><i class="ph ph-warning"></i> Voice Chat Setup Required</h2>
                    <button class="close-btn" data-close><i class="ph ph-x"></i></button>
                </div>
                <div class="modal-body">
                    <p>Voice chat requires accepting the server's security certificate.</p>
                    <p>To enable voice chat:</p>
                    <ol style="text-align: left; margin: 1rem 0;">
                        <li>Click the button below to open the API server</li>
                        <li>Accept the certificate warning in your browser</li>
                        <li>Close that tab and try joining voice again</li>
                    </ol>
                </div>
                <div class="modal-actions">
                    ${serverUrl ? `<a href="${serverUrl}/docs" target="_blank" class="btn btn-primary">Open Server</a>` : ''}
                    <button class="btn btn-secondary" data-close>Close</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.remove());
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => modal.remove());
        });
    },

    /**
     * Cleanup all voice resources
     */
    _cleanup() {
        // Any pending "Connecting..." deadline belongs to the session being
        // torn down; leaving it armed would fire against the next join.
        this._clearConnectWatchdog();

        // Stop speaking detection
        if (this.speakingCheckInterval) {
            clearInterval(this.speakingCheckInterval);
            this.speakingCheckInterval = null;
        }

        // Close audio context
        if (this.audioContext) {
            this.audioContext.close();
            this.audioContext = null;
            this.analyser = null;
        }

        // Stop local streams
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => track.stop());
            this.localStream = null;
        }

        if (this.localVideoStream) {
            this.localVideoStream.getTracks().forEach(track => track.stop());
            this.localVideoStream = null;
        }

        if (this.screenStream) {
            this.screenStream.getTracks().forEach(track => track.stop());
            this.screenStream = null;
        }

        // Close peer connections
        this.peerConnections.forEach((pc) => {
            try { pc.close(); } catch { }
        });
        this.peerConnections.clear();
        this.peers.clear();

        // Close the SFU session and drop its remote media elements. Any
        // offer still queued on the negotiation chain sees the session gone
        // and bails out.
        if (this._sfuSession) {
            try { this._sfuSession.close(); } catch { }
            this._sfuSession = null;
        }
        this._sfuOfferChain = null;
        this._sfuRemoteStreams.forEach((stream, key) => {
            const safeKey = this._sanitizePeerId(key);
            document.getElementById(`voice-audio-${safeKey}`)?.remove();
            document.getElementById(`voice-video-${safeKey}`)?.remove();
        });
        this._sfuRemoteStreams.clear();

        // Remove remote audio elements
        this.remoteStreams.forEach((stream, peerId) => {
            const safePeerId = this._sanitizePeerId(peerId);
            const audioEl = document.getElementById(`voice-audio-${safePeerId}`);
            if (audioEl) audioEl.remove();
            const videoEl = document.getElementById(`voice-video-${safePeerId}`);
            if (videoEl) videoEl.remove();
        });
        this.remoteStreams.clear();

        // Remove video elements
        document.getElementById('voice-video-local')?.remove();
        document.getElementById('voice-screen-share')?.remove();
        document.getElementById('voice-video-container')?.classList.add('hidden');

        // Reset state
        this.currentChannelId = null;
        this.isMuted = false;
        this.isDeafened = false;
        this.isVideoEnabled = false;
        this.isScreenSharing = false;
        this.isSpeaking = false;
        this._recordingActive = false;
        this._consented = false;
        this._pttMode = false;
        this._stopConnectionStatsPolling();
        if (this._turnRefreshTimer) {
            clearInterval(this._turnRefreshTimer);
            this._turnRefreshTimer = null;
        }
        this._removePttListeners();
        this._hideParticipantContextMenu();
        this._hideRecordingIndicator();
    },

    // ---- Issue 2: Runtime audio configurability ----

    async updateInputDevice(deviceId) {
        if (!this.localStream) return;
        const newStream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: deviceId }, ...this._getAudioConstraints() },
            video: false
        });
        const newTrack = newStream.getAudioTracks()[0];
        for (const [, pc] of this.peerConnections) {
            const sender = pc.getSenders().find(s => s.track?.kind === 'audio');
            if (sender) await sender.replaceTrack(newTrack);
        }
        this.localStream.getAudioTracks().forEach(t => t.stop());
        this.localStream = newStream;
    },

    async setOutputDevice(deviceId) {
        for (const [peerId] of this.remoteStreams) {
            const safePeerId = this._sanitizePeerId(peerId);
            const audioEl = document.getElementById(`voice-audio-${safePeerId}`);
            if (audioEl && typeof audioEl.setSinkId === 'function') {
                try {
                    await audioEl.setSinkId(deviceId);
                } catch (e) {
                    console.warn('Failed to set output device:', e);
                }
            }
        }
    },

    setNoiseSuppression(enabled) {
        this._getAudioConstraints = function() {
            return {
                deviceId: localStorage.getItem('plexichat-voice-mic')
                    ? { exact: localStorage.getItem('plexichat-voice-mic') } : undefined,
                echoCancellation: localStorage.getItem('plexichat-echo-cancellation') !== 'false',
                noiseSuppression: enabled,
                autoGainControl: true
            };
        };
    },

    setEchoCancellation(enabled) {
        this._getAudioConstraints = function() {
            return {
                deviceId: localStorage.getItem('plexichat-voice-mic')
                    ? { exact: localStorage.getItem('plexichat-voice-mic') } : undefined,
                echoCancellation: enabled,
                noiseSuppression: localStorage.getItem('plexichat-noise-suppression') !== 'false',
                autoGainControl: true
            };
        };
    },

setAcousticDefenseEnabled(enabled) {
         this._acousticDefenseEnabled = enabled;
         localStorage.setItem('plexichat-acoustic-defense', enabled ? 'true' : 'false');
         this._sendVoiceMessage(this.OPCODES.VOICE_SPEAKING, {
             channel_id: this.currentChannelId,
             acoustic_defense: enabled,
         });
         if (this.localStream && this.audioContext) {
             this._setupSpeakingDetection();
         }
     },

    setSelfMute(muted) {
        if (this.isMuted === muted) return;
        this.isMuted = muted;
        if (this.localStream) {
            this.localStream.getAudioTracks().forEach(track => {
                track.enabled = !this.isMuted;
            });
        }
        this._sendVoiceStateUpdate();
        this._updateVoiceUI();
        this._emitVoiceState();
    },

    // ---- Issue 3: Recording consent UI ----

    _handleRecordingUpdate(data) {
        const recording = data.recording;
        const consentedParticipants = data.consented_participants || [];

        this._recordingActive = recording;

        if (recording) {
            this._showRecordingIndicator();
            const localUserId = this._getLocalUserId();
            if (!consentedParticipants.includes(localUserId) && !this._consented) {
                this._showRecordingConsentModal();
            } else {
                this._consented = true;
            }
        } else {
            this._hideRecordingIndicator();
            this._consented = false;
        }
    },

    _showRecordingIndicator() {
        let indicator = document.getElementById('voice-recording-indicator');
        if (!indicator) {
            indicator = document.createElement('div');
            indicator.id = 'voice-recording-indicator';
            indicator.className = 'recording-indicator';
            indicator.innerHTML = '<span class="recording-dot"></span> Recording';
            const participants = document.getElementById('voice-participants');
            if (participants) {
                participants.parentNode.insertBefore(indicator, participants);
            }
        }
        indicator.classList.remove('hidden');
    },

    _hideRecordingIndicator() {
        const indicator = document.getElementById('voice-recording-indicator');
        if (indicator) indicator.classList.add('hidden');
    },

    _showRecordingConsentModal() {
        if (document.getElementById('recording-consent-modal')) return;
        const modal = document.createElement('div');
        modal.id = 'recording-consent-modal';
        modal.className = 'modal recording-consent-modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2><i class="ph ph-warning"></i> Recording in Progress</h2>
                </div>
                <div class="modal-body">
                    <p>This voice call is being recorded.</p>
                    <p>Do you consent to being recorded?</p>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-danger" id="recording-consent-leave">Leave Call</button>
                    <button class="btn btn-secondary" id="recording-consent-no">No</button>
                    <button class="btn btn-primary" id="recording-consent-yes">Yes</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('#recording-consent-yes').addEventListener('click', () => {
            this._consented = true;
            this._sendVoiceMessage(this.OPCODES.VOICE_STATE_UPDATE, {
                channel_id: this.currentChannelId,
                consented: true
            });
            modal.remove();
        });

        modal.querySelector('#recording-consent-no').addEventListener('click', () => {
            // H4: refusing recording must not hijack the caller's mute/deafen
            // state. Consent is tracked on its own flag (and echoed to the
            // server), so declining a recording keeps the user's existing
            // audio controls intact — they can mute themselves or Leave Call.
            this._consented = false;
            this._sendVoiceMessage(this.OPCODES.VOICE_STATE_UPDATE, {
                channel_id: this.currentChannelId,
                consented: false
            });
            window.showToast('You did not consent to being recorded.', 'warning');
            modal.remove();
        });

        modal.querySelector('#recording-consent-leave').addEventListener('click', () => {
            this.leaveChannel();
            modal.remove();
        });

        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.remove());
    },

    // ---- Issue 4: Push-to-talk ----

    togglePttMode() {
        this._pttMode = !this._pttMode;
        if (this._pttMode) {
            this._setupPttListeners();
            this.isMuted = true;
            if (this.localStream) {
                this.localStream.getAudioTracks().forEach(track => { track.enabled = false; });
            }
            this._sendVoiceStateUpdate();
            this._updateVoiceUI();
            this._emitVoiceState();
        } else {
            this._removePttListeners();
        }
    },

    /**
     * True when a key event originated in a text-entry context, so push-to-talk
     * can ignore it. The handler is bound to `document`, so without this check
     * typing "v" in the composer unmuted the microphone AND still inserted the
     * character; the same applied to any focused input, textarea or
     * contenteditable, including the search box and settings forms.
     * @param {KeyboardEvent} e
     * @returns {boolean}
     */
    _isTypingTarget(e) {
        const target = e.target;
        if (!target || !target.tagName) return false;
        const tag = target.tagName.toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        return target.isContentEditable === true;
    },

    _setupPttListeners() {
        this._removePttListeners();
        this._pttKeyDownHandler = (e) => {
            if (e.code !== this._pttKey || !this._pttMode) return;
            if (this._isTypingTarget(e)) return;
            // PTT is a held-key interaction, so stop the browser scrolling or
            // quick-finding on the same key.
            e.preventDefault();
            this.setSelfMute(false);
        };
        this._pttKeyUpHandler = (e) => {
            if (e.code !== this._pttKey || !this._pttMode) return;
            if (this._isTypingTarget(e)) return;
            e.preventDefault();
            this.setSelfMute(true);
        };
        document.addEventListener('keydown', this._pttKeyDownHandler);
        document.addEventListener('keyup', this._pttKeyUpHandler);
    },

    _removePttListeners() {
        if (this._pttKeyDownHandler) {
            document.removeEventListener('keydown', this._pttKeyDownHandler);
            this._pttKeyDownHandler = null;
        }
        if (this._pttKeyUpHandler) {
            document.removeEventListener('keyup', this._pttKeyUpHandler);
            this._pttKeyUpHandler = null;
        }
    },

    // ---- Issue 5: Participant context menu ----

    _showParticipantContextMenu(e, peerId) {
        e.preventDefault();
        this._hideParticipantContextMenu();

        const menu = document.createElement('div');
        menu.id = 'voice-context-menu';
        menu.className = 'voice-context-menu';
        menu.style.left = e.clientX + 'px';
        menu.style.top = e.clientY + 'px';

        const username = peerId === 'local' ? (AppState.currentUser?.username || 'You') : 'User';
        const isMuted = this.remoteStreams.has(peerId) && document.getElementById(`voice-audio-${this._sanitizePeerId(peerId)}`)?.muted;

        menu.innerHTML = `
            <div class="voice-context-menu-item" data-action="mute">
                ${isMuted ? 'Unmute' : 'Mute'} @${window.escapeHtml(username)}
            </div>
            <div class="voice-context-menu-item" data-action="volume">
                Adjust Volume
                <input type="range" min="0" max="200" value="100" class="voice-volume-slider" data-peer="${window.escapeAttribute(peerId)}">
            </div>
            <div class="voice-context-menu-item" data-action="profile">View Profile</div>
        `;

        menu.querySelector('[data-action="mute"]').addEventListener('click', () => {
            const audioEl = document.getElementById(`voice-audio-${this._sanitizePeerId(peerId)}`);
            if (audioEl) {
                audioEl.muted = !audioEl.muted;
            }
            this._hideParticipantContextMenu();
        });

        menu.querySelector('.voice-volume-slider')?.addEventListener('input', (ev) => {
            const volumeEl = document.getElementById(`voice-audio-${this._sanitizePeerId(peerId)}`);
            if (volumeEl) {
                volumeEl.volume = ev.target.value / 100;
            }
        });

        menu.querySelector('[data-action="profile"]').addEventListener('click', () => {
            if (typeof showUserProfile === 'function') {
                showUserProfile(peerId);
            }
            this._hideParticipantContextMenu();
        });

        document.body.appendChild(menu);

        this._contextMenuDismissHandler = (ev) => {
            if (!menu.contains(ev.target)) {
                this._hideParticipantContextMenu();
            }
        };
        // Deferring the bind by a tick is what stops the same click that opened
        // the menu from immediately dismissing it. It also opened a leak: hide()
        // ran (on disconnect, or on the next right-click) before this timer
        // fired, cleared the handler reference, and then the timer attached a
        // document listener that nothing would ever remove. Keep the timer id
        // so hide() can cancel it, and re-check that the menu is still live.
        this._contextMenuBindTimer = setTimeout(() => {
            this._contextMenuBindTimer = null;
            if (!this._contextMenuDismissHandler || !menu.isConnected) return;
            document.addEventListener('click', this._contextMenuDismissHandler);
        }, 0);
    },

    _hideParticipantContextMenu() {
        // Cancel a pending bind first, otherwise it attaches a listener after
        // this cleanup has already run.
        if (this._contextMenuBindTimer) {
            clearTimeout(this._contextMenuBindTimer);
            this._contextMenuBindTimer = null;
        }
        const menu = document.getElementById('voice-context-menu');
        if (menu) menu.remove();
        if (this._contextMenuDismissHandler) {
            document.removeEventListener('click', this._contextMenuDismissHandler);
            this._contextMenuDismissHandler = null;
        }
    },

    // ---- Issue 6: Voice activity meter ----

    _setupVolumeBars() {
    },

    // ---- Issue 7: Connection quality display ----

    _startConnectionStatsPolling() {
        this._stopConnectionStatsPolling();
        this._connectionStatsInterval = setInterval(() => this._pollConnectionStats(), 5000);
    },

    _stopConnectionStatsPolling() {
        if (this._connectionStatsInterval) {
            clearInterval(this._connectionStatsInterval);
            this._connectionStatsInterval = null;
        }
    },

    async _pollConnectionStats() {
        for (const [peerId, pc] of this.peerConnections) {
            try {
                const stats = await pc.getStats();
                let rtt, packetLoss, jitter, bitrate;
                stats.forEach(report => {
                    if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                        rtt = report.currentRoundTripTime * 1000;
                    }
                    if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                        packetLoss = report.packetsLost / (report.packetsReceived || 1);
                        jitter = report.jitter * 1000;
                    }
                    if (report.type === 'outbound-rtp' && report.kind === 'audio') {
                        bitrate = report.bitrate || (report.bytesSent / (report.timestamp - report.lastTimestamp || 1) * 8);
                    }
                });
                this._connectionQuality.set(peerId, { rtt: Math.round(rtt || 0), packetLoss: Math.round((packetLoss || 0) * 100), jitter: Math.round(jitter || 0) });
                this._sendVoiceMessage(26, {
                    channel_id: this.currentChannelId,
                    peer_id: peerId,
                    rtt: Math.round(rtt || 0),
                    packet_loss: Math.round((packetLoss || 0) * 100),
                    jitter: Math.round(jitter || 0),
                    bitrate: Math.round(bitrate || 0)
                });
                this._updateParticipantQuality(peerId);
            } catch { /* ignore */ }
        }
    },

    _updateParticipantQuality(peerId) {
        const quality = this._connectionQuality.get(peerId);
        if (!quality) return;
        let color = 'green';
        if (quality.rtt > 150 || quality.packetLoss > 5) color = 'red';
        else if (quality.rtt > 50 || quality.packetLoss > 2) color = 'yellow';
        const el = document.querySelector(`[data-voice-user="${this._sanitizePeerId(peerId)}"] .voice-quality-dot`);
        if (el) el.style.background = color;
    },

    // ---- Issue 9: TURN credential refresh ----

    startTurnRefresh() {
        if (this._turnRefreshTimer) clearInterval(this._turnRefreshTimer);
        this._turnRefreshTimer = setInterval(async () => {
            try {
                const response = await fetch(`${PlexiAPI.baseUrl}/voice/ice-servers`, {
                    headers: {
                        'Authorization': `Bearer ${PlexiAPI?.token || window.PLEXICHAT_TOKEN || ''}`
                    }
                });
                if (response.ok) {
                    const iceData = await response.json();
                    if (iceData.ice_servers && iceData.ice_servers.length > 0) {
                        const newIceServers = iceData.ice_servers;
                        this.iceServers = newIceServers;
                        for (const [_, pc] of this.peerConnections) {
                            try {
                                await pc.setConfiguration({ iceServers: newIceServers });
                            } catch { /* ignore */ }
                        }
                    }
                }
            } catch (e) {
                console.warn('Failed to refresh ICE servers:', e);
            }
        }, 30 * 60 * 1000);
    },

    // ---- Issue 10: Video layout controls ----

    toggleVideoFullscreen() {
        const container = document.getElementById('voice-video-container');
        if (!container) return;
        if (document.fullscreenElement) {
            document.exitFullscreen();
        } else {
            container.requestFullscreen();
        }
    },

    toggleVideoLayout() {
        this._videoLayoutGrid = !this._videoLayoutGrid;
        const container = document.getElementById('voice-video-container');
        if (!container) return;
        container.style.display = this._videoLayoutGrid ? 'grid' : 'flex';
    },

    // ---- Issue 11: AudioContext fallback ----
};

// Initialize on load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => VoiceManager.init());
} else {
    VoiceManager.init();
}

// Expose to window for cross-chunk access (Vite ESM isolation)
window.VoiceManager = VoiceManager;
