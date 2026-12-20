/**
 * Join-screen UI: QR invite scanner, invite QR code, join tabs.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

/**
 * Plexichat Server Management
 */

// The invite QR URL embeds the configured API base, which can carry a literal
// quote from deploy config / setServerAddress(). Interpolating it raw into the
// innerHTML template let a value like
//   https://x"onmouseover="window.__pwned=1".example.com/api/v1
// break out of the attribute and install an inline handler: sanitizeUrl gates
// the scheme but the WHATWG URL parser leaves quotes in hosts untouched. Use
// the canonical static escapers, never the clobberable window bridges.
import { escapeAttribute, sanitizeUrl } from '../../../ui/sanitize.js';
import { redactInviteCodeForLog } from './invite-qr-log.js';
import {
    JOIN_NETWORK_ERROR_MESSAGE,
    deadInviteParkingMessage,
    decodeInviteText,
    isDeadInviteParked,
    normalizeInviteCode,
    parkDeadInvite,
} from '../join-button-feedback.js';
import {
    describeInviteError,
    isDefinitiveInviteRefusal,
    takeJoinError,
} from '../invite-error.js';

function escapeCssSelector(value) {
    const stringValue = String(value ?? '');
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(stringValue);
    }
    return stringValue
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
}

/**
 * Generate QR code for invite link using external API
 * @param {string} inviteCode - The invite code to encode
 */
