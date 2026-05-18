# E2E Tests

Fast Playwright smoke coverage for the Plexichat client.

## Files

- `app-shell.spec.js` - UI integrity, channels sidebar presence, server nav, theme loading checks
- `auth.spec.js` - login/register page rendering, invalid credentials, and login-gated page redirects
- `helpers.js` - E2E test mock responses, local storage injectors, and page setup fixtures
- `navigation.spec.js` - deep link auth verification and protected-route redirect assertions
- `security.spec.js` - CORS response headers, CSP nonce presence, and same-origin policy checks
- `session-security.spec.js` - auth token generation, capabilities-based UI toggles, and logout cleanup
- `settings.spec.js` - visual settings, password modifications, 2FA toggles, and theme persistence sync

## Running

- Default fast run: `npx playwright test --project=chromium`
- Start Vite dev server in another terminal: `npm run dev`
- Opt into the broader browser matrix: set `PLAYWRIGHT_ALL_PROJECTS=1`
- Point to a different server: `TEST_BASE_URL=http://localhost:3000 npx playwright test`