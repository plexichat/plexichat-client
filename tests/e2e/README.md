# E2E tests

This directory contains Playwright end-to-end (E2E) tests for the Plexichat client and the PlexiSuite launcher.

## Test files

| File | What it tests |
|---|---|
| `app-shell.spec.cjs` | App shell integrity, channels, server navigation, artifact launcher handoff, and mobile shell behavior |
| `auth.spec.cjs` | Login and registration rendering, theme bootstrap, and mocked authenticated redirects |
| `ci-calibration.spec.cjs` | A fixed-work calibration run so the slow-test gate can scale the e2e ceiling by this job's own machine speed |
| `helpers.cjs` | Deterministic API fixtures, mock authentication, and browser setup helpers |
| `navigation.spec.cjs` | Protected routes and authenticated channel deep links |
| `security.spec.cjs` | Backend API security headers and invalid-credential handling |
| `session-security.spec.cjs` | Mocked client session state and app boot behavior |
| `settings.spec.cjs` | Appearance preferences and persistence |
| `suite.spec.cjs` | PlexiStash and PlexiSum homes, search, creation, app switching, and history |

## Prerequisites

Install dependencies and browsers before you run the tests:

```bash
npm install
npx playwright install
```

## Run tests

### Default suite

Runs the Chromium project with an auto-started Vite preview server and temporary backend:

```bash
npm test
```

This is equivalent to `npx playwright test --project=chromium`.

### Mobile projects

Runs Pixel 5 and iPhone 12 projects:

```bash
npm run test:mobile
```

### Full browser matrix

Runs Chromium, Firefox, WebKit, and tablet projects:

```bash
PLAYWRIGHT_ALL_PROJECTS=1 npm test
```

### Point at a running client

To test against a client that is already running, set `TEST_BASE_URL`:

```bash
TEST_BASE_URL=http://localhost:3000 npm test
```

### Disable automatic backend startup

To prevent the default backend on port `5411` from starting:

```bash
PLAYWRIGHT_NO_BACKEND=1 npm test
```

## How the test environment works

By default, the Playwright configuration in `playwright.config.js`:

1. Starts a Vite preview server (or dev server if `PLAYWRIGHT_DEV=1` is set).
2. Starts a temporary backend on port `5411`.
3. Configures the Vite proxy to forward same-origin `/api` requests to that backend for unauthenticated route checks.
4. Mocks the remote API at `https://example.com` for UI-domain tests so no real database is modified.

If you set `TEST_BASE_URL`, the backend auto-start is disabled automatically.

## See also

- [`playwright.config.js`](../../playwright.config.js) - Full test and server configuration
- [`package.json`](../../package.json) - Available `test:*` scripts
