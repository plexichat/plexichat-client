// Voice state and the method groups merged onto VoiceManager by voice.js.
// Media capture, video surfaces and device controls.
import { readStorage, writeStorage } from '../storage.js';
import { openModal, closeModal } from '../ui/modal.js';
import { createVoiceConnectionAnnouncer, createVoiceDropAnnouncer } from './media-permission.js';

// The participant strip is windowed: signalling already caps peers opened per
// update (session.js MAX_PEERS_PER_UPDATE), but frames from several updates can
// accumulate in remoteStreams. Only the first N peers get a DOM row so a busy
// call cannot grow the strip without bound.
const MAX_VOICE_PARTICIPANTS = 64;

export function createMediaMethods() {
    return {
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
            videoEl.setAttribute('aria-label', 'Shared screen');
            container.appendChild(videoEl);
        }
        videoEl.srcObject = stream;
        container.classList.remove('hidden');
    },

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
                    <span class="voice-status" id="voice-connection-status" role="status" aria-live="polite">Connecting...</span>
                </div>
                <div id="voice-recording-indicator" class="recording-indicator hidden">
                    <span class="recording-dot"></span> Recording
                </div>
                <div class="voice-participants" id="voice-participants" role="list" aria-label="Voice participants" tabindex="0"></div>
                <div class="voice-controls">
                    <button class="voice-btn" id="voice-ptt-btn" title="Push to Talk" aria-label="Push to Talk" aria-pressed="false">
                        <i class="ph ph-keyboard"></i>
                    </button>
                    <button class="voice-btn" id="voice-video-btn" title="Video" aria-label="Video" aria-pressed="false">
                        <i class="ph ph-video-camera"></i>
                    </button>
                    <button class="voice-btn" id="voice-screen-btn" title="Share Screen" aria-label="Share Screen" aria-pressed="false">
                        <i class="ph ph-monitor"></i>
                    </button>
                    <button class="voice-btn" id="voice-fullscreen-btn" title="Fullscreen Video" aria-label="Fullscreen Video" aria-pressed="false">
                        <i class="ph ph-arrows-out"></i>
                    </button>
                    <button class="voice-btn danger" id="voice-disconnect-btn" title="Disconnect" aria-label="Disconnect">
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
            // Fullscreen is a toggle: keep its pressed state (and icon-only
            // name) in sync with the real fullscreen element, including exits
            // via Esc or the browser UI, not just clicks on this button.
            document.addEventListener('fullscreenchange', () => this._syncVoiceFullscreenBtn());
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

_syncVoiceFullscreenBtn() {
        const btn = document.getElementById('voice-fullscreen-btn');
        if (!btn) return;
        const container = document.getElementById('voice-video-container');
        const active = Boolean(container && document.fullscreenElement && document.fullscreenElement === container);
        btn.setAttribute('aria-pressed', String(active));
        // Keep the icon-only accessible name in sync so a pressed toggle does
        // not keep announcing the action that starts fullscreen again.
        const label = active ? 'Exit fullscreen video' : 'Fullscreen Video';
        btn.setAttribute('aria-label', label);
        btn.title = label;
    },

_emitVoiceState() {
        try {
            window.dispatchEvent(new CustomEvent('voice-state-changed', {
                detail: { muted: this.isMuted, deafened: this.isDeafened }
            }));
        } catch { /* no-op */ }
    },

