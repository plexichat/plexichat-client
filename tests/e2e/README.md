# E2E Tests

End-to-end tests using Playwright for the PlexiChat client.

## Test Files

| File | Description |
|------|-------------|
| `accessibility.spec.js` | Accessibility compliance tests |
| `api-client.spec.js` | API client integration tests |
| `auth.spec.js` | Authentication flow tests |
| `comprehensive.spec.js` | Full feature integration tests |
| `mobile.spec.js` | Mobile responsiveness tests |
| `navigation.spec.js` | Page navigation tests |
| `settings.spec.js` | Settings page tests |
| `ui.spec.js` | UI component tests |

## Running

```bash
# Run all e2e tests
npx playwright test tests/e2e/

# Run specific test file
npx playwright test tests/e2e/auth.spec.js

# Run with headed browser
npx playwright test --headed
```

## Test Categories

- **Authentication**: Login, registration, session management, 2FA
- **UI**: Form validation, theme support, error states
- **Accessibility**: Keyboard navigation, ARIA labels, color contrast
- **Mobile**: Touch interactions, responsive breakpoints
