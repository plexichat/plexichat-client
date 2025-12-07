# Tests

This directory contains all tests for the PlexiChat client application.

## Structure

```
tests/
├── e2e/      # End-to-end tests using Playwright
└── unit/     # Unit tests (placeholder)
```

## Running Tests

### E2E Tests
```bash
npx playwright test
```

### With UI
```bash
npx playwright test --ui
```

## Test Coverage

E2E tests cover:
- Authentication flows (login, registration, 2FA)
- UI components and accessibility
- Navigation and routing
- Mobile responsiveness
- API client integration
- Settings management
