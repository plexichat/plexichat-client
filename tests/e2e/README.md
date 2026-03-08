# E2E Tests

Fast Playwright smoke coverage for the PlexiChat client.

## Files

- `auth.spec.js` - login/register page rendering and auth-page redirects
- `navigation.spec.js` - protected-route redirects and authenticated deep links
- `security.spec.js` - response headers, CSP nonce presence, same-origin enforcement
- `session-security.spec.js` - session creation, server normalization, logout

## Running

- Default fast run: `npx playwright test --project=chromium`
- Start the Flask app automatically: set `START_SERVER=1`
- Use the MS Store Python for the server: set `PLAYWRIGHT_PYTHON=%LOCALAPPDATA%\\Microsoft\\WindowsApps\\python3.12.exe`
- Opt into the broader browser matrix: set `PLAYWRIGHT_ALL_PROJECTS=1`