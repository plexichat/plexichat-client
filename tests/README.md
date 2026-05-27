# Tests

This directory contains end-to-end tests for the Plexichat client application.

## Structure

```
tests/
+-- e2e/   # Playwright end-to-end tests
```

## Running tests

### Playwright E2E tests

Fast default run (requires Vite dev server running at http://localhost:5173):

```bash
npx playwright test --project=chromium
```

Optional full browser matrix:

```bash
PLAYWRIGHT_ALL_PROJECTS=1 npx playwright test
```

### Playwright UI mode

```bash
npx playwright test --ui
```

### Point to different server

```bash
TEST_BASE_URL=http://localhost:3000 npx playwright test
```

## Coverage

- `e2e/` covers auth rendering, protected-route redirects, response/header security checks, navigation, and session flows

See the nested README in `tests/e2e/` for more detail.