function generateInviteQRCode(inviteCode) {
    const qrContainer = document.getElementById('invite-qr-code');
    if (!qrContainer) return;
    
    // Build the full invite URL
    const baseUrl = window.location.origin;
    const inviteUrl = `${baseUrl}/invite/${inviteCode}`;
    
    // Use QR Server API to generate QR code
    const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=150x150&data=${encodeURIComponent(inviteUrl)}`;
    
    qrContainer.innerHTML = `
        <img src="${escapeAttribute(sanitizeUrl(qrApiUrl))}" alt="Invite QR Code" class="qr-code-image" loading="lazy">
        <p class="qr-code-hint">Scan with your phone to join</p>
    `;
}

/**
 * QR Code Scanner for joining servers
 */
const ServerQRScanner = {
    stream: null,
    scanning: false,
    animationFrame: null,
    
    async start() {
        const video = document.getElementById('server-qr-scanner-video');
        const statusEl = document.getElementById('server-qr-scanner-status');
        const errorEl = document.getElementById('server-qr-scanner-error');
        const startBtn = document.getElementById('start-server-qr-scanner');
        const stopBtn = document.getElementById('stop-server-qr-scanner');
        
        if (!video || this.scanning) return;
        
        errorEl.textContent = '';
        statusEl.innerHTML = '<span class="status-text">Starting camera...</span>';
        
        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' }
            });
            
            video.srcObject = this.stream;
            await video.play();
            
            this.scanning = true;
            startBtn?.classList.add('hidden');
            stopBtn?.classList.remove('hidden');
            statusEl.innerHTML = '<span class="status-text">Point camera at a server invite QR code</span>';
            
            this.scan();
        } catch (err) {
            console.error('Camera access error:', err);
            errorEl.textContent = 'Could not access camera. Please allow camera permissions.';
            statusEl.innerHTML = '<span class="status-text">Camera access denied</span>';
            statusEl.classList.add('error');
        }
    },
    
    stop() {
        const video = document.getElementById('server-qr-scanner-video');
        const statusEl = document.getElementById('server-qr-scanner-status');
        const startBtn = document.getElementById('start-server-qr-scanner');
        const stopBtn = document.getElementById('stop-server-qr-scanner');
        
        this.scanning = false;
        
        if (this.animationFrame) {
            cancelAnimationFrame(this.animationFrame);
            this.animationFrame = null;
        }
        
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        
        if (video) {
            video.srcObject = null;
        }
        
        startBtn?.classList.remove('hidden');
        stopBtn?.classList.add('hidden');
        statusEl?.classList.remove('success', 'error');
        if (statusEl) {
            statusEl.innerHTML = '<span class="status-text">Click to start camera</span>';
        }
    },
    
    scan() {
        if (!this.scanning) return;
        
        const video = document.getElementById('server-qr-scanner-video');
        if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
            return;
        }
        
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        
        if (typeof jsQR !== 'undefined') {
            const code = jsQR(imageData.data, imageData.width, imageData.height);
            if (code) {
                this.handleQRCode(code.data);
                return;
            }
        } else if ('BarcodeDetector' in window) {
            this.scanWithBarcodeDetector(video);
            return;
        }
        
        this.animationFrame = requestAnimationFrame(() => this.scan());
    },
    
    async scanWithBarcodeDetector(video) {
        try {
            const detector = new BarcodeDetector({ formats: ['qr_code'] });
            const codes = await detector.detect(video);
            
            if (codes.length > 0) {
                this.handleQRCode(codes[0].rawValue);
                return;
            }
        } catch (err) {
            console.warn('BarcodeDetector error:', err);
        }
        
        if (this.scanning) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
        }
    },
    
    handleQRCode(data) {
        const statusEl = document.getElementById('server-qr-scanner-status');
        const errorEl = document.getElementById('server-qr-scanner-error');

        // The payload is a capability URL: read it through the shared
        // decoded view before it is logged or parsed. The raw form hides an
        // escaped code from the log redactor (which masks a literal
        // /invite/ run) and splits it for the capture below.
        data = decodeInviteText(data);

        console.log('Server QR Code detected:', redactInviteCodeForLog(data));

        // Check if it's a valid invite URL. Codes are token_urlsafe
        // ([A-Za-z0-9_-]): an alphanumeric-only capture truncated the
        // code at its first '-'/'_', redeeming a nonexistent prefix and
        // bypassing the dead-invite park keyed by the full code. The
        // capture likewise stopped at an invisible format char inside
        // the segment (or failed outright on a leading one), so read the
        // whole post-/invite/ run through the shared decoded view --
        // decodeInviteText drops the Cf category, markdown escapes and
        // HTML entities -- and route it through normalizeInviteCode like
        // every other surface. The raw capture used to run first and
        // redeem a fragment of an escaped URL (".../invite&#x2F;CODE"
        // matched nothing, "CO&#8203;DE" became "CO&" at the entity's own
        // "#", "CODE&amp;ref=x" a parameter suffix). '&' ends the capture
        // like the normalizer's query cut; no token_urlsafe code
        // contains it.
        const inviteMatch = data.match(/\/invite\/([^\s/?#&]+)/);
        const inviteCode = inviteMatch ? normalizeInviteCode(inviteMatch[1]) : '';
        if (inviteCode) {

            // Rescanning an invite already parked as dead this session
            // must not spend another redeem attempt (shared parking with
            // the join modal and the in-message buttons).
            if (isDeadInviteParked(inviteCode)) {
                this.stop();
                errorEl.textContent = deadInviteParkingMessage(inviteCode)
                    || 'This invite is unavailable. Ask the server owner for a new link.';
                statusEl.innerHTML = '<span class="status-text">Invite unavailable</span>';
                statusEl.classList.remove('success');
                statusEl.classList.add('error');
                return;
            }

            statusEl.innerHTML = '<span class="status-text"><i class="ph ph-check"></i> QR Code detected! Joining server...</span>';
            statusEl.classList.add('success');

            this.stop();

            window.joinServer(inviteCode).then((result) => {
                if (result) {
                    window.closeModal('join-server-modal');
                    return;
                }
                const refusal = takeJoinError();
                if (isDefinitiveInviteRefusal(refusal)) {
                    const message = describeInviteError(refusal);
                    parkDeadInvite(inviteCode, message);
                    errorEl.textContent = message;
                    statusEl.innerHTML = '<span class="status-text">Invite unavailable</span>';
                    statusEl.classList.remove('success');
                    statusEl.classList.add('error');
                }
            }).catch(() => {
                // A rejected redeem never reaches joinServer()'s own error
                // branch: surface the connectivity reason in the scanner
                // instead of leaving an unhandled rejection and a status
                // that still claims success. Not parked: transient.
                errorEl.textContent = JOIN_NETWORK_ERROR_MESSAGE;
                statusEl.innerHTML = '<span class="status-text">Could not join server</span>';
                statusEl.classList.remove('success');
                statusEl.classList.add('error');
            });
        } else {
            errorEl.textContent = 'Invalid QR code. Please scan a Plexichat server invite QR code.';
            statusEl.classList.add('error');
            
            setTimeout(() => {
                errorEl.textContent = '';
                statusEl.classList.remove('error');
                if (this.scanning) {
                    this.animationFrame = requestAnimationFrame(() => this.scan());
                }
            }, 2000);
        }
    }
};

/**
 * Initialize server join modal tabs
 */
function initServerJoinTabs() {
    const tabs = document.querySelectorAll('.server-join-tab');
    const tabContents = document.querySelectorAll('.server-join-tab-content');
    
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));
            
            tab.classList.add('active');
            const tabId = tab.dataset.tab;
            
            if (tabId === 'code') {
                document.getElementById('server-code-tab')?.classList.add('active');
                ServerQRScanner.stop();
            } else if (tabId === 'scan') {
                document.getElementById('server-scan-tab')?.classList.add('active');
            }
        });
    });
    
    // Initialize QR scanner buttons
    document.getElementById('start-server-qr-scanner')?.addEventListener('click', () => ServerQRScanner.start());
    document.getElementById('stop-server-qr-scanner')?.addEventListener('click', () => ServerQRScanner.stop());
}

// Stop scanner when modal is closed
document.addEventListener('click', (e) => {
    if (e.target.matches('[data-close]') || e.target.matches('.modal-overlay')) {
        ServerQRScanner.stop();
    }
});

// Initialize tabs when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    initServerJoinTabs();
});

export {
  escapeCssSelector,
  generateInviteQRCode,
  ServerQRScanner,
  initServerJoinTabs,
};
