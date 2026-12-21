import './api';
import { readSessionStorage, readStorage, removeSessionStorage, removeStorage, writeSessionStorage } from './storage.js';
import { resolveSafeNavigationTarget, prepareFetch } from './api/url-safety.js';
import { isValidBootServerUrl } from './app/boot-config.js';

// Provider allow-list (M5): `provider` arrives from URL params and used to
// be spliced straight into the callback fetch URL, so ?provider=../../admin
// made the browser fetch an arbitrary same-origin path. Restrict to the
// providers the server actually implements.
const OAUTH_PROVIDERS = new Set(['google', 'github', 'gitlab', 'microsoft']);

/**
 * A failed / denied / expired OAuth flow must surface an announced,
 * actionable error instead of a blank page or a silent redirect. Assigning
 * role=alert announces the failure assertively; focus() moves keyboard and
 * screen-reader users onto the message so they can act on it before the page
 * navigates away.
 * @param {HTMLElement|null} statusEl
 * @param {string} message
 */
function showOAuthError(statusEl, message) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.setAttribute('role', 'alert');
    // #oauth-status ships as a polite status region for progress copy. An
    // explicit aria-live=polite overrides the alert role's implicit
    // assertiveness, so the failure must escalate it too (f9638fa0 fixed the
    // same downgrade in the prompt / dialog-stack errors).
    statusEl.setAttribute('aria-live', 'assertive');
    statusEl.focus();
}

/**
 * `resolveSafeNavigationTarget()` returns a normalized *path*, which is safe
 * to assign to `location.href` on this origin. It is not, by itself, safe to
 * hand to the OAuth server: a same-origin URL whose pathname begins with a
 * second slash normalizes to a protocol-relative string. For example,
 * `https://host.example//evil.example/phish` has this origin, but its path is
 * `//evil.example/phish`. The server echoes `redirect_uri` into a `Location`
 * header, where the browser parses that value as `https://evil.example/phish`
 * — re-opening the cross-origin redirect the URL gate was meant to close.
 * Reject any normalized path that could be read as an authority target.
 * @param {string|null} normalized
 * @returns {string|null}
 */
function safeOAuthRedirectUri(normalized) {
    if (!normalized) return null;
    // `//`, `/\`, `\\`, `\/` and a leading `\` are all authority prefixes for
    // the browser's URL parser once the value lands in a Location header.
    if (/^[\\/]{2}|^\\/.test(normalized)) return null;
    return normalized;
}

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
    const redirectUri = safeOAuthRedirectUri(resolveSafeNavigationTarget(rawRedirectUri))
        || window.location.origin + '/oauth-callback.html';

    // The authorization code, state and redirect hint arrived in the query
    // string. They are single-use credentials: left in the address bar they
    // persist in browser history and become the Referer of the navigation to
    // /app.html below. Every value needed downstream has been captured into
    // locals (or storage) above, so strip the query from history now, before
    // any await or navigation.
    if (window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState(null, "", window.location.origin + window.location.pathname);
    }
    const statusEl = document.getElementById('oauth-status');

    if (!code || !state || !provider || !OAUTH_PROVIDERS.has(String(provider).toLowerCase())) {
        showOAuthError(statusEl, 'OAuth error: unknown or missing provider.');
        setTimeout(() => { window.location.href = '/index.html'; }, 3000);
        return;
    }
    const safeProvider = String(provider).toLowerCase();

    // The config/stored sources are untrusted: this address becomes the target
    // of a POST whose body carries the OAuth authorization code and the PKCE
    // verifier. A tampered config or a poisoned stored value could otherwise
    // make prepareFetch accept an uncredentialed cross-origin target and ship
    // both to an attacker origin. Validate every candidate with the same gate
    // init.js applies to the API base before any of them is used.
    const serverCandidates = [
        window.PLEXICHAT_CONFIG?.serverUrl,
        window.PLEXICHAT_DEFAULT_SERVER,
        readStorage('plexichat_server_url'),
        readStorage('plexichat_server_address'),
        window.location.origin,
    ];
    const apiUrl = serverCandidates
        .filter((candidate) => isValidBootServerUrl(candidate))
        .map((candidate) => String(candidate).trim())[0] || '';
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
            showOAuthError(statusEl, 'Sign-in failed: unsafe server address.');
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
            showOAuthError(statusEl, 'Sign-in failed: ' + (result.error.message || 'Unknown error'));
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
                    showOAuthError(statusEl, 'Sign-in failed: unable to keep the 2FA challenge.');
                    return;
                }
            }
            if (statusEl) statusEl.textContent = 'Enter your 2FA code to finish signing in.';
            setTimeout(() => { window.location.href = '/index.html'; }, 600);
            return;
        }

        // The server returns a bearer SESSION token. Keep it only in the
        // Authorization slot. Copying it into the X-API-Access-Token slot (as
        // this used to do) conflates two distinct credential classes: every
        // subsequent request would send the session token as an API access
        // credential, and a stale access token from a previous sign-in could
        // otherwise survive. OAuth provides no separate access token, so
        // clear that slot instead.
        if (result.token && window.PlexiAPI) {
            if (typeof window.PlexiAPI._setAccessToken === 'function') {
                window.PlexiAPI._setAccessToken(null);
            }
            window.PlexiAPI.token = result.token;
        }
        window.location.href = '/app.html';
    } catch (err) {
        showOAuthError(statusEl, 'Sign-in failed: ' + err.message);
        setTimeout(() => { window.location.href = '/index.html'; }, 3000);
    }
});
