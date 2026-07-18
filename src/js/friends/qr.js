/**
 * QR Code Scanner for adding friends
 * @module friends/qr
 */
import { sendFriendRequest } from './actions/requests.js';

/**
 * QR Code Scanner for adding friends
 * @type {Object}
 */
const QRScanner = {
    stream: null,
    scanning: false,
    animationFrame: null,

    /**
     * Start the QR scanner
     * @returns {Promise<void>}
     */
    async start() {
        const video = document.getElementById('qr-scanner-video');
        const statusEl = document.getElementById('qr-scanner-status');
        const errorEl = document.getElementById('qr-scanner-error');
        const startBtn = document.getElementById('start-qr-scanner');
        const stopBtn = document.getElementById('stop-qr-scanner');

        if (!video || this.scanning) return;

        errorEl.textContent = '';
        statusEl.innerHTML = '<span class="status-text">Starting camera...</span>';

        try {
            // Request camera access
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' }
            });

            video.srcObject = this.stream;
            await video.play();

            this.scanning = true;
            startBtn?.classList.add('hidden');
            stopBtn?.classList.remove('hidden');
            statusEl.innerHTML = '<span class="status-text">Point camera at a QR code</span>';

            // Start scanning
            this.scan();
        } catch (err) {
            console.error('Camera access error:', err);
            errorEl.textContent = 'Could not access camera. Please allow camera permissions.';
            statusEl.innerHTML = '<span class="status-text">Camera access denied</span>';
            statusEl.classList.add('error');
        }
    },

    /**
     * Stop the QR scanner
     */
    stop() {
        const video = document.getElementById('qr-scanner-video');
        const statusEl = document.getElementById('qr-scanner-status');
        const startBtn = document.getElementById('start-qr-scanner');
        const stopBtn = document.getElementById('stop-qr-scanner');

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

    /**
     * Scan for QR codes
     */
    scan() {
        if (!this.scanning) return;

        const video = document.getElementById('qr-scanner-video');
        if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
            return;
        }

        // Create canvas for image processing
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);

        // Get image data
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

        // Try to decode QR code using jsQR library if available
        if (typeof jsQR !== 'undefined') {
            const code = jsQR(imageData.data, imageData.width, imageData.height);
            if (code) {
                this.handleQRCode(code.data);
                return;
            }
        } else {
            // Fallback: Try to use BarcodeDetector API if available
            if ('BarcodeDetector' in window) {
                this.scanWithBarcodeDetector(video);
                return;
            }
        }

        // Continue scanning
        this.animationFrame = requestAnimationFrame(() => this.scan());
    },

    /**
     * Scan using BarcodeDetector API
     * @param {HTMLVideoElement} video - Video element
     */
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

        // Continue scanning
        if (this.scanning) {
            this.animationFrame = requestAnimationFrame(() => this.scan());
        }
    },

    /**
     * Handle detected QR code
     * @param {string} data - QR code data
     */
    handleQRCode(data) {
        const statusEl = document.getElementById('qr-scanner-status');
        const errorEl = document.getElementById('qr-scanner-error');

        console.log('QR Code detected:', data);

        let userId = null;
        try {
            const candidate = String(data || '').trim();
            const parsed = new URL(candidate, window.location.origin);
            const isAbsolute = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(candidate);
            const isSameOrigin = !isAbsolute || parsed.origin === window.location.origin;
            const friendMatch = isSameOrigin
                ? parsed.pathname.match(/^\/add-friend\/(\d+)\/?$/)
                : null;
            userId = friendMatch ? friendMatch[1] : null;
        } catch {
            // Keep userId as-is on parse error
        }

        if (userId) {
            // Check if trying to add self
            if (String(userId) === String(AppState.currentUser?.id)) {
                errorEl.textContent = "You can't add yourself as a friend!";
                statusEl.classList.add('error');
                this.stop();
                return;
            }

            statusEl.innerHTML = '<span class="status-text"><i class="ph ph-check"></i> QR Code detected! Sending friend request...</span>';
            statusEl.classList.add('success');

            // Stop scanning
            this.stop();

            // Send friend request
            sendFriendRequest(userId).then(() => {
                // Close modal after successful request
                closeModal('add-friend-modal');
            });
        } else {
            errorEl.textContent = 'Invalid QR code. Please scan a Plexichat friend QR code.';
            statusEl.classList.add('error');

            // Continue scanning after a brief pause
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

// Stop scanner when modal is closed
document.addEventListener('click', (e) => {
    if (e.target.matches('[data-close]') || e.target.matches('.modal-overlay')) {
        QRScanner.stop();
    }
});

/**
 * Generate QR code for adding current user as friend
 * @returns {Promise<void>}
 */
export async function generateFriendQRCode() {
    const qrContainer = document.getElementById('friend-qr-code');
    const usernameEl = document.getElementById('qr-username');

    if (!qrContainer || !AppState.currentUser) return;

    // Build a friend add URL with user ID
    const baseUrl = window.location.origin;
    const friendUrl = `${baseUrl}/add-friend/${AppState.currentUser.id}`;

    // Use QR Server API to generate QR code
    const qrApiUrl = `${PlexiAPI.baseUrl}/qr?size=180x180&data=${encodeURIComponent(friendUrl)}`;

    qrContainer.innerHTML = `
        <img src="${qrApiUrl}" alt="Friend QR Code" class="qr-code-image" loading="lazy">
        <p class="qr-code-hint">Others can scan this to add you</p>
    `;

    if (usernameEl) {
        usernameEl.textContent = `@${AppState.currentUser.username}`;
    }
}

export { QRScanner };