import { stringifySnowflakeIds, normalizeIceServers, redactVoiceCredentialsForLog } from './ids.js';
import { readStorage } from '../storage.js';
// Voice state and the method groups merged onto VoiceManager by voice.js.
// Signalling, speaking detection and reconnects.

// A single VOICE_SERVER_UPDATE used to open one peer connection per array
// entry. Bound both the id lengths and the number we will act on.
const MAX_PEERS_PER_UPDATE = 64;
const MAX_VOICE_ID_LENGTH = 64;

// Quality frames name a peer but are not peer-creating; without a bound a
// hostile stream of them grew _connectionQuality without limit. Keep the
// telemetry map bounded by evicting the oldest entry when it fills.
const MAX_TRACKED_QUALITY_PEERS = 128;

// Speaking flags retained for strip rebuilds are likewise server-driven;
// cap the retained set (only currently-speaking peers are stored) so a
// stream of speaking frames for churned ids cannot grow it without bound.
const MAX_TRACKED_SPEAKING_PEERS = 128;

// Quality / speaking frames are telemetry from the server, not trusted numbers.
// A NaN, Infinity, negative or huge value used to be stored or written to an
// inline width style. Clamp every field to its real-world range.
function clampVoiceNumber(value, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.min(max, Math.max(min, n));
}

