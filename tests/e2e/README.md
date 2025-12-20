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
| **`security.spec.js`** | **Core security tests (CSRF, XSS, tokens, sessions, permissions)** |
| **`security-advanced.spec.js`** | **Advanced security scenarios (privilege escalation, data leakage, authorization)** |
| **`session-security.spec.js`** | **Comprehensive session and token management tests** |

## Running

```bash
# Run all e2e tests
npx playwright test tests/e2e/

# Run specific test file
npx playwright test tests/e2e/auth.spec.js

# Run all security tests
npx playwright test tests/e2e/security*.spec.js tests/e2e/session-security.spec.js

# Run with headed browser
npx playwright test --headed

# Run with UI mode for debugging
npx playwright test --ui

# Run specific security test
npx playwright test -g "should prevent XSS"
```

## Test Categories

- **Authentication**: Login, registration, session management, 2FA
- **UI**: Form validation, theme support, error states
- **Accessibility**: Keyboard navigation, ARIA labels, color contrast
- **Mobile**: Touch interactions, responsive breakpoints
- **Security**: CSRF protection, XSS prevention, authentication security, authorization

## Security Test Coverage

### CSRF Protection (`security.spec.js`)
- ✓ Validates CSRF token presence in session endpoints
- ✓ Tests rejection of cross-origin requests
- ✓ Verifies SameSite cookie attributes
- ✓ Prevents session operations without proper origin

### XSS Prevention (`security.spec.js`)
- ✓ Sanitizes user input in message display
- ✓ Validates Content-Security-Policy headers
- ✓ Blocks inline scripts without nonce
- ✓ Prevents javascript: protocol in URLs
- ✓ Escapes HTML entities in user content
- ✓ Prevents DOM-based XSS through URL parameters

### Authentication with Invalid Tokens (`security.spec.js`)
- ✓ Rejects access with no token
- ✓ Handles malformed tokens
- ✓ Manages expired tokens gracefully
- ✓ Handles revoked tokens
- ✓ Prevents token exposure in URLs/console
- ✓ Validates token format before API calls

### Session Expiration Handling (`security.spec.js`)
- ✓ Clears session on logout
- ✓ Redirects on mid-session expiration
- ✓ Handles timeout gracefully
- ✓ Prevents session hijacking with old tokens
- ✓ Refreshes session on valid activity

### Permission-Based UI Elements (`security.spec.js`)
- ✓ Hides admin controls for non-admin users
- ✓ Shows admin controls for admin users
- ✓ Hides channel management without permissions
- ✓ Disables input in read-only channels
- ✓ Validates permissions before context menu options
- ✓ Restricts invite creation to authorized users

### Token Storage Security (`security.spec.js`)
- ✓ Uses httpOnly cookies for sensitive data
- ✓ Prevents sensitive data in localStorage
- ✓ Clears sensitive data on logout
- ✓ Uses secure flag in production

### Input Validation (`security.spec.js`)
- ✓ Rejects SQL injection attempts
- ✓ Rejects NoSQL injection attempts
- ✓ Sanitizes file upload names
- ✓ Limits input length to prevent buffer overflow

### Rate Limiting (`security.spec.js`)
- ✓ Handles rate limit responses
- ✓ Shows rate limit warnings to users

### Security Headers (`security.spec.js`)
- ✓ X-Content-Type-Options: nosniff
- ✓ X-Frame-Options: DENY/SAMEORIGIN
- ✓ Strict-Transport-Security (HSTS)
- ✓ Referrer-Policy

### 2FA Security (`security.spec.js`)
- ✓ Requires 2FA code when enabled
- ✓ Rejects invalid 2FA codes
- ✓ Times out 2FA challenges

### Privilege Escalation Prevention (`security-advanced.spec.js`)
- ✓ Prevents self-permission elevation
- ✓ Blocks access to admin endpoints
- ✓ Prevents role manipulation
- ✓ Validates server ownership

