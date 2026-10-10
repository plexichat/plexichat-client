# Tests

This directory contains tests for the Plexichat client.

## Overview

All client tests are end-to-end tests that run in a browser with Playwright. They verify authentication, navigation, security headers, and session behavior.

## Directory structure

```
tests/
└── e2e/   # Playwright end-to-end tests
```

For details about individual test suites, see `tests/e2e/README.md`.

## Prerequisites

Before you run the tests, make sure you have:

- Node.js and npm installed
- Project dependencies installed (`npm install`)
- Playwright browsers installed (`npx playwright install`)

The default configuration starts a Vite preview server and a temporary backend. To use this default, don't set `TEST_BASE_URL` or `PLAYWRIGHT_NO_BACKEND`.

## Run tests

### Run the default suite

The default suite runs against Chromium with the Vite server at `http://localhost:5173`:

```bash
npx playwright test --project=chromium
```

You can also use the npm script, which runs the same command:

```bash
npm test
```

### Run tests against all browsers

To run the full browser matrix (Chromium, Firefox, WebKit, and tablet):

```bash
PLAYWRIGHT_ALL_PROJECTS=1 npx playwright test
```

### Run in UI mode

To debug tests interactively:

```bash
npx playwright test --ui
```

### Run against a different server

To point tests at an already-running client instance:

```bash
TEST_BASE_URL=http://localhost:3000 npx playwright test
```

When you set `TEST_BASE_URL`, automatic backend startup is disabled.

## Test coverage

The `e2e/` directory covers:

- Authentication rendering
- Protected-route redirects
- Response and header security checks
- Navigation and deep linking
- Session flows

## Related documentation

- [Playwright configuration](../../plexichat-client/playwright.config.js)
- [E2E test details](e2e/README.md)