_updateVoiceUI() {
        const voicePanel = document.getElementById('voice-panel');
        if (!voicePanel) return;

        // A join in flight has not been accepted yet: show the panel with a
        // "Joining..." label, but do not mark the channel as connected.
        const joining = this._joinInProgress && !this.currentChannelId;
        if (this.currentChannelId || this._joinInProgress) {
            voicePanel.classList.remove('hidden');

            const statusEl = document.getElementById('voice-connection-status');
            if (statusEl) {
                if (joining) {
                    // The status span is a polite live region and this paint
                    // runs on every voice event (mute/deafen/PTT toggles,
                    // participant refreshes) while the join is pending.
                    // Rewriting identical copy replaces its text node and
                    // re-announces "Joining...", so only a real change may
                    // reach the region.
                    if (statusEl.textContent !== 'Joining...') statusEl.textContent = 'Joining...';
                    statusEl.className = 'voice-status joining';
                } else if (statusEl.classList.contains('joining')) {
                    // The join was accepted; hand the status back to the normal
                    // connection flow (server ack / watchdog) from "Connecting...".
                    statusEl.textContent = 'Connecting...';
                    statusEl.className = 'voice-status';
                }
            }

            // Update channel name
            const channelName = voicePanel.querySelector('.voice-channel-name');
            const lookupId = this.currentChannelId || this._joiningChannelId;
            const channel = AppState.channels?.[AppState.currentServer?.id]?.find(c => c.id === lookupId);
            if (channelName && channel) {
                channelName.textContent = channel.name;
            }

            // Update button states
            if (this.currentChannelId) {
                document.getElementById('voice-mute-btn')?.classList.toggle('active', this.isMuted);
                document.getElementById('voice-deafen-btn')?.classList.toggle('active', this.isDeafened);
                const pttBtn = document.getElementById('voice-ptt-btn');
                pttBtn?.classList.toggle('active', !!this._pttMode);
                pttBtn?.setAttribute('aria-pressed', String(!!this._pttMode));
                const videoBtn = document.getElementById('voice-video-btn');
                videoBtn?.classList.toggle('active', this.isVideoEnabled);
                videoBtn?.setAttribute('aria-pressed', String(!!this.isVideoEnabled));
                const screenBtn = document.getElementById('voice-screen-btn');
                screenBtn?.classList.toggle('active', this.isScreenSharing);
                screenBtn?.setAttribute('aria-pressed', String(!!this.isScreenSharing));
            }
        } else {
            voicePanel.classList.add('hidden');
        }

        // Update channel list to show connected / joining state. The row is a
        // join/leave toggle, but its aria-label was static in the renderer
        // ("voice channel <name>"), so a screen-reader user got no cue that the
        // row was connected or joining while the sighted view changed colour.
        // Mirror those states onto aria-pressed and the accessible name here,
        // the same choke point that already paints the classes on every join,
        // leave and state refresh.
        document.querySelectorAll('.channel-item.voice-channel').forEach(el => {
            const connected = !!this.currentChannelId && el.dataset.channelId === this.currentChannelId;
            const joiningState = joining && el.dataset.channelId === this._joiningChannelId;
            el.classList.toggle('connected', connected);
            el.classList.toggle('joining', joiningState);
            el.setAttribute('aria-pressed', String(connected));
            // Cache the unadorned label once so repeated refreshes never stack
            // state suffixes; a freshly rendered row has no cache and derives
            // it from its creation-time label.
            let base = el.dataset.voiceBaseLabel;
            if (!base) {
                base = (el.getAttribute('aria-label') || '')
                    .replace(/, (connected|joining)$/, '') || 'Voice channel';
                el.dataset.voiceBaseLabel = base;
            }
            el.setAttribute('aria-label', base + (connected ? ', connected' : joiningState ? ', joining' : ''));
        });
    },

_updateLocalSpeakingUI(rms) {
        const localParticipant = document.querySelector('[data-voice-user="local"]');
        if (localParticipant) {
            this._setParticipantSpeaking(localParticipant, this.isSpeaking);
            const fill = localParticipant.querySelector('.voice-volume-fill');
            if (fill && rms !== undefined) {
                // The mic-level meter repaints on every frame: keep the
                // decorative bar hidden from assistive tech rather than
                // exposing a value that would flood announcements.
                const bar = fill.parentElement;
                if (bar && bar.classList.contains('voice-volume-bar') &&
                    bar.getAttribute('aria-hidden') !== 'true') {
                    bar.setAttribute('aria-hidden', 'true');
                }
                const pct = Math.min(100, Math.round(rms * 100));
                fill.style.width = pct + '%';
            }
        }
    },