### Data Leakage Prevention (`security-advanced.spec.js`)
- ✓ Prevents token exposure in responses
- ✓ Hides email addresses without permission
- ✓ Protects private channel information
- ✓ Redacts sensitive data in errors
- ✓ Prevents stack trace exposure

### Authorization Bypass Prevention (`security-advanced.spec.js`)
- ✓ Enforces channel access controls
- ✓ Prevents unauthorized message deletion
- ✓ Validates server membership
- ✓ Prevents URL manipulation access
- ✓ Checks permissions for bulk operations

### API Security (`security-advanced.spec.js`)
- ✓ Validates Content-Type headers
- ✓ Validates JSON structure
- ✓ Enforces request size limits
- ✓ Prevents parameter pollution
- ✓ Validates API version compatibility

### WebSocket Security (`security-advanced.spec.js`)
- ✓ Authenticates WebSocket connections
- ✓ Rejects connections without valid tokens
- ✓ Validates WebSocket messages

### File Upload Security (`security-advanced.spec.js`)
- ✓ Validates file types before upload
- ✓ Enforces file size limits
- ✓ Sanitizes uploaded file names
- ✓ Rejects files with double extensions

### Session Creation & Validation (`session-security.spec.js`)
- ✓ Creates secure sessions on login
- ✓ Rejects creation with missing tokens
- ✓ Validates token format
- ✓ Sets proper cookie security attributes

### Session Persistence (`session-security.spec.js`)
- ✓ Persists sessions across reloads
- ✓ Maintains session during navigation
- ✓ Handles expiration gracefully
- ✓ Supports permanent sessions
- ✓ Clears session on logout

### Token Validation & Refresh (`session-security.spec.js`)
- ✓ Validates tokens on protected routes
- ✓ Handles mid-session expiration
- ✓ Rejects tampered tokens
- ✓ Validates token signatures

### Multi-Session Management (`session-security.spec.js`)
- ✓ Supports concurrent sessions
- ✓ Allows session revocation
- ✓ Tracks session activity
- ✓ Limits concurrent sessions per user

### Session Hijacking Prevention (`session-security.spec.js`)
- ✓ Prevents session fixation
- ✓ Binds sessions to user agent
- ✓ Binds sessions to IP in suspicious cases
- ✓ Regenerates session ID on privilege change
- ✓ Detects replay attempts

### Secure Logout (`session-security.spec.js`)
- ✓ Clears all session data
- ✓ Invalidates API tokens
- ✓ Redirects to login
- ✓ Handles multi-tab logout
- ✓ Prevents access after forced logout

## Writing Security Tests

When adding new security tests:

1. **Mock both success and failure scenarios** - Test happy path and error cases
2. **Test boundary conditions** - Edge cases, limits, invalid inputs
3. **Validate proper error handling** - Ensure errors don't leak sensitive data
4. **Check for data leakage** - Tokens, emails, private data should not be exposed
5. **Ensure proper authorization checks** - Test with different permission levels
6. **Verify security headers** - CSP, X-Frame-Options, HSTS, etc.
7. **Test cookie attributes** - HttpOnly, Secure, SameSite flags

### Example Security Test Pattern

```javascript
test('should prevent XSS in user input', async ({ page }) => {
    await page.goto('/app');
    
    const xssPayload = '<script>alert("xss")</script>';
    await page.fill('#message-input', xssPayload);
    
    // Verify the payload is escaped/sanitized
    const content = await page.locator('.message').textContent();
    expect(content).not.toContain('<script>');
    expect(content).toContain('&lt;script&gt;');
});
```

## Security Test Best Practices

- Always test with multiple user roles (admin, moderator, regular user, guest)
- Verify both client-side and server-side validation
- Check for proper error messages (informative but not leaking sensitive data)
- Test rate limiting and abuse prevention
- Validate session management across tabs and devices
- Test with expired, invalid, and malformed tokens
- Verify CORS policies and origin validation
- Check that sensitive operations require re-authentication
