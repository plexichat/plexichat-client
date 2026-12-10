/**
 * Settings Module - Connection
 * @module settings/connection
 */

import { PlexiAPI } from '../../api.js';
import { readLocalSetting, writeLocalSetting, removeLocalSetting } from '../storage.js';
import { announceConnectionStatus, syncConnectionStatusLiveOwner } from './live-status.js';

/**
 * Keep the visible status copy and the polite live region in lockstep so the
 * same localizable string is always mirrored to assistive tech.
 */
function setConnectionStatus(indicator, statusText, className, text) {
    indicator.className = className;
    statusText.textContent = text;
    announceConnectionStatus(text);
}

/**
 * Initializes the connection section
 * @function
 * @export
 * @name initConnection
 */
export function initConnection() {
    loadServerConfig();
    setupServerConfigForm();
    setupCheckConnectionButton();
    checkConnection();
}

/**
 * Loads the server configuration
 * @function
 * @export
 * @name loadServerConfig
 */
export function loadServerConfig() {
    const serverAddressInput = document.getElementById('server-address');
    if (!serverAddressInput) return;

    const cfg = window.PLEXICHAT_CONFIG || {};
    const configuredUrl = (cfg.serverUrl || '').trim();
    const hideField = cfg.hideServerField === true;
    const savedAddress =
        readLocalSetting('plexichat_server_url') ||
        readLocalSetting('plexichat-server-address');
    const currentApiUrl = window.PLEXICHAT_API_URL || 'http://localhost:8000';

    serverAddressInput.placeholder = currentApiUrl.replace('/api/v1', '');
    serverAddressInput.value = configuredUrl || savedAddress || '';

    if (configuredUrl) {
        writeLocalSetting('plexichat_server_url', configuredUrl);
    }

    if (hideField) {
        serverAddressInput.disabled = true;
        const form = document.getElementById('server-config-form');
        const submitBtn = form?.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.style.display = 'none';
    }
}

/**
 * Sets up the server config form
 * @function
 * @export
 * @name setupServerConfigForm
 */
export function setupServerConfigForm() {
    document.getElementById('server-config-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const cfg = window.PLEXICHAT_CONFIG || {};
        const configuredUrl = (cfg.serverUrl || '').trim();
        const hideField = cfg.hideServerField === true;
        if (hideField && configuredUrl) {
            return;
        }

        let address = document.getElementById('server-address').value.trim();

        if (address) {
            if (!address.startsWith('http://') && !address.startsWith('https://')) {
                address = 'https://' + address;
            }
            address = address.replace(/\/+$/, '');

            if (address.startsWith('http://')) {
                const httpsAddress = address.replace('http://', 'https://');
                window.showToast('Testing HTTPS connection...', 'info');

                try {
                    const response = await fetch(httpsAddress + '/api/v1/health', {
                        method: 'GET',
                        mode: 'cors',
                        signal: AbortSignal.timeout(5000)
                    });
                    if (response.ok) {
                        address = httpsAddress;
                        window.showToast('HTTPS available, using secure connection', 'success');
                    }
                } catch {
                    window.showToast('HTTPS not available, using HTTP (insecure)', 'warning');
                }
            }

            writeLocalSetting('plexichat_server_url', address);
            removeLocalSetting('plexichat-server-address');
            window.showToast('Server address saved. Reconnecting...', 'success');
            setTimeout(() => window.location.reload(), 1000);
        } else {
            removeLocalSetting('plexichat_server_url');
            removeLocalSetting('plexichat-server-address');
            window.showToast('Server address cleared.', 'success');
        }
    });
}

// Monotonic token for the newest connection check. Checks overlap whenever the
// user clicks the button (or reopens the section) while a slow probe is still
// in flight, and the older probe used to paint its result last. Only the
// newest check may write the indicator or the live region.
let checkGeneration = 0;

/**
 * Checks the connection to the server
 * @async
 * @function
 * @export
 * @name checkConnection
 */
export async function checkConnection() {
    const indicator = document.getElementById('connection-indicator');
    const statusText = document.getElementById('connection-status-text');
    const serverInput = document.getElementById('server-address');

    if (!indicator || !statusText) return;

    const generation = ++checkGeneration;
    const isCurrent = () => generation === checkGeneration;

    // Observe the owner at point of use; a same-tab account switch clears the
    // mirrored status even when the shared reconciliation hook is unavailable.
    syncConnectionStatusLiveOwner();
    setConnectionStatus(indicator, statusText, 'status-indicator checking', 'Checking...');

    let testUrl = null;
    if (serverInput && serverInput.value.trim()) {
        let addr = serverInput.value.trim();
        if (!addr.startsWith('http://') && !addr.startsWith('https://')) {
            addr = 'https://' + addr;
        }
        addr = addr.replace(/\/+$/, '');
        testUrl = addr + '/api/v1/health';
    }

    try {
        let result;
        if (testUrl) {
            const response = await fetch(testUrl, {
                method: 'GET',
                mode: 'cors',
                signal: AbortSignal.timeout(10000)
            });
            if (response.ok) {
                result = await response.json();
            } else {
                result = { error: { message: `HTTP ${response.status}` } };
            }
        } else {
            result = await PlexiAPI.getHealth();
        }

        // A newer check started while this one was waiting: its "Checking..."
        // state (and later result) is authoritative, so drop this stale probe
        // before it can repaint the indicator.
        if (!isCurrent()) return;

        if (result.error) {
            const text = 'Disconnected - ' + (result.error.message || 'Connection failed');
            setConnectionStatus(indicator, statusText, 'status-indicator offline', text);
        } else {
            indicator.className = 'status-indicator online';
            let versionStr = 'unknown';
            if (testUrl) {
                try {
                    const versionUrl = testUrl.replace('/health', '/version');
                    const versionResp = await fetch(versionUrl, { mode: 'cors', signal: AbortSignal.timeout(5000) });
                    if (versionResp.ok) {
                        const versionData = await versionResp.json();
                        versionStr = versionData.version?.string || versionData.version || 'unknown';
                    }
                } catch { }
            } else {
                const versionResult = await PlexiAPI.getVersion();
                versionStr = versionResult.version?.string || versionResult.version || 'unknown';
            }
            // The version lookup is another await window: never let it land a
            // stale success over a newer check's failure.
            if (!isCurrent()) return;
            setConnectionStatus(indicator, statusText, 'status-indicator online',
                `Connected - Server version: ${versionStr}`);
        }
    } catch (e) {
        if (!isCurrent()) return;
        const text = 'Disconnected - ' + (e.message || 'Connection failed');
        setConnectionStatus(indicator, statusText, 'status-indicator offline', text);
    }
}

/**
 * Sets up the check connection button
 * @function
 * @export
 * @name setupCheckConnectionButton
 */
export function setupCheckConnectionButton() {
    document.getElementById('check-connection-btn')?.addEventListener('click', checkConnection);
}