_updateVoiceParticipants() {
        const container = document.getElementById('voice-participants');
        if (!container) return;

        // Window the remote peers before doing any work. Iterating the live map
        // directly used to create one row per accumulated peer, with no cap.
        const peerIds = [];
        for (const peerId of this.remoteStreams.keys()) {
            if (peerIds.length >= MAX_VOICE_PARTICIPANTS) break;
            peerIds.push(String(peerId));
        }

        // Presence ticks (VOICE_STATE_UPDATE, speaking/quality frames,
        // connection-state changes) all funnel here. They can arrive many times
        // a second while the participant set is unchanged, and each one used to
        // tear down and rebuild every row. That churned the DOM and wiped the
        // in-place speaking / volume / quality updates applied between ticks.
        //
        // Memoize the full render on everything that can change the strip. The
        // memo is one bounded signature string (it never grows with traffic),
        // plus the container element identity so a rebuilt panel is never
        // mistaken for a memo hit.
        const signature = JSON.stringify([
            this.currentChannelId ? 1 : 0,
            this.isMuted,
            this._pttMode,
            AppState.currentUser?.id,
            AppState.currentUser?.username,
            peerIds,
        ]);
        if (this._participantRenderSignature === signature &&
            this._participantRenderContainer === container) {
            return;
        }
        this._participantRenderSignature = signature;
        this._participantRenderContainer = container;

        container.innerHTML = '';

        if (this.currentChannelId) {
            const localEl = document.createElement('div');
            localEl.className = 'voice-participant';
            localEl.dataset.voiceUser = 'local';
            localEl.setAttribute('role', 'listitem');
            localEl.setAttribute('aria-label', 'You');
            // Server-controlled username must not pass through the replaceable
            // `window.escapeHtml` bridge: a clobbered or missing bridge made it
            // live markup. Set it as text after the template is parsed instead.
            localEl.innerHTML = `
                <div class="voice-participant-avatar" aria-hidden="true" style="background: ${getAvatarColor(AppState.currentUser?.id)}"></div>
                <span class="voice-participant-name"></span>
                ${this._pttMode ? '<span class="voice-participant-ptt-hint">Hold V to speak</span>' : ''}
                ${this.isMuted ? '<span class="voice-participant-muted"><i class="ph ph-speaker-x"></i></span>' : ''}
                <span class="voice-quality-dot" role="img" aria-label="Connection quality: Good" title="Connection quality: Good" style="background:green"></span>
                <div class="voice-volume-bar" aria-hidden="true"><div class="voice-volume-fill" style="width:0%"></div></div>
            `;
            localEl.querySelector('.voice-participant-name').textContent = AppState.currentUser?.username || 'You';
            // A rebuild recreates this row from the template, which carries
            // no speaking state; reapply the live flag (and its accessible
            // name suffix) so a rebuild mid-utterance does not clear it.
            if (this.isSpeaking && typeof this._setParticipantSpeaking === 'function') {
                this._setParticipantSpeaking(localEl, true);
            }
            container.appendChild(localEl);
        }

        for (const peerId of peerIds) {
            const safePeerId = this._sanitizePeerId(peerId);
            const el = document.createElement('div');
            el.className = 'voice-participant';
            el.dataset.voiceUser = safePeerId;
            el.setAttribute('role', 'listitem');
            el.setAttribute('aria-label', 'User');
            // The participant row is the only trigger for its actions menu
            // (Mute / Adjust Volume / View Profile) -- there is no button. Make
            // it a keyboard target and advertise the popup so the standard
            // Shift+F10 / ContextMenu-key invocation reaches those actions.
            el.setAttribute('tabindex', '0');
            el.setAttribute('aria-haspopup', 'menu');
            el.innerHTML = `
                <div class="voice-participant-avatar" aria-hidden="true" style="background: ${getAvatarColor(safePeerId)}"></div>
                <span class="voice-participant-name">User</span>
                <span class="voice-quality-dot" role="img" aria-label="Connection quality: Good" title="Connection quality: Good" style="background:green"></span>
                <div class="voice-volume-bar" aria-hidden="true"><div class="voice-volume-fill" style="width:0%"></div></div>
            `;
            // A keyboard invocation reports clientX/clientY as 0,0, which would
            // pin the menu to the viewport corner. Anchor it to the focused row
            // instead, matching the member and friend context menus.
            el.addEventListener('keydown', (e) => {
                if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
                e.preventDefault();
                const rect = typeof el.getBoundingClientRect === 'function'
                    ? el.getBoundingClientRect()
                    : null;
                const x = rect ? rect.left + 16 : e.clientX;
                const y = rect ? rect.top + Math.min(rect.height, 20) : e.clientY;
                this._showParticipantContextMenu({ clientX: x, clientY: y, preventDefault() {} }, peerId);
            });
            el.addEventListener('contextmenu', (e) => this._showParticipantContextMenu(e, peerId));
            container.appendChild(el);
            // Reapply the retained speaking flag on the rebuilt row:
            // speaking frames are edge-triggered, so without this the
            // indicator stayed cleared until the peer's next edge.
            if (this._remoteSpeaking && typeof this._remoteSpeaking.get === 'function' &&
                this._remoteSpeaking.get(peerId) &&
                typeof this._setParticipantSpeaking === 'function') {
                this._setParticipantSpeaking(el, true);
            }
        }
    },

 _getVoiceConnectionAnnouncer() {
         const region = document.getElementById('voice-connection-status');
         if (!this._voiceConnectionAnnouncer || this._voiceConnectionAnnouncerRegion !== region) {
             this._voiceConnectionAnnouncer = createVoiceConnectionAnnouncer(region);
             this._voiceConnectionAnnouncerRegion = region;
         }
         return this._voiceConnectionAnnouncer;
     },

     _announceVoiceConnect() {
         return this._getVoiceConnectionAnnouncer().announceConnected();
     },

     _announceVoiceDisconnect() {
         return this._getVoiceConnectionAnnouncer().announceDisconnected();
     },

 _getVoiceDropAnnouncer() {
         const region = document.getElementById('voice-connection-status');
         if (!this._voiceDropAnnouncer || this._voiceDropAnnouncerRegion !== region) {
             this._voiceDropAnnouncer = createVoiceDropAnnouncer(
                 region,
                 (message, kind) => {
                     if (typeof window.showToast === 'function') window.showToast(message, kind);
                 },
             );
             this._voiceDropAnnouncerRegion = region;
         }
         return this._voiceDropAnnouncer;
     },

     _noteVoiceReconnectAttempt() {
         this._getVoiceDropAnnouncer().noteAttempt();
     },

     _announceVoiceDrop() {
         this._getVoiceDropAnnouncer().announceDrop();
     },

     _resetVoiceDropAnnouncer() {
         if (this._voiceDropAnnouncer) this._voiceDropAnnouncer.reset();
     },

