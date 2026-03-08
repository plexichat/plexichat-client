# Tests

This directory contains all tests for the PlexiChat client application.

## Structure

```
tests/
├── e2e/   # Playwright smoke coverage
└── unit/  # Python unit tests for the Flask client and helper modules
```

## Running tests

### Python unit tests

```bash
pytest tests/unit/
```

### Playwright E2E tests

Fast default run:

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

## Coverage at a glance

- `unit/` covers Flask routes, configuration loading, security helpers, session handling, and wrapper modules
- `e2e/` covers auth rendering, protected-route redirects, response/header security checks, navigation, and session flows

See the nested READMEs in `tests/unit/` and `tests/e2e/` for more detail.