export function createSessionMethods() {
    return {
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

        // Someone joined our current channel: ensure peer connection. Only a
        // real scalar id may open one — a missing/structured `user_id` used to
        // stringify to "undefined"/"[object Object]" and create a bogus peer.
        const validUserId = typeof userId === 'string' || typeof userId === 'number';
        if (validUserId && String(channelId) === String(this.currentChannelId) &&
            String(userId) !== this._getLocalUserId()) {
            this._ensurePeerConnection(String(userId));
        }

        this._updateVoiceParticipants();
    },

handleQualityUpdate(data) {
        const rawId = data.peer_id || data.from_user_id;
        if (typeof rawId !== 'string' && typeof rawId !== 'number') return;
        const peerId = String(rawId);
        if (!peerId || peerId.length > MAX_VOICE_ID_LENGTH) return;
        this._setPeerQuality(peerId, {
            rtt: clampVoiceNumber(data.rtt, 0, 60000),
            packetLoss: clampVoiceNumber(data.packet_loss, 0, 100),
            jitter: clampVoiceNumber(data.jitter, 0, 60000)
        });
        this._updateParticipantQuality(peerId);
    },

    // Single choke point for telemetry writes. The local stats poller and the
    // server quality frames both land here, so the peer cap is enforced no
    // matter which path produced the numbers. Without this, churning peer ids
    // through the poller grew _connectionQuality without limit.
    _setPeerQuality(peerId, quality) {
        const map = this._connectionQuality;
        if (!map.has(peerId) && map.size >= MAX_TRACKED_QUALITY_PEERS) {
            const oldest = map.keys().next().value;
            if (oldest !== undefined) map.delete(oldest);
        }
        map.set(peerId, quality);
    },

handleVoiceServerUpdate(data) {
        console.log('Voice server update received:', redactVoiceCredentialsForLog(data));

        // The join is acknowledged: stop the watchdog that would otherwise
        // tear the channel down on a slow but working connection.
        this._clearConnectWatchdog();
        // A new acknowledgement means the session is healthy again. Clear the
        // one-shot drop announcement so a later drop can be surfaced anew.
        this._resetVoiceDropAnnouncer();

        // Update ICE servers if provided, after bounding the list.
        const normalizedIce = normalizeIceServers(data.ice_servers);
        if (normalizedIce) {
            this.iceServers = normalizedIce;
            this.iceServersFetched = true;
            console.log('Updated ICE servers from server:', this.iceServers.length);
        }

        // Store session ID if provided. Bound it: the value is server data and
        // is only an opaque handle, so a huge string has no legitimate use.
        if (data.session_id != null) {
            const sid = String(data.session_id);
            if (sid.length <= 128) this.voiceSessionId = sid;
        }

        // Connect to all existing peers (mesh). The list is server-provided;
        // without a bound one update could spin up thousands of peer
        // connections and exhaust memory / the socket. Reject malformed ids and
        // de-duplicate before doing any expensive WebRTC work.
        const peers = Array.isArray(data.peers) ? data.peers : [];
        const seen = new Set();
        let connected = 0;
        for (const rawId of peers) {
            if (connected >= MAX_PEERS_PER_UPDATE) break;
            if (typeof rawId !== 'string' && typeof rawId !== 'number') continue;
            const peerId = String(rawId);
            if (!peerId || peerId.length > MAX_VOICE_ID_LENGTH || seen.has(peerId)) continue;
            seen.add(peerId);
            if (this._ensurePeerConnection(peerId)) connected += 1;
        }
        this._updateVoiceParticipants();

        // Announce the accepted join through one deduplicated polite region
        // instead of rewriting the text on every acknowledgement.
        this._announceVoiceConnect?.();
        const statusEl = document.getElementById('voice-connection-status');
        if (statusEl) {
            statusEl.className = 'voice-status connected';
        }
    },

handleSpeakingUpdate(data) {
        const rawId = data.user_id;
        if (typeof rawId !== 'string' && typeof rawId !== 'number') return;
        const idStr = String(rawId);
        if (!idStr || idStr.length > MAX_VOICE_ID_LENGTH) return;
        const speaking = data.speaking === true;

        // Retain the flag in the model, not just the paint below: speaking
        // frames are edge-triggered, so a later strip rebuild must be able
        // to repaint a still-speaking peer without waiting for their next
        // edge. Only peers with a live remote stream are retained, and the
        // map holds only currently-speaking peers, capped like quality.
        if (this._remoteSpeaking && typeof this._remoteSpeaking.set === 'function' &&
            this.remoteStreams && typeof this.remoteStreams.has === 'function' &&
            this.remoteStreams.has(idStr)) {
            if (speaking) {
                if (!this._remoteSpeaking.has(idStr) &&
                    this._remoteSpeaking.size >= MAX_TRACKED_SPEAKING_PEERS) {
                    const oldest = this._remoteSpeaking.keys().next().value;
                    if (oldest !== undefined) this._remoteSpeaking.delete(oldest);
                }
                this._remoteSpeaking.set(idStr, true);
            } else if (typeof this._remoteSpeaking.delete === 'function') {
                this._remoteSpeaking.delete(idStr);
            }
        }

        const safePeerId = this._sanitizePeerId(idStr);
        const participantEl = document.querySelector(`[data-voice-user="${safePeerId}"]`);
        if (participantEl) {
            this._setParticipantSpeaking(participantEl, speaking);
            const fill = participantEl.querySelector('.voice-volume-fill');
            if (fill && data.volume !== undefined) {
                // The mic-level meter repaints on every frame: keep the
                // decorative bar hidden from assistive tech rather than
                // exposing a value that would flood announcements.
                const bar = fill.parentElement;
                if (bar && bar.classList.contains('voice-volume-bar') &&
                    bar.getAttribute('aria-hidden') !== 'true') {
                    bar.setAttribute('aria-hidden', 'true');
                }
                const volume = clampVoiceNumber(data.volume, 0, 1);
                const pct = Math.round(volume * 100);
                fill.style.width = pct + '%';
            }
        }
    },

_setupSpeakingDetection() {
         if (!this.localStream) return;

         // Re-read the saved acoustic-defense preference for this
         // session (setAcousticDefenseEnabled writes storage before
         // calling here, so a mid-session toggle still takes effect):
         // the cached flag is otherwise only seeded at init/cleanup,
         // so a change from another tab after the last cleanup would
         // leave this session's analyser/threshold on the old value.
         this._acousticDefenseEnabled = readStorage('plexichat-acoustic-defense', 'false') === 'true';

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

_sendSpeakingState(speaking, volume) {
        this._sendVoiceMessage(this.OPCODES.VOICE_SPEAKING, {
            channel_id: this.currentChannelId,
            speaking: speaking,
            volume: volume || 0
        });
    },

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

_sendVoiceMessage(opcode, data) {
        if (!AppState.ws || AppState.ws.readyState !== WebSocket.OPEN) return;

        // Signaling payloads carry channel_id / target_user_id / peer_id;
        // stringify them at this single choke point so every caller is safe.
        AppState.ws.send(JSON.stringify(stringifySnowflakeIds({
            op: opcode,
            d: data
        })));
    },

_iceFetchSignal(ms) {
        try {
            return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
                ? AbortSignal.timeout(ms)
                : undefined;
        } catch {
            return undefined;
        }
    },

_clearConnectWatchdog() {
        if (this._connectWatchdog) {
            clearTimeout(this._connectWatchdog);
            this._connectWatchdog = null;
        }
    },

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

_setupWebSocketHandlers() {
        // These will be called from websocket.js handleMessage
        window.VoiceManager = this;
    },

_sanitizePeerId(peerId) {
        // Only allow alphanumeric, dash, underscore
        return String(peerId).replace(/[^a-zA-Z0-9_-]/g, '');
    },

_addRemoteAudio(peerId, stream) {
        const safePeerId = this._sanitizePeerId(peerId);
        let audioEl = document.getElementById(`voice-audio-${safePeerId}`);
        if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.id = `voice-audio-${safePeerId}`;
            audioEl.autoplay = true;
            audioEl.muted = this.isDeafened;
            audioEl.setAttribute('aria-label', 'Remote voice audio');
            document.body.appendChild(audioEl);
        }
        audioEl.srcObject = stream;
        // A peer joining after a speaker switch would otherwise play on
        // the default sink while every earlier peer uses the chosen
        // device. Apply the latest requested sink here; setOutputDevice
        // serialized switches do not cover elements born after they ran.
        // Fire-and-forget: this runs from ontrack, not the switch chain.
        // Seed from the saved picker preference on the first element of a
        // session that has seen no switch yet: _outputDeviceId is only
        // recorded by setOutputDevice, so without this a reload left every
        // joining peer (mesh and SFU alike) on the default sink while the
        // picker named the saved device. An explicit switch to '' records
        // a string, so the seed never resurrects it.
        if (this._outputDeviceId === undefined) {
            this._outputDeviceId = readStorage('plexichat-voice-speaker', '') || '';
        }
        const outputDeviceId = this._outputDeviceId;
        if (outputDeviceId && typeof audioEl.setSinkId === 'function' &&
            audioEl.sinkId !== outputDeviceId) {
            try {
                const applied = audioEl.setSinkId(outputDeviceId);
                if (applied && typeof applied.catch === 'function') {
                    applied.catch((e) => console.warn('Failed to set output device:', e));
                }
            } catch (e) {
                console.warn('Failed to set output device:', e);
            }
        }
    },

_removeRemoteStream(peerId) {
        this.remoteStreams.delete(String(peerId));
        // A departed peer is no longer speaking here; drop the retained
        // flag so a later rebuild/rejoin cannot resurrect it.
        if (this._remoteSpeaking && typeof this._remoteSpeaking.delete === 'function') {
            this._remoteSpeaking.delete(String(peerId));
        }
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
        // Drop this peer's telemetry too, otherwise removed peers keep their
        // entries alive in these maps until the whole session is torn down.
        this._connectionQuality.delete(peerId);
        this._peerReconnectAttempts.delete(peerId);
        this._peerAudioElements.delete(peerId);
        this._removeRemoteStream(peerId);
    },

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
            videoEl.setAttribute('aria-label', 'Your camera preview');
            container.appendChild(videoEl);
        }
        videoEl.srcObject = stream;
        container.classList.remove('hidden');
    },

_hideLocalVideo() {
        const videoEl = document.getElementById('voice-video-local');
        if (videoEl) {
            videoEl.srcObject = null;
            videoEl.remove();
        }

        const container = document.getElementById('voice-video-container');
        if (container && container.children.length === 0) {
            container.classList.add('hidden');
        }
    },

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
            videoEl.setAttribute('aria-label', 'Remote video');
            container.appendChild(videoEl);
        }
        videoEl.srcObject = stream;
        container.classList.remove('hidden');
    }
    };
}