async _attemptReconnect() {
        const channelId = this.currentChannelId;
        if (!channelId) return;
        for (const [peerId, pc] of [...this.peerConnections]) {
            if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
                const attempts = this._peerReconnectAttempts.get(peerId) || 0;
                if (attempts >= 3) {
                    console.warn('Max reconnect attempts reached for', peerId);
                    this._removePeer(peerId);
                    // The peer is gone for good. Without this the panel kept its
                    // "Connected" label while that peer's audio was silently gone.
                    this._announceVoiceDrop();
                    continue;
                }
                // A retry is progress, not a state change: keep it out of the
                // live region so repeated frames cannot spam assistive tech.
                this._noteVoiceReconnectAttempt();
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

    _showCertificateInstructions(serverUrl) {
        // The dialog is reused across voice retries: the shared closeModal()
        // hides rather than removes it, so the old early return on its id left
        // a stale hidden dialog that never re-opened on a retry.
        let modal = document.getElementById('voice-cert-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'voice-cert-modal';
            modal.className = 'modal';
            document.body.appendChild(modal);
        }

        // The URL is interpolated into an href in a new tab. Only allow real
        // web origins so a javascript:/data: value cannot execute, and pair the
        // new tab with noopener/noreferrer.
        let safeServerUrl = '';
        try {
            const parsed = new URL(String(serverUrl || ''), window.location.origin);
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                safeServerUrl = parsed.toString().replace(/\/$/, '');
            }
        } catch {}

        // Rewrite the body on every open: closeModal() hides the dialog rather
        // than deleting it, and replacing innerHTML gives the close controls
        // fresh listeners instead of stacking them across retries.
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-warning modal-content-has-body">
                <div class="modal-header modal-header-has-close">
                    <h2><i class="ph ph-warning"></i> Voice Chat Setup Required</h2>
                    <button class="close-btn" data-close aria-label="Close voice chat setup dialog" title="Close voice chat setup dialog"><i class="ph ph-x"></i></button>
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
                    ${safeServerUrl ? `<a href="${safeServerUrl}/docs" target="_blank" rel="noopener noreferrer" class="btn btn-primary" aria-label="Open Server (opens in a new tab)">Open Server</a>` : ''}
                    <button class="btn btn-secondary" data-close>Close</button>
                </div>
            </div>
        `;

        // Route both dismiss paths through the shared modal stack. openModal()
        // lands focus on a real control and traps Tab inside the dialog;
        // closeModal() returns focus to the voice control that opened it.
        // Directly deleting the dialog used to remove the focused control and
        // drop focus to <body> with no way for keyboard users to recover.
        const close = () => closeModal('voice-cert-modal');
        modal.querySelector('.modal-overlay').addEventListener('click', close);
        modal.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', close));

        openModal('voice-cert-modal');
    },

_cleanup() {
        // Any pending "Connecting..." deadline belongs to the session being
        // torn down; leaving it armed would fire against the next join.
        this._clearConnectWatchdog();
        this._resetVoiceDropAnnouncer();
        if (typeof this._resetVoiceQualityAnnouncer === 'function') this._resetVoiceQualityAnnouncer();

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

        // Telemetry from this call must not leak into the next one. These maps
        // are keyed by server-provided peer ids, so without clearing they grew
        // across every join/leave in a long-lived tab.
        this._connectionQuality.clear();
        this._peerReconnectAttempts.clear();
        this._peerAudioElements.clear();
        if (this._remoteSpeaking && typeof this._remoteSpeaking.clear === 'function') {
            this._remoteSpeaking.clear();
        }

        // Remove video elements
        document.getElementById('voice-video-local')?.remove();
        document.getElementById('voice-screen-share')?.remove();
        document.getElementById('voice-video-container')?.classList.add('hidden');

        // Reset state
        // Invalidate any media toggle still awaiting its permission prompt:
        // it captured the pre-cleanup generation and must release its
        // just-acquired tracks rather than publish them into this dead
        // session (see _sessionGeneration in state.js).
        this._sessionGeneration = (this._sessionGeneration || 0) + 1;
        this.currentChannelId = null;
        this.isMuted = false;
        this.isDeafened = false;
        this.isVideoEnabled = false;
        this.isScreenSharing = false;
        this.isSpeaking = false;
        this._recordingActive = false;
        this._consented = false;
        this._pttMode = false;
        // Per-session sink record (seeded from the saved speaker or set by
        // setOutputDevice): restore the unseeded state so the next
        // session's first peer re-reads the current saved preference
        // instead of reusing this session's device -- the preference may
        // have changed without this tab's picker firing (another tab, or
        // settings enumeration clearing a stale saved id).
        this._outputDeviceId = undefined;
        // Acoustic defense is likewise a saved preference cached on the
        // manager (seeded in init() and by setAcousticDefenseEnabled):
        // re-seed it from storage so speaking detection in the next
        // session does not keep this session's flag when the preference
        // changed without this tab's toggle firing (another tab).
        this._acousticDefenseEnabled = readStorage('plexichat-acoustic-defense', 'false') === 'true';
        this._stopConnectionStatsPolling();
        if (this._turnRefreshTimer) {
            clearInterval(this._turnRefreshTimer);
            this._turnRefreshTimer = null;
        }
        this._removePttListeners();
        this._hideParticipantContextMenu();
        this._hideRecordingIndicator();

        // Force a fresh participant strip on the next join. The panel is hidden
        // on leave rather than cleared, so a stale memo could otherwise survive
        // into a new session with a different peer set.
        this._participantRenderSignature = null;
        this._participantRenderContainer = null;
    },

async updateInputDevice(deviceId) {
        // Serialize switches (the _sfuOfferChain shape). Overlapping
        // switches -- the settings picker can fire again while an earlier
        // switch's getUserMedia or replaceTrack is still pending -- both
        // captured the same previous stream, so neither observed the
        // other as stale below: the slower switch could finish last,
        // stop its own just-published track and leave a sender pointing
        // at that stopped track while localStream held the other
        // switch's stream. A queued switch captures its previous stream
        // only when it runs, after the earlier switch has replaced every
        // sender and installed its stream, so replaceTrack calls never
        // overlap. Generation/channel are still captured at call time,
        // so a switch queued before a leave cannot publish into a
        // rejoined session.
        const generationAtCall = this._sessionGeneration || 0;
        const channelIdAtCall = this.currentChannelId;
        const runSwitch = async () => {
        if (!this.localStream) return;
        if ((this._sessionGeneration || 0) !== generationAtCall ||
            this.currentChannelId !== channelIdAtCall) return;
        // Leaving while getUserMedia (or a replaceTrack below) is pending
        // runs _cleanup(): it stops/nulls localStream and bumps the session
        // generation. Without this guard the switch then dereferenced the
        // null stream, leaked the just-acquired mic, or -- after a same-
        // channel rejoin -- stopped/overwrote the new session's stream.
        const sessionGeneration = this._sessionGeneration || 0;
        const channelIdAtSwitchStart = this.currentChannelId;
        const previousStream = this.localStream;
        const isStale = () => (this._sessionGeneration || 0) !== sessionGeneration ||
            this.currentChannelId !== channelIdAtSwitchStart ||
            this.localStream !== previousStream;
        const releaseNewStream = (stream) =>
            stream.getTracks().forEach(t => { try { t.stop(); } catch { } });
        const newStream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: deviceId }, ...this._getAudioConstraints() },
            video: false
        });
        if (isStale()) {
            releaseNewStream(newStream);
            return;
        }
        const newTrack = newStream.getAudioTracks()[0];
        for (const [, pc] of this.peerConnections) {
            if (isStale()) {
                releaseNewStream(newStream);
                return;
            }
            const sender = pc.getSenders().find(s => s.track?.kind === 'audio');
            if (sender) await sender.replaceTrack(newTrack);
        }
        if (isStale()) {
            releaseNewStream(newStream);
            return;
        }
        previousStream.getAudioTracks().forEach(t => t.stop());
        this.localStream = newStream;
        };
        // The head of the chain starts immediately, exactly as a lone
        // switch did before; only a switch requested while another is
        // in flight waits for it to settle.
        const previousSwitch = this._inputDeviceSwitchChain || null;
        const switching = previousSwitch
            ? previousSwitch.then(runSwitch, runSwitch)
            : runSwitch();
        const chain = switching.then(
            () => { if (this._inputDeviceSwitchChain === chain) this._inputDeviceSwitchChain = null; },
            () => { if (this._inputDeviceSwitchChain === chain) this._inputDeviceSwitchChain = null; },
        );
        this._inputDeviceSwitchChain = chain;
        return switching;
    },

async setOutputDevice(deviceId) {
        // Serialize switches (the updateInputDevice shape). The settings
        // picker can fire again while an earlier switch's setSinkId is
        // still pending on some peer element: two overlapping loops then
        // interleave per element, so each element's final sink depends on
        // which loop reached it last -- one peer stays on the old headset
        // while another lands on the new speakers, even though storage
        // and the picker both say the newest device. A queued switch
        // applies to every element only after the earlier switch settles,
        // so the newest request wins everywhere. Generation/channel are
        // captured at call time (and rechecked per element), so a switch
        // queued before a leave cannot retarget the elements of a
        // rejoined session that reused the same peer ids.
        const generationAtCall = this._sessionGeneration || 0;
        const channelIdAtCall = this.currentChannelId;
        // Record the latest request so _addRemoteAudio can put elements
        // created after this switch (a peer joining or rejoining the same
        // session) straight on the chosen sink instead of the default.
        this._outputDeviceId = deviceId;
        const isStale = () => (this._sessionGeneration || 0) !== generationAtCall ||
            this.currentChannelId !== channelIdAtCall;
        const runSwitch = async () => {
            if (isStale()) return;
            const seen = new Set();
            // Live Map iteration: a peer joining while a setSinkId is
            // pending is visited before the loop ends. The SFU audio
            // element is keyed in _sfuRemoteStreams, not here, so it is
            // swept afterwards (deduped by element id).
            for (const [peerId] of this.remoteStreams) {
                if (isStale()) return;
                const safePeerId = this._sanitizePeerId(peerId);
                seen.add(safePeerId);
                const audioEl = document.getElementById(`voice-audio-${safePeerId}`);
                if (audioEl && typeof audioEl.setSinkId === 'function') {
                    try {
                        await audioEl.setSinkId(deviceId);
                    } catch (e) {
                        console.warn('Failed to set output device:', e);
                    }
                }
            }
            if (isStale() || !this._sfuRemoteStreams) return;
            for (const key of this._sfuRemoteStreams.keys()) {
                if (isStale()) return;
                if (key !== 'sfu-audio') continue;
                const safePeerId = this._sanitizePeerId(key);
                if (seen.has(safePeerId)) continue;
                const audioEl = document.getElementById(`voice-audio-${safePeerId}`);
                if (audioEl && typeof audioEl.setSinkId === 'function') {
                    try {
                        await audioEl.setSinkId(deviceId);
                    } catch (e) {
                        console.warn('Failed to set output device:', e);
                    }
                }
            }
        };
        const previousSwitch = this._outputDeviceSwitchChain || null;
        const switching = previousSwitch
            ? previousSwitch.then(runSwitch, runSwitch)
            : runSwitch();
        const chain = switching.then(
            () => { if (this._outputDeviceSwitchChain === chain) this._outputDeviceSwitchChain = null; },
            () => { if (this._outputDeviceSwitchChain === chain) this._outputDeviceSwitchChain = null; },
        );
        this._outputDeviceSwitchChain = chain;
        return switching;
    },

setNoiseSuppression(enabled) {
        // Persist the preference and let the base _getAudioConstraints
        // builder read it (and echo cancellation, and acoustic defense)
        // fresh from storage on every capture. Installing a
        // _getAudioConstraints override here captured `enabled` in a
        // closure that shadowed the base builder for the manager's
        // whole lifetime -- _cleanup() never removed it -- so later
        // sessions ignored saved-preference changes made outside this
        // tab, and the override dropped acousticDefense entirely.
        writeStorage('plexichat-noise-suppression', enabled ? 'true' : 'false');
    },

setEchoCancellation(enabled) {
        // See setNoiseSuppression: persist and let the base builder
        // re-read the saved preference on every capture instead of
        // installing a captured-value override that outlived the
        // session it was toggled in.
        writeStorage('plexichat-echo-cancellation', enabled ? 'true' : 'false');
    },

setAcousticDefenseEnabled(enabled) {
         this._acousticDefenseEnabled = enabled;
         writeStorage('plexichat-acoustic-defense', enabled ? 'true' : 'false');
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
        // "Recording" is a call-state status message: sighted users see it
        // appear on this paint path. The indicator can come from the voice
        // panel template or be created here, so attach live-region semantics
        // to whichever node is mounted. Idempotent writes keep repeated
        // recording frames from re-announcing.
        if (indicator.getAttribute('role') !== 'status') indicator.setAttribute('role', 'status');
        if (indicator.getAttribute('aria-live') !== 'polite') indicator.setAttribute('aria-live', 'polite');
        if (indicator.getAttribute('aria-atomic') !== 'true') indicator.setAttribute('aria-atomic', 'true');
        indicator.classList.remove('hidden');
    }
    };
}
