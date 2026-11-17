import './api';
import { readSessionStorage, readStorage, removeSessionStorage, removeStorage, writeSessionStorage } from './storage.js';
import { resolveSafeNavigationTarget, prepareFetch } from './api/url-safety.js';

// Provider allow-list (M5): `provider` arrives from URL params and used to
// be spliced straight into the callback fetch URL, so ?provider=../../admin
// made the browser fetch an arbitrary same-origin path. Restrict to the
// providers the server actually implements.
const OAUTH_PROVIDERS = new Set(['google', 'github', 'gitlab', 'microsoft']);

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const provider = params.get('provider') || readStorage('plexichat_oauth_provider');
    // Open-redirect / XSS gate: redirect_uri is attacker-controlled and is
    // echoed by the server into a Location header. Only same-origin http(s)
    // targets are accepted; javascript:, data: and protocol-relative values
    // fall back to the local callback page.
    const rawRedirectUri = params.get('redirect_uri') || readStorage('plexichat_oauth_redirect_uri');
    const redirectUri = resolveSafeNavigationTarget(rawRedirectUri)
        || window.location.origin + '/oauth-callback.html';
    const statusEl = document.getElementById('oauth-status');

    if (!code || !state || !provider || !OAUTH_PROVIDERS.has(String(provider).toLowerCase())) {
        if (statusEl) statusEl.textContent = 'OAuth error: unknown or missing provider.';
        setTimeout(() => { window.location.href = '/index.html'; }, 3000);
        return;
    }
    const safeProvider = String(provider).toLowerCase();

    const apiUrl = (window.PLEXICHAT_CONFIG?.serverUrl || '').trim() || window.PLEXICHAT_DEFAULT_SERVER || readStorage('plexichat_server_url') || readStorage('plexichat_server_address') || '';
    if (window.PlexiAPI) {
        window.PlexiAPI.init(apiUrl, null);
    }

    try {
        const serverAddress = apiUrl.replace(/\/$/, '');
        const oauthHeaders = { 'Content-Type': 'application/json', 'X-Plexichat-Request': '1' };
        const prepared = prepareFetch(
            `${serverAddress}/api/v1/auth/oauth/${safeProvider}/callback`,
            { credentials: 'include', headers: oauthHeaders },
        );
        if (!prepared) {
            if (statusEl) statusEl.textContent = 'Sign-in failed: unsafe server address.';
            setTimeout(() => { window.location.href = '/index.html'; }, 3000);
            return;
        }
        const response = await fetch(prepared.url, {
            method: 'POST',
            headers: prepared.headers,
            credentials: prepared.credentials,
            body: JSON.stringify({
                code,
                state,
                redirect_uri: redirectUri,
                code_verifier: readSessionStorage('plexichat_oauth_code_verifier') || undefined,
            }),
        });

        const result = await response.json();

        // Clean up OAuth state
        removeStorage('plexichat_oauth_provider');
        removeStorage('plexichat_oauth_redirect_uri');
        removeSessionStorage('plexichat_oauth_code_verifier');

        if (result.error) {
            if (statusEl) statusEl.textContent = 'Sign-in failed: ' + (result.error.message || 'Unknown error');
            setTimeout(() => { window.location.href = '/index.html'; }, 3000);
            return;
        }

        // M1: a 2FA-protected account returns two_factor_required instead of
        // a token. Parking the challenge token and sending the user to the
        // login page's 2FA step completes the sign-in; redirecting straight
        // to /app.html would land unauthenticated.
        if (result.status === 'two_factor_required') {
            if (result.challenge_token) {
                // Fail closed: without the parked challenge the login page
                // cannot finish the 2FA step, so do not navigate away.
                const parked = writeSessionStorage('plexichat_oauth_challenge_token', result.challenge_token);
                if (!parked) {
                    if (statusEl) statusEl.textContent = 'Sign-in failed: unable to keep the 2FA challenge.';
                    return;
                }
            }
            if (statusEl) statusEl.textContent = 'Enter your 2FA code to finish signing in.';
            setTimeout(() => { window.location.href = '/index.html'; }, 600);
            return;
        }

        // Persist the returned bearer token, then redirect to app
        if (result.token && window.PlexiAPI) {
            window.PlexiAPI.token = result.token;
            if (typeof window.PlexiAPI._setAccessToken === 'function') {
                window.PlexiAPI._setAccessToken(result.token);
            }
        }
        window.location.href = '/app.html';
    } catch (err) {
        if (statusEl) statusEl.textContent = 'Sign-in failed: ' + err.message;
        setTimeout(() => { window.location.href = '/index.html'; }, 3000);
    }
});
