# E2E Tests

Playwright coverage for the Plexichat client and PlexiSuite launcher.

## Files

- `app-shell.spec.cjs` - UI integrity, channels, server navigation, artifact launcher handoff, and mobile shell behavior
- `auth.spec.cjs` - login/register rendering, theme bootstrap, and mocked authenticated redirects
- `helpers.cjs` - deterministic API fixtures, mock authentication, and browser setup helpers
- `navigation.spec.cjs` - protected routes and authenticated channel deep links
- `security.spec.cjs` - backend API security headers and invalid-credential behavior
- `session-security.spec.cjs` - mocked client session state and app boot behavior
- `settings.spec.cjs` - appearance preferences and persistence
- `suite.spec.cjs` - PlexiStash/PlexiSum homes, search, creation, app switching, and history

## Running

- Default suite: `npm test`
- Mobile projects: `npm run test:mobile`
- Broader browser matrix: `PLAYWRIGHT_ALL_PROJECTS=1 npm test`
- Point at a running client: `TEST_BASE_URL=http://localhost:3000 npm test`
- Disable automatic backend startup: `PLAYWRIGHT_NO_BACKEND=1 npm test`

The default config starts Vite and a temporary backend on port 5411. The Vite
proxy maps same-origin `/api` requests to that backend for unauthenticated route
checks. UI-domain tests mock the remote API at `https://example.com` so they do
not mutate a real database.
