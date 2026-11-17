// Voice state and the method groups merged onto VoiceManager by voice.js.
// Voice UI, recording and participant menus.
import { normalizeIceServers } from './ids.js';

export function createUiMethods() {
    return {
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

_setupVolumeBars() {
    },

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
                // Go through the bounded setter so locally-polled stats cannot
                // grow the telemetry map past the server-frame cap.
                this._setPeerQuality(peerId, { rtt: Math.round(rtt || 0), packetLoss: Math.round((packetLoss || 0) * 100), jitter: Math.round(jitter || 0) });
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
                    const newIceServers = normalizeIceServers(iceData && iceData.ice_servers);
                    if (newIceServers) {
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
    }
    };
}
