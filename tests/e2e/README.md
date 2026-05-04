# E2E Tests

Fast Playwright smoke coverage for the Plexichat client.

## Files

- `auth.spec.js` - login/register page rendering and auth-page redirects
- `navigation.spec.js` - protected-route redirects and authenticated deep links
- `security.spec.js` - response headers, CSP nonce presence, same-origin enforcement
- `session-security.spec.js` - session creation, server normalization, logout

## Running

- Default fast run: `npx playwright test --project=chromium`
- Start Vite dev server in another terminal: `npm run dev`
- Opt into the broader browser matrix: set `PLAYWRIGHT_ALL_PROJECTS=1`
- Point to a different server: `TEST_BASE_URL=http://localhost:3000 npx playwright test`