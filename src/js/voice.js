/**
 * Plexichat Voice/Video/Screen Share Module
 * Multi-peer (mesh) WebRTC using the gateway for signaling.
 */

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

    // ICE servers (STUN/TURN) - fetched from server, with fallback
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun3.l.google.com:19302' }
    ],
    iceServersFetched: false,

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
     * Initialize voice manager
     */
    init() {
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
            showToast('Voice chat requires HTTPS. Please access the site via HTTPS.', 'error');
            return;
        }

        // Check if mediaDevices is available
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            // On HTTPS but mediaDevices not available - likely self-signed cert issue
            // or browser doesn't support WebRTC
            const apiUrl = window.PLEXICHAT_API_URL || '';
            let serverHost = '';
            try {
                serverHost = apiUrl ? new URL(apiUrl).origin : '';
            } catch (e) {
                serverHost = apiUrl.replace(/\/api\/v1$/, '');
            }

            if (window.location.protocol === 'https:') {
                showToast('Voice chat requires accepting the server certificate first.', 'warning');
                this._showCertificateInstructions(apiUrl ? new URL(apiUrl).origin : window.location.origin);
            } else {
                showToast('Voice chat is not available. Your browser may not support WebRTC.', 'error');
            }
            return;
        }

        // Additional check for secure context
        if (!window.isSecureContext && !isLocalhost) {
            showToast('Voice chat requires a secure context (HTTPS or localhost).', 'error');
            return;
        }

        // Leave current channel if in one
        if (this.currentChannelId) {
            await this.leaveChannel();
        }

        try {
            // Fetch ICE servers from server (includes TURN credentials)
            try {
                const apiUrl = window.PLEXICHAT_API_URL || '';
                const iceResponse = await fetch(`${apiUrl}/voice/ice-servers`, {
                    headers: {
                        'Authorization': `Bearer ${PlexiAPI?.token || window.PLEXICHAT_TOKEN || ''}`
                    }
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
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                },
                video: false
            });

            this.currentChannelId = channelId;

            // Send voice connect to server
            this._sendVoiceMessage(this.OPCODES.VOICE_CONNECT, {
                channel_id: channelId
            });

            // Setup speaking detection
            this._setupSpeakingDetection();

            // Update UI
            this._updateVoiceUI();
            showToast('Joined voice channel', 'success');

        } catch (err) {
            console.error('Failed to join voice channel:', err);
            if (err.name === 'NotAllowedError') {
                showToast('Microphone access denied. Please allow microphone access to use voice chat.', 'error');
            } else if (err.name === 'NotFoundError') {
                showToast('No microphone found. Please connect a microphone to use voice chat.', 'error');
            } else {
                showToast('Failed to join voice channel: ' + err.message, 'error');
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
        showToast('Left voice channel', 'info');
    },

    /**
     * Toggle microphone mute
     */
    toggleMute() {
        if (!this.localStream) return;

        this.isMuted = !this.isMuted;
        this.localStream.getAudioTracks().forEach(track => {
            track.enabled = !this.isMuted;
        });

        this._sendVoiceStateUpdate();
        this._updateVoiceUI();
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
                            try { pc.removeTrack(sender); } catch (e) { }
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
                showToast('Camera access denied', 'error');
            } else {
                showToast('Failed to access camera: ' + err.message, 'error');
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
                                try { pc.removeTrack(sender); } catch (e) { }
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
                showToast('Failed to share screen: ' + err.message, 'error');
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
        const me = parseInt(this._getLocalUserId() || '0', 10);
        const peer = parseInt(String(peerUserId) || '0', 10);
        if (!me || !peer) return true;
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
                // Let state updates handle peer removal; just refresh UI.
                this._updateVoiceParticipants();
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
     * Handle incoming SDP answer from server
     */
    async handleSDPOffer(data) {
        try {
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

    /**
     * Handle voice server update from server (connection info)
     */
    handleVoiceServerUpdate(data) {
        console.log('Voice server update received:', data);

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

        const participantEl = document.querySelector(`[data-voice-user="${userId}"]`);
        if (participantEl) {
            participantEl.classList.toggle('speaking', speaking);
        }
    },

    /**
     * Setup speaking detection using audio analysis
     * AudioContext is created here after user gesture (joining voice channel)
     * to avoid autoplay policy violations
     */
    _setupSpeakingDetection() {
        if (!this.localStream) return;

        // Cleanup existing detection if any
        if (this.speakingCheckInterval) {
            clearInterval(this.speakingCheckInterval);
            this.speakingCheckInterval = null;
        }
        if (this.audioContext) {
            try {
                this.audioContext.close().catch(e => console.warn('Error closing AudioContext:', e));
            } catch (e) { }
            this.audioContext = null;
        }

        try {
            // Create AudioContext only after user interaction (joining voice)
            // This avoids "AudioContext was prevented from starting automatically" warning
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) {
                console.warn('AudioContext not supported in this browser');
                return;
            }
            this.audioContext = new AudioContextClass();

            // Resume AudioContext if it's in suspended state (required by some browsers)
            if (this.audioContext.state === 'suspended') {
                this.audioContext.resume().catch(err => {
                    console.warn('Failed to resume AudioContext:', err);
                });
            }

            this.analyser = this.audioContext.createAnalyser();
            this.analyser.fftSize = 256;

            if (!this.localStream || this.localStream.getAudioTracks().length === 0) {
                console.warn('No audio tracks available for speaking detection');
                return;
            }

            const source = this.audioContext.createMediaStreamSource(this.localStream);
            source.connect(this.analyser);

            const dataArray = new Uint8Array(this.analyser.frequencyBinCount);

            // Optimization: Use a simpler volume calculation and slower interval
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

                this.analyser.getByteFrequencyData(dataArray);
                
                // Optimized loop to calculate average volume
                let sum = 0;
                // Only sample every 4th bin to save CPU (sufficient for voice detection)
                for (let i = 0; i < dataArray.length; i += 4) {
                    sum += dataArray[i];
                }
                const average = sum / (dataArray.length / 4) / 255;

                const wasSpeaking = this.isSpeaking;
                // Use a slightly higher threshold to avoid noise
                this.isSpeaking = average > this.speakingThreshold;

                if (wasSpeaking !== this.isSpeaking) {
                    this._sendSpeakingState(this.isSpeaking);
                    this._updateLocalSpeakingUI();
                }
            }, 200); // Reduced frequency from 100ms to 200ms
        } catch (err) {
            console.warn('Failed to setup speaking detection:', err);
            this.audioContext = null;
            this.analyser = null;
        }
    },

    /**
     * Send speaking state to server
     */
    _sendSpeakingState(speaking) {
        this._sendVoiceMessage(this.OPCODES.VOICE_SPEAKING, {
            channel_id: this.currentChannelId,
            speaking: speaking
        });
    },

    /**
     * Send voice state update to server
     */
    _sendVoiceStateUpdate() {
        if (!AppState.ws || AppState.ws.readyState !== WebSocket.OPEN) return;

        AppState.ws.send(JSON.stringify({
            op: this.OPCODES.VOICE_STATE_UPDATE,
            d: {
                channel_id: this.currentChannelId,
                self_mute: this.isMuted,
                self_deaf: this.isDeafened,
                self_video: this.isVideoEnabled,
                self_stream: this.isScreenSharing
            }
        }));
    },

    /**
     * Send voice message via WebSocket
     */
    _sendVoiceMessage(opcode, data) {
        if (!AppState.ws || AppState.ws.readyState !== WebSocket.OPEN) return;

        AppState.ws.send(JSON.stringify({
            op: opcode,
            d: data
        }));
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
            try { pc.close(); } catch (e) { }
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
                <div class="voice-participants" id="voice-participants"></div>
                <div class="voice-controls">
                    <button class="voice-btn" id="voice-mute-btn" title="Mute">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/></svg>
                    </button>
                    <button class="voice-btn" id="voice-deafen-btn" title="Deafen">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/></svg>
                    </button>
                    <button class="voice-btn" id="voice-video-btn" title="Video">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg>
                    </button>
                    <button class="voice-btn" id="voice-screen-btn" title="Share Screen">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 18c1.1 0 1.99-.9 1.99-2L22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z"/></svg>
                    </button>
                    <button class="voice-btn danger" id="voice-disconnect-btn" title="Disconnect">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08c-.18-.17-.29-.42-.29-.7 0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/></svg>
                    </button>
                </div>
            `;

            const userPanel = document.querySelector('.user-panel');
            if (userPanel) {
                userPanel.parentNode.insertBefore(voicePanel, userPanel);
            }

            // Setup button handlers
            document.getElementById('voice-mute-btn')?.addEventListener('click', () => this.toggleMute());
            document.getElementById('voice-deafen-btn')?.addEventListener('click', () => this.toggleDeafen());
            document.getElementById('voice-video-btn')?.addEventListener('click', () => this.toggleVideo());
            document.getElementById('voice-screen-btn')?.addEventListener('click', () => this.toggleScreenShare());
            document.getElementById('voice-disconnect-btn')?.addEventListener('click', () => this.leaveChannel());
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
    _updateLocalSpeakingUI() {
        const localParticipant = document.querySelector('[data-voice-user="local"]');
        if (localParticipant) {
            localParticipant.classList.toggle('speaking', this.isSpeaking);
        }
    },

    /**
     * Update voice participants list
     */
    _updateVoiceParticipants() {
        const container = document.getElementById('voice-participants');
        if (!container) return;

        container.innerHTML = '';

        // Add local user
        if (this.currentChannelId) {
            const localEl = document.createElement('div');
            localEl.className = 'voice-participant';
            localEl.dataset.voiceUser = 'local';
            localEl.innerHTML = `
                <div class="voice-participant-avatar" style="background: ${getAvatarColor(AppState.currentUser?.id)}"></div>
                <span class="voice-participant-name">${escapeHtml(AppState.currentUser?.username || 'You')}</span>
                ${this.isMuted ? '<span class="voice-participant-muted">🔇</span>' : ''}
            `;
            container.appendChild(localEl);
        }

        // Add remote participants
        this.remoteStreams.forEach((stream, peerId) => {
            const safePeerId = this._sanitizePeerId(peerId);
            const el = document.createElement('div');
            el.className = 'voice-participant';
            el.dataset.voiceUser = safePeerId;
            el.innerHTML = `
                <div class="voice-participant-avatar" style="background: ${getAvatarColor(safePeerId)}"></div>
                <span class="voice-participant-name">User</span>
            `;
            container.appendChild(el);
        });
    },

    /**
     * Attempt to reconnect after connection failure
     */
    async _attemptReconnect() {
        const channelId = this.currentChannelId;
        this._cleanup();

        // Wait a bit before reconnecting
        await new Promise(resolve => setTimeout(resolve, 2000));

        if (channelId) {
            await this.joinChannel(channelId);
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
                    <h2>⚠️ Voice Chat Setup Required</h2>
                    <button class="close-btn" data-close>&times;</button>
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
            try { pc.close(); } catch (e) { }
        });
        this.peerConnections.clear();
        this.peers.clear();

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
    }
};

// Initialize on load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => VoiceManager.init());
} else {
    VoiceManager.init();
}

// Expose to window for cross-chunk access (Vite ESM isolation)
window.VoiceManager = VoiceManager;
