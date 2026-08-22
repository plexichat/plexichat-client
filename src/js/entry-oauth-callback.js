import './api';

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const provider = params.get('provider') || localStorage.getItem('plexichat_oauth_provider');
    const redirectUri = params.get('redirect_uri') || localStorage.getItem('plexichat_oauth_redirect_uri');
    const statusEl = document.getElementById('oauth-status');

    if (!code || !state || !provider) {
        if (statusEl) statusEl.textContent = 'OAuth error: missing parameters.';
        setTimeout(() => { window.location.href = '/index.html'; }, 3000);
        return;
    }

    const apiUrl = (window.PLEXICHAT_CONFIG?.serverUrl || '').trim() || window.PLEXICHAT_DEFAULT_SERVER || localStorage.getItem('plexichat_server_url') || localStorage.getItem('plexichat_server_address') || '';
    if (window.PlexiAPI) {
        window.PlexiAPI.init(apiUrl, null);
    }

    try {
        const serverAddress = apiUrl.replace(/\/$/, '');
        const response = await fetch(`${serverAddress}/api/v1/auth/oauth/${provider}/callback`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Plexichat-Request': '1',
            },
            credentials: 'include',
            body: JSON.stringify({
                code,
                state,
                redirect_uri: redirectUri || window.location.origin + '/oauth-callback.html',
                code_verifier: sessionStorage.getItem('plexichat_oauth_code_verifier') || undefined,
            }),
        });

        const result = await response.json();

        // Clean up OAuth state
        localStorage.removeItem('plexichat_oauth_provider');
        localStorage.removeItem('plexichat_oauth_redirect_uri');
        sessionStorage.removeItem('plexichat_oauth_code_verifier');

        if (result.error) {
            if (statusEl) statusEl.textContent = 'Sign-in failed: ' + (result.error.message || 'Unknown error');
            setTimeout(() => { window.location.href = '/index.html'; }, 3000);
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
