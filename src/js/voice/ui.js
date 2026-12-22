// Voice state and the method groups merged onto VoiceManager by voice.js.
// Voice UI, recording and participant menus.
import { openModal, closeModal } from '../ui/modal.js';
import { isEditableTarget } from '../app/shortcut-guard.js';
import { fetchIceConfig } from './ice-fetch.js';
import { createVoiceQualityAnnouncer, VOICE_QUALITY_LIVE_REGION_ID } from './media-permission.js';

export function createUiMethods() {
    return {
_hideRecordingIndicator() {
        const indicator = document.getElementById('voice-recording-indicator');
        if (indicator) indicator.classList.add('hidden');
    },

    _setParticipantSpeaking(el, speaking) {
        if (!el) return;
        // The speaking cue is painted on the avatar with CSS and the level
        // meter is aria-hidden, so assistive tech had no discrete way to tell
        // who was talking. Mirror the flag onto the row's accessible name.
        // This is intentionally not a live region: speaking frames arrive many
        // times a second, so an announcement per frame would flood the reader.
        const label = el.getAttribute('aria-label') || '';
        const base = label.replace(/, speaking$/, '') || 'Participant';
        const nextLabel = speaking ? `${base}, speaking` : base;
        // Speaking frames are relayed at frame rate and the local mic tick
        // calls this every 200 ms, but the painted cue only changes on an
        // edge. Skip the class/attribute writes when the row already shows
        // this state; the memo lives on the element, so a rebuilt row starts
        // fresh, and the live class/label are checked too so an external
        // clear cannot be masked by a stale memo.
        if (el._voiceSpeakingApplied === speaking &&
            el.classList.contains('speaking') === speaking &&
            label === nextLabel) return;
        el._voiceSpeakingApplied = speaking;
        el.classList.toggle('speaking', speaking);
        el.setAttribute('aria-label', nextLabel);
    },

_showRecordingConsentModal() {
        if (document.getElementById('recording-consent-modal')) return;
        const modal = document.createElement('div');
        modal.id = 'recording-consent-modal';
        modal.className = 'modal recording-consent-modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-content-has-body">
                <div class="modal-header">
                    <h2 id="recording-consent-title"><i class="ph ph-warning"></i> Recording in Progress</h2>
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
        // Consent needs an explicit Yes / No / Leave choice, so the dialog is a
        // hard stop for Escape -- but it still belongs to the shared modal
        // stack: openModal() moves focus inside before the page behind it is
        // inerted, traps Tab, and closeModal() returns focus to the opener.
        // The hand-rolled inert + remove pair this replaces did none of that.
        modal.setAttribute('data-persistent', 'true');
        openModal('recording-consent-modal');
        const dismiss = () => {
            closeModal('recording-consent-modal');
            modal.remove();
        };

        modal.querySelector('#recording-consent-yes').addEventListener('click', () => {
            this._consented = true;
            this._sendVoiceMessage(this.OPCODES.VOICE_STATE_UPDATE, {
                channel_id: this.currentChannelId,
                consented: true
            });
            dismiss();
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
            dismiss();
        });

        modal.querySelector('#recording-consent-leave').addEventListener('click', () => {
            this.leaveChannel();
            dismiss();
        });

        modal.querySelector('.modal-overlay').addEventListener('click', () => dismiss());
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
            this._updateVoiceUI();
            this._emitVoiceState();
        }
    },

_isTypingTarget(e) {
        return isEditableTarget(e && e.target);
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
        // Capture the invoking control before focus moves into the menu. A
        // role="menu" is not in the tab order, so Escape is the way out; the
        // hide path must hand focus back instead of dropping it on <body>.
        const active = document.activeElement;
        const opener = active && active !== document.body &&
            typeof active.focus === 'function' ? active : null;

        const menu = document.createElement('div');
        menu.id = 'voice-context-menu';
        menu.className = 'voice-context-menu';
        menu.setAttribute('role', 'menu');
        const username = peerId === 'local' ? (AppState.currentUser?.username || 'You') : 'User';
        const isMuted = this.remoteStreams.has(peerId) && document.getElementById(`voice-audio-${this._sanitizePeerId(peerId)}`)?.muted;

        // Build the menu with the DOM API instead of an innerHTML template. The
        // display name comes from the server and `peerId` arrives in voice
        // signalling frames, so interpolating either through the replaceable
        // `window.escapeHtml` / `window.escapeAttribute` bridges turned this
        // menu into a stored-XSS / attribute-injection sink whenever a bridge
        // was clobbered by another script or not installed at all (the voice
        // module also loads without the UI barrel). textContent/dataset treat
        // both values strictly as data, so no bridge is involved.
        const muteItem = document.createElement('div');
        muteItem.className = 'voice-context-menu-item';
        muteItem.setAttribute('role', 'menuitem');
        muteItem.tabIndex = 0;
        muteItem.dataset.action = 'mute';
        muteItem.textContent = `${isMuted ? 'Unmute' : 'Mute'} @${username}`;

        const volumeItem = document.createElement('div');
        volumeItem.className = 'voice-context-menu-item';
        // Match the Mute / View Profile rows: the volume action is the
        // third focusable menuitem in this role="menu". It used to be a
        // plain div, so keyboard and screen-reader users could neither
        // focus it nor get an accessible name for it. Name it for the
        // peer, the way the mute row does ("Mute @<name>").
        volumeItem.setAttribute('role', 'menuitem');
        volumeItem.tabIndex = 0;
        volumeItem.setAttribute('aria-label', `Adjust Volume for @${username}`);
        volumeItem.dataset.action = 'volume';
        volumeItem.appendChild(document.createTextNode('Adjust Volume '));
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '0';
        slider.max = '200';
        slider.value = '100';
        slider.className = 'voice-volume-slider';
        slider.setAttribute('aria-label', 'Volume');
        slider.dataset.peer = String(peerId);
        volumeItem.appendChild(slider);

        const profileItem = document.createElement('div');
        profileItem.className = 'voice-context-menu-item';
        profileItem.setAttribute('role', 'menuitem');
        profileItem.tabIndex = 0;
        profileItem.dataset.action = 'profile';
        profileItem.textContent = 'View Profile';

        menu.append(muteItem, volumeItem, profileItem);

        const muteAction = () => {
            const audioEl = document.getElementById(`voice-audio-${this._sanitizePeerId(peerId)}`);
            if (audioEl) {
                audioEl.muted = !audioEl.muted;
            }
            this._hideParticipantContextMenu();
        };
        const muteEl = menu.querySelector('[data-action="mute"]');
        muteEl.addEventListener('click', muteAction);
        muteEl.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                muteAction();
            }
        });

        menu.querySelector('.voice-volume-slider')?.addEventListener('input', (ev) => {
            const volumeEl = document.getElementById(`voice-audio-${this._sanitizePeerId(peerId)}`);
            if (volumeEl) {
                volumeEl.volume = ev.target.value / 100;
            }
        });

        const profileAction = () => {
            if (typeof showUserProfile === 'function') {
                showUserProfile(peerId);
            }
            this._hideParticipantContextMenu();
        };
        const profileEl = menu.querySelector('[data-action="profile"]');
        profileEl.addEventListener('click', profileAction);
        profileEl.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                profileAction();
            }
        });

        document.body.appendChild(menu);

        // Measure the mounted menu, then clamp its fixed position to the
        // viewport. Writing clientX/clientY verbatim let a right-click near
        // the right/bottom edge of a narrow viewport push the menu's rows
        // off-screen and unreachable (WCAG 1.4.10 reflow). Keep an 8px gutter
        // on every side without pinning the menu to the opposite edge.
        const margin = 8;
        const menuWidth = menu.offsetWidth;
        const menuHeight = menu.offsetHeight;
        const left = Math.min(
            Math.max(e.clientX, margin),
            Math.max(margin, window.innerWidth - menuWidth - margin),
        );
        const top = Math.min(
            Math.max(e.clientY, margin),
            Math.max(margin, window.innerHeight - menuHeight - margin),
        );
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;

        // A role="menu" must receive focus when it opens, otherwise keyboard
        // and screen-reader users are left on the right-clicked participant and
        // have to tab through the rest of the page to reach these items.
        menu.querySelector('[role="menuitem"]')?.focus();
        this._contextMenuPreviousFocus = opener;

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

        this._contextMenuKeyHandler = (ev) => {
            if (ev.key === 'Escape') {
                this._hideParticipantContextMenu();
            }
        };
        document.addEventListener('keydown', this._contextMenuKeyHandler);
    },

    _hideParticipantContextMenu() {
        // Remember the opener before clearing state: Escape, outside-click and
        // mute/profile dismissal must not leave focus on the removed menu node.
        const previous = this._contextMenuPreviousFocus || null;
        this._contextMenuPreviousFocus = null;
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
        if (this._contextMenuKeyHandler) {
            document.removeEventListener('keydown', this._contextMenuKeyHandler);
            this._contextMenuKeyHandler = null;
        }
        // Restore focus only while the opener is still connected: a reconnect
        // can remove the participant row before hide() runs.
        if (previous && typeof previous.focus === 'function' &&
            typeof document.contains === 'function' && document.contains(previous)) {
            previous.focus();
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

 _getVoiceQualityAnnouncer() {
         if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
         let region = document.getElementById(VOICE_QUALITY_LIVE_REGION_ID);
         if (!region && typeof document.createElement === 'function' && document.body) {
             region = document.createElement('span');
             region.id = VOICE_QUALITY_LIVE_REGION_ID;
             region.className = 'pcx-sr-only';
             document.body.appendChild(region);
         }
         if (!region) return null;
         if (!this._voiceQualityAnnouncer || this._voiceQualityAnnouncerRegion !== region) {
             this._voiceQualityAnnouncer = createVoiceQualityAnnouncer(region);
             this._voiceQualityAnnouncerRegion = region;
         }
         return this._voiceQualityAnnouncer;
     },

_worstVoiceQuality() {
         // One announcement for the call, not one per peer: the worst tracked
         // level wins so a recovering good peer cannot clear another peer's
         // degraded message.
         let worst = 'Good';
         if (!this._connectionQuality) return worst;
         for (const q of this._connectionQuality.values()) {
             if (!q) continue;
             if (q.rtt > 150 || q.packetLoss > 5) return 'Poor';
             if (q.rtt > 50 || q.packetLoss > 2) worst = 'Fair';
         }
         return worst;
     },

_noteVoiceQuality(label) {
         const announcer = this._getVoiceQualityAnnouncer();
         if (announcer) announcer.noteQuality(label);
     },

_resetVoiceQualityAnnouncer() {
         if (this._voiceQualityAnnouncer) this._voiceQualityAnnouncer.reset();
     },

_updateParticipantQuality(peerId) {
        // A screen reader is not told when a dot it is not focused on changes
        // its aria-label. Mirror the worst tracked quality into one polite live
        // region instead. This runs BEFORE the dot's repaint-dedup return so a
        // steady frame still re-evaluates the aggregate; the announcer itself
        // dedupes, so continuous frames cannot flood assistive tech, and a
        // return to Good clears the text.
        this._noteVoiceQuality(this._worstVoiceQuality());
        const quality = this._connectionQuality.get(peerId);
        if (!quality) return;
        let color = 'green';
        if (quality.rtt > 150 || quality.packetLoss > 5) color = 'red';
        else if (quality.rtt > 50 || quality.packetLoss > 2) color = 'yellow';
        const el = document.querySelector(`[data-voice-user="${this._sanitizePeerId(peerId)}"] .voice-quality-dot`);
        if (el) {
            const label = color === 'red' ? 'Poor' : color === 'yellow' ? 'Fair' : 'Good';
            const ariaLabel = `Connection quality: ${label}`;
            // Server quality frames and the 5s local stats poll both land here,
            // and most calls leave the colour bucket unchanged. The dot is a
            // pure function of that bucket, so skip the style/attribute writes
            // when an identical repaint finds the live node still painted. The
            // key lives on the element so a rebuilt participant strip cannot
            // reuse it; a cleared attribute forces a full repaint.
            const signature = `${color}|${ariaLabel}`;
            if (el._voiceQualityKey === signature
                && el.style.background === color
                && el.getAttribute('role') === 'img'
                && el.getAttribute('aria-label') === ariaLabel
                && el.getAttribute('title') === ariaLabel) return;
            el._voiceQualityKey = signature;
            // WCAG 1.4.1: the dot encodes quality only through its fill colour.
            // Keep a text alternative in sync so quality is announced, not just
            // seen, and stays distinguishable in greyscale / high contrast.
            el.style.background = color;
            el.setAttribute('role', 'img');
            el.setAttribute('aria-label', ariaLabel);
            el.setAttribute('title', ariaLabel);
        }
    },

startTurnRefresh() {
        if (this._turnRefreshTimer) clearInterval(this._turnRefreshTimer);
        this._turnRefreshTimer = setInterval(async () => {
            try {
                // Share the bounded, credential-scoped ICE/TURN dedup used by
                // the join path (voice/connection.js); a raw GET here minted
                // the same TURN credentials a second time.
                const newIceServers = await fetchIceConfig({
                    baseUrl: PlexiAPI.baseUrl,
                    token: PlexiAPI?.token || window.PLEXICHAT_TOKEN || '',
                    doFetch: (url, options) => fetch(url, options),
                });
                if (newIceServers) {
                    this.iceServers = newIceServers;
                    for (const [_, pc] of this.peerConnections) {
                        try {
                            await pc.setConfiguration({ iceServers: newIceServers });
                        } catch { /* ignore */ }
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